import { describe, expect, it } from 'vitest';
import { seasonDayOf, seasonPlayoffs, type StandingsGame } from '../src';

const FROM = { season: 1, fromSeries: 1 };
const LEAGUE = 4242;

/** Every day from week `first` to `last`, with `pick(day)` deciding each game. */
function games(first: number, last: number, pick: (seriesNumber: number, gameNumber: number) => 'W' | 'L' | null): StandingsGame[] {
  const out: StandingsGame[] = [];
  for (let s = first; s <= last; s++) {
    for (let g = 1; g <= 7; g++) {
      const result = pick(s, g);
      out.push({ seriesNumber: s, gameNumber: g, result, margin: result === 'W' ? 3 : result === 'L' ? -3 : 0 });
    }
  }
  return out;
}

describe('seasonPlayoffs', () => {
  it('is null for a 1.x season', () => {
    expect(seasonPlayoffs({ leagueSeed: LEAGUE, seasonNumber: 1, from: null, games: [], daysSettled: 84 })).toBeNull();
  });

  it('a perfect season: top seed, every round won, 21 playoff wins', () => {
    const all = games(1, 12, () => 'W');
    const p = seasonPlayoffs({ leagueSeed: LEAGUE, seasonNumber: 1, from: FROM, games: all, daysSettled: 84 })!;
    expect(p.standings.complete).toBe(true);
    expect(p.bracket?.player).toMatchObject({ qualified: true, seed: 1, outIn: null, conferenceChampion: true, leagueChampion: true });
    expect(p.player.semifinal).toMatchObject({ wins: 7, losses: 0, result: 'won', complete: true });
    expect(p.player.leagueFinal).toMatchObject({ result: 'won' });
    expect(p.playoffWins).toBe(21);
    expect(p.eliminatedAfter).toBeNull();
    expect(p.knockedOutAfter).toBeNull();
    expect(p.inHunt).toBe(true);
    expect(p.afterOut).toBeNull();
  });

  it('the bracket waits for the regular season, then fills in a round at a time', () => {
    const all = games(1, 12, () => 'W');
    const early = seasonPlayoffs({ leagueSeed: LEAGUE, seasonNumber: 1, from: FROM, games: all.filter((g) => seasonDayOf(g) <= 40), daysSettled: 40 })!;
    expect(early.bracket).toBeNull();
    expect(early.inHunt).toBeNull();
    const midSemis = seasonPlayoffs({ leagueSeed: LEAGUE, seasonNumber: 1, from: FROM, games: all.filter((g) => seasonDayOf(g) <= 66), daysSettled: 66 })!;
    expect(midSemis.player.semifinal).toMatchObject({ wins: 3, losses: 0, result: null, complete: false });
    expect(midSemis.player.conferenceFinal).toBeUndefined();
    expect(midSemis.bracket?.conferenceFinals).toEqual([null, null]);
  });

  it('knocked out in the Conference Semifinals: the run ends on the 4th loss, and the rest is after it', () => {
    const all = games(1, 12, (s, g) => (s <= 9 ? 'W' : s === 10 ? (g <= 4 ? 'L' : 'W') : g <= 5 ? 'W' : 'L'));
    const p = seasonPlayoffs({ leagueSeed: LEAGUE, seasonNumber: 1, from: FROM, games: all, daysSettled: 84 })!;
    expect(p.bracket?.player).toMatchObject({ qualified: true, outIn: 'semifinal', conferenceChampion: false });
    expect(p.player.semifinal).toMatchObject({ wins: 3, losses: 4, result: 'lost' });
    expect(p.player.conferenceFinal).toBeUndefined();
    expect(p.knockedOutAfter).toBe(63 + 4);
    // Week 10 games 5–7 (3 W), then weeks 11–12 (10 W, 4 L).
    expect(p.afterOut).toEqual({ wins: 13, losses: 4 });
    expect(p.playoffWins).toBe(3);
  });

  it('eliminated during the regular season: marked e from week 6 on, out of the hunt, Exhibition after', () => {
    const all = games(1, 12, (s) => (s <= 9 ? 'L' : 'W'));
    const p = seasonPlayoffs({ leagueSeed: LEAGUE, seasonNumber: 1, from: FROM, games: all, daysSettled: 84 })!;
    expect(p.eliminatedAfter).not.toBeNull();
    expect(p.eliminatedAfter!).toBeGreaterThanOrEqual(35);
    expect(p.eliminatedAfter!).toBeLessThanOrEqual(56);
    expect(p.inHunt).toBe(false);
    expect(p.bracket?.player.qualified).toBe(false);
    expect(p.playoffWins).toBe(0);
    expect(p.afterOut!.wins).toBe(21);
  });

  it('a converted season (2.0 from series 4) has playoffs too', () => {
    const all = games(1, 12, () => 'W');
    const p = seasonPlayoffs({ leagueSeed: LEAGUE, seasonNumber: 1, from: { season: 1, fromSeries: 4 }, games: all, daysSettled: 84 })!;
    expect(p.standings.gamesPerTeam).toBe(63);
    expect(p.bracket?.player.leagueChampion).toBe(true);
  });
});
