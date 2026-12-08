import { describe, expect, it } from 'vitest';
import {
  LEAGUE_SIZE,
  leagueSeedFor,
  playoffBracket,
  playoffSeeds,
  playoffsFromFor,
  postseasonOpponent,
  REGULAR_GAMES,
  ROUND_NAMES,
  roundOf,
  scheduledOpponent,
  seasonAlignment,
  seasonFormat,
  seasonSchedule,
  seasonStandings,
  seriesOfRound,
  THEMES,
  YOU,
  type PlayerSeries,
  type PlayoffsFrom,
  type StandingsGame,
} from '../src';

const seeds = ['user-a', 'user-b', 'user-c', 'user-d'].map(leagueSeedFor);
const ALL_2_0: PlayoffsFrom = { season: 1, fromSeries: 1 };

/** A season of the player's games: `result(i)` for game i (0-based). */
function season(count: number, result: (i: number) => 'W' | 'L' | null): StandingsGame[] {
  return Array.from({ length: count }, (_, i) => {
    const r = result(i);
    return { seriesNumber: Math.floor(i / 7) + 1, gameNumber: (i % 7) + 1, result: r, margin: r === 'W' ? 2 : r === 'L' ? -2 : 0 };
  });
}

/** A player who wins with probability p, reproducibly. */
function steadyPlayer(p: number, salt: number): StandingsGame[] {
  let x = salt;
  const rnd = () => {
    x = (x * 1664525 + 1013904223) % 4294967296;
    return x / 4294967296;
  };
  return season(REGULAR_GAMES, () => (rnd() < p ? 'W' : 'L'));
}

const qualified = (from: PlayoffsFrom, seed: number, n: number, games: StandingsGame[]) =>
  playoffSeeds(seasonStandings(seed, n, games, REGULAR_GAMES, 0, from))
    .flat()
    .map((s) => s.team);

describe('rolling out 2.0', () => {
  // The release: Sunday, December 20, 2026.
  const RELEASE = '2026-12-20';

  it('converts a season in series 1–6 from its next series, and finishes later ones under 1.x', () => {
    // Opened Monday, November 9: series 6 is December 14–20.
    expect(playoffsFromFor('2026-11-09', RELEASE)).toEqual({ season: 1, fromSeries: 7 });
    // A week further along: series 7, so Season 2 is the first 2.0 season.
    expect(playoffsFromFor('2026-11-02', RELEASE)).toEqual({ season: 2, fromSeries: 1 });
    // Series 1 ends on release day.
    expect(playoffsFromFor('2026-12-14', RELEASE)).toEqual({ season: 1, fromSeries: 2 });
  });

  it('makes the coming season 2.0 from Spring Training, Review Week or a break', () => {
    expect(playoffsFromFor('2026-12-17', RELEASE)).toEqual({ season: 1, fromSeries: 1 });
    // Season 1 from September 21 ends December 13; Review Week is December 14–20.
    expect(playoffsFromFor('2026-09-21', RELEASE)).toEqual({ season: 2, fromSeries: 1 });
    // A Head Start week: series 1 starts the next day, so the whole season is 2.0.
    expect(playoffsFromFor({ startDate: '2026-12-16', headStartFrom: '2026-12-16' }, RELEASE)).toEqual({ season: 1, fromSeries: 1 });
  });

  it('knows which seasons are 2.0', () => {
    const from = { season: 2, fromSeries: 1 };
    expect(seasonFormat(null, 5)).toBe('classic');
    expect(seasonFormat(from, 1)).toBe('classic');
    expect(seasonFormat(from, 2)).toBe('playoffs');
    expect(seasonFormat(from, 3)).toBe('playoffs');
  });
});

describe('rounds', () => {
  it('plays the rounds in series 10–12', () => {
    expect(roundOf(9)).toBeNull();
    expect([10, 11, 12].map(roundOf)).toEqual(['semifinal', 'conferenceFinal', 'leagueFinal']);
    expect(seriesOfRound('leagueFinal')).toBe(12);
  });

  it('names each round in every sport, with a short form that fits the top bar', () => {
    for (const theme of THEMES) {
      for (const round of ['semifinal', 'conferenceFinal', 'leagueFinal'] as const) {
        const name = ROUND_NAMES[theme][round];
        expect(name.full.length).toBeGreaterThan(0);
        expect(name.short.length).toBeLessThanOrEqual(19);
      }
    }
    expect(ROUND_NAMES.basketball.conferenceFinal.full).toBe('Conference Finals');
    expect(ROUND_NAMES.hockey.leagueFinal.full).toBe('League Final');
  });
});

describe('the 2.0 schedule', () => {
  it('is 9 different teams: 4 division rivals, 3 from the conference, 2 from the other', () => {
    for (const seed of seeds) {
      for (let n = 1; n <= 6; n++) {
        const a = seasonAlignment(seed, n);
        const list = seasonSchedule(seed, n, ALL_2_0);
        expect(list).toHaveLength(9);
        expect(new Set(list.map((x) => x.slot)).size).toBe(9);
        const tier = (t: string) => list.filter((x) => x.tier === t).map((x) => x.slot);
        expect(tier('division').sort()).toEqual(a.divisions[a.divisionOf(YOU)]!.filter((t) => t !== YOU).sort());
        expect(tier('regular')).toHaveLength(3);
        expect(tier('irregular')).toHaveLength(2);
        for (const t of tier('irregular')) expect(a.conferenceOf(t)).not.toBe(a.conferenceOf(YOU));
      }
    }
  });

  it('leaves every 1.x season, and the series already played, exactly as they were', () => {
    for (const seed of seeds) {
      const from = { season: 3, fromSeries: 5 };
      expect(seasonSchedule(seed, 1, from)).toEqual(seasonSchedule(seed, 1));
      expect(seasonSchedule(seed, 2, from)).toEqual(seasonSchedule(seed, 2));
      const converted = seasonSchedule(seed, 3, from);
      expect(converted.slice(0, 4)).toEqual(seasonSchedule(seed, 3).slice(0, 4));
      expect(converted).toHaveLength(9);
      expect(new Set(converted.map((x) => x.slot)).size).toBe(9);
      // Every division rival is still on it.
      const a = seasonAlignment(seed, 3);
      const rivals = a.divisions[a.divisionOf(YOU)]!.filter((t) => t !== YOU);
      for (const r of rivals) expect(converted.map((x) => x.slot)).toContain(r);
    }
  });

  it('gets to nearly every team in a year, and every team within six seasons', () => {
    for (const seed of seeds) {
      const run = Array.from({ length: 12 }, (_, i) => seasonSchedule(seed, i + 1, ALL_2_0).map((x) => x.slot));
      const reach = (n: number) => Array.from({ length: run.length - n + 1 }, (_, s) => new Set(run.slice(s, s + n).flat()).size);
      // Division rivals are dealt at random each season, so a year (four seasons) can miss a
      // few; any six in a row reach all 29.
      for (const n of reach(4)) expect(n).toBeGreaterThanOrEqual(24);
      for (const n of reach(6)) expect(n).toBe(LEAGUE_SIZE);
    }
  });

  it('leaves playoff weeks to the bracket', () => {
    expect(() => scheduledOpponent(seeds[0]!, 1, 10, ALL_2_0)).toThrow(RangeError);
    expect(scheduledOpponent(seeds[0]!, 1, 10).slot).toBeTypeOf('number');
  });
});

describe('2.0 standings', () => {
  it('count the 63-game regular season only', () => {
    const seed = seeds[0]!;
    // Playoff-week games don't count toward standings.
    const games = season(84, (i) => (i % 3 === 0 ? 'L' : 'W'));
    const s = seasonStandings(seed, 1, games, 84, 0, ALL_2_0);
    expect(s.gamesPerTeam).toBe(63);
    expect(s.complete).toBe(true);
    for (const r of s.league) expect(r.wins + r.losses).toBe(63);
    expect(s.league.find((r) => r.team === YOU)).toMatchObject({ wins: 42, losses: 21 });
    expect(s.league.reduce((n, r) => n + r.wins, 0)).toBe(s.league.reduce((n, r) => n + r.losses, 0));
  });

  it('keep a converted season’s league: the weeks already shown don’t change', () => {
    for (const seed of seeds) {
      const games = season(42, (i) => (i % 2 ? 'W' : 'L'));
      const before = seasonStandings(seed, 1, games, 42);
      const after = seasonStandings(seed, 1, games, 42, 0, { season: 1, fromSeries: 7 });
      const record = (rows: typeof before.league) => rows.map((r) => `${r.team}:${r.wins}-${r.losses}:${r.runDiff}`).sort();
      expect(record(after.league)).toEqual(record(before.league));
    }
  });

  it('give a strong season a good shot at the playoffs, and a losing one rarely (the steady league)', () => {
    const rate = (p: number) => {
      let made = 0;
      for (let u = 0; u < 300; u++) if (qualified(ALL_2_0, leagueSeedFor(`odds-${u}`), 2, steadyPlayer(p, u + 1)).includes(YOU)) made++;
      return made / 300;
    };
    const strong = rate(0.6);
    expect(strong).toBeGreaterThan(0.78);
    expect(strong).toBeLessThan(0.93);
    expect(rate(0.45)).toBeLessThan(0.25);
  });

  it('mark the race from week 6, and a mark is never wrong', () => {
    let marked = 0;
    for (let u = 0; u < 60; u++) {
      const seed = leagueSeedFor(`race-${u}`);
      const games = steadyPlayer(0.55, u + 3);
      const final = seasonStandings(seed, 1, games, REGULAR_GAMES, 0, ALL_2_0);
      const inPlayoffs = new Set(playoffSeeds(final).flat().map((s) => s.team));
      const divisionWinners = new Set(final.divisions.map((d) => d[0]!.team));
      const topSeeds = new Set(final.conferences.map((c) => c[0]!.team));
      expect(seasonStandings(seed, 1, games.slice(0, 28), 28, 0, ALL_2_0).league.every((r) => r.mark === null)).toBe(true);
      for (const day of [35, 42, 49, 56, 63]) {
        const s = seasonStandings(seed, 1, games.slice(0, day), day, 0, ALL_2_0);
        for (const r of s.league) {
          if (r.mark === null) continue;
          marked++;
          if (r.mark === 'e') expect(inPlayoffs.has(r.team)).toBe(false);
          else expect(inPlayoffs.has(r.team)).toBe(true);
          if (r.mark === 'y' || r.mark === 'z') expect(divisionWinners.has(r.team)).toBe(true);
          if (r.mark === 'z') expect(topSeeds.has(r.team)).toBe(true);
        }
      }
    }
    expect(marked).toBeGreaterThan(500);
  });

  it('show 1.x seasons without marks', () => {
    const s = seasonStandings(seeds[0]!, 1, season(84, () => 'W'), 84);
    expect(s.league.every((r) => r.mark === null)).toBe(true);
  });
});

describe('the bracket', () => {
  const seed = seeds[1]!;
  const winAll = season(REGULAR_GAMES, () => 'W');
  const loseAll = season(REGULAR_GAMES, () => 'L');
  const won: PlayerSeries = { wins: 4, losses: 1, result: 'won', complete: true };
  const lost: PlayerSeries = { wins: 1, losses: 4, result: 'lost', complete: true };
  const bracket = (games: StandingsGame[], postseasonDays: number, player: Partial<Record<'semifinal' | 'conferenceFinal' | 'leagueFinal', PlayerSeries>> = {}) =>
    playoffBracket({
      leagueSeed: seed,
      seasonNumber: 1,
      from: ALL_2_0,
      standings: seasonStandings(seed, 1, games, REGULAR_GAMES, 0, ALL_2_0),
      postseasonDays,
      player,
    });
  const input = { leagueSeed: seed, seasonNumber: 1, from: ALL_2_0 };

  it('waits for the regular season to finish', () => {
    expect(
      playoffBracket({ ...input, standings: seasonStandings(seed, 1, winAll.slice(0, 50), 50, 0, ALL_2_0), postseasonDays: 0, player: {} }),
    ).toBeNull();
  });

  it('seeds the three division winners and a wild card by record, 1 v 4 and 2 v 3', () => {
    const standings = seasonStandings(seed, 1, loseAll, REGULAR_GAMES, 0, ALL_2_0);
    const b = bracket(loseAll, 0)!;
    for (const c of [0, 1] as const) {
      const s = b.seeds[c];
      expect(s.map((x) => x.seed)).toEqual([1, 2, 3, 4]);
      expect(s.filter((x) => x.divisionWinner)).toHaveLength(3);
      const order = standings.conferences[c]!.map((r) => r.team);
      for (let i = 1; i < 4; i++) expect(order.indexOf(s[i]!.team)).toBeGreaterThan(order.indexOf(s[i - 1]!.team));
      expect(b.semifinals[c * 2]).toMatchObject({ high: { seed: 1 }, low: { seed: 4 } });
      expect(b.semifinals[c * 2 + 1]).toMatchObject({ high: { seed: 2 }, low: { seed: 3 } });
    }
    expect(b.player).toMatchObject({ qualified: false, seed: null });
  });

  it('fills in the simulated series a game a day, and decides them by the end of the week', () => {
    const early = bracket(loseAll, 3)!;
    for (const x of early.semifinals) expect(x).toMatchObject({ played: 3, winner: null });
    const done = bracket(loseAll, 7)!;
    for (const x of done.semifinals) {
      expect(x.winner).not.toBeNull();
      expect(Math.max(x.highWins, x.lowWins)).toBe(4);
    }
    expect(done.conferenceFinals.every((x) => x !== null)).toBe(true);
    expect(bracket(loseAll, 21)!.leagueFinal?.winner).not.toBeNull();
  });

  it('sends a team that missed the playoffs to Exhibition, a different team each week', () => {
    const b = bracket(loseAll, 21)!;
    const opponents = (['semifinal', 'conferenceFinal', 'leagueFinal'] as const).map((r) => postseasonOpponent(b, r, input)!);
    for (const o of opponents) expect(o.kind).toBe('exhibition');
    expect(new Set(opponents.map((o) => o.slot)).size).toBe(3);
    const busy = new Set(b.semifinals.flatMap((x) => [x.high.team, x.low.team]));
    expect(busy.has(opponents[0]!.slot)).toBe(false);
    expect(opponents.some((o) => o.slot === YOU)).toBe(false);
  });

  it('takes a winning player through the rounds to the title', () => {
    const b0 = bracket(winAll, 0)!;
    expect(b0.player).toMatchObject({ qualified: true, seed: 1 });
    expect(postseasonOpponent(b0, 'semifinal', input)).toMatchObject({ kind: 'playoff', yourSeed: 1, opponentSeed: 4 });
    // Won the semifinal, but the other one isn't over yet: next week's opponent isn't set.
    expect(postseasonOpponent(bracket(winAll, 3, { semifinal: won })!, 'conferenceFinal', input)).toBeNull();
    const b7 = bracket(winAll, 7, { semifinal: won })!;
    expect(postseasonOpponent(b7, 'conferenceFinal', input)).toMatchObject({ kind: 'playoff', yourSeed: 1 });
    const b21 = bracket(winAll, 21, { semifinal: won, conferenceFinal: won, leagueFinal: won })!;
    expect(b21.player).toMatchObject({ qualified: true, outIn: null, conferenceChampion: true, leagueChampion: true });
  });

  it('knocks a player out, then gives them Exhibition series', () => {
    const b = bracket(winAll, 14, { semifinal: lost })!;
    expect(b.player).toMatchObject({ qualified: true, outIn: 'semifinal', conferenceChampion: false });
    const next = postseasonOpponent(b, 'conferenceFinal', input)!;
    expect(next.kind).toBe('exhibition');
    const finalists = new Set(b.conferenceFinals.flatMap((x) => (x ? [x.high.team, x.low.team] : [])));
    expect(finalists.has(next.slot)).toBe(false);
  });

  it('sends a tied series (games and runs) to the higher seed', () => {
    const tied: PlayerSeries = { wins: 3, losses: 3, result: null, complete: true };
    const b = bracket(winAll, 7, { semifinal: tied })!;
    expect(b.semifinals.find((x) => x.yours)!.winner).toBe(YOU);
  });
});
