import { describe, expect, it } from 'vitest';
import {
  CONFERENCE_ABBREVIATIONS,
  CONFERENCE_NAMES,
  generateLeague,
  leagueRounds,
  LEAGUE_SIZE,
  leagueSeedFor,
  REGULAR_SERIES,
  scheduledOpponent,
  seasonAlignment,
  seasonSchedule,
  seasonStandings,
  replacementTeamName,
  SERIES_PER_SEASON,
  TEAM_NAME_MAX,
  teamNameNeedsReplacing,
  YOU,
  type StandingsGame,
} from '../src';

const seeds = ['user-a', 'user-b', 'user-c', 'user-d'].map(leagueSeedFor);

describe('a player’s league', () => {
  it('has 29 teams: different towns, nicknames and colors, same first letter', () => {
    for (const seed of seeds) {
      const league = generateLeague(seed);
      expect(league).toHaveLength(LEAGUE_SIZE);
      expect(new Set(league.map((t) => t.city)).size).toBe(LEAGUE_SIZE);
      expect(new Set(league.map((t) => t.mascot)).size).toBe(LEAGUE_SIZE);
      expect(new Set(league.map((t) => t.colors.join())).size).toBe(LEAGUE_SIZE);
      for (const t of league) expect(t.mascot[0]).toBe(t.city[0]);
      expect(generateLeague(seed)).toEqual(league);
    }
  });

  it('deals two conferences of three five-team divisions, again every season', () => {
    const seed = seeds[0]!;
    const a = seasonAlignment(seed, 1);
    expect(a.divisions).toHaveLength(6);
    expect(a.divisions.flat().sort((x, y) => x - y)).toEqual(Array.from({ length: 30 }, (_, i) => i));
    for (const d of a.divisions) expect(d).toHaveLength(5);
    const mine = (n: number) => [...seasonAlignment(seed, n).divisions[seasonAlignment(seed, n).divisionOf(YOU)]!].sort().join();
    expect(new Set([1, 2, 3, 4].map(mine)).size).toBeGreaterThan(1);
  });
});

describe('the schedule', () => {
  it('is 4 division rivals, 5 from the rest of the league and 3 from the other, all different', () => {
    for (const seed of seeds) {
      for (let season = 1; season <= 8; season++) {
        const a = seasonAlignment(seed, season);
        const list = seasonSchedule(seed, season);
        expect(list).toHaveLength(SERIES_PER_SEASON);
        expect(new Set(list.map((x) => x.slot)).size).toBe(SERIES_PER_SEASON);
        const tier = (t: string) => list.filter((x) => x.tier === t).map((x) => x.slot);
        expect(tier('division').sort()).toEqual(a.divisions[a.divisionOf(YOU)]!.filter((t) => t !== YOU).sort());
        for (const t of tier('regular')) {
          expect(a.conferenceOf(t)).toBe(a.conferenceOf(YOU));
          expect(a.divisionOf(t)).not.toBe(a.divisionOf(YOU));
        }
        expect(tier('regular')).toHaveLength(5);
        for (const t of tier('irregular')) expect(a.conferenceOf(t)).not.toBe(a.conferenceOf(YOU));
        expect(tier('irregular')).toHaveLength(3);
      }
    }
  });

  it('gets to every team within about a year, and never the same team two weeks running', () => {
    for (const seed of seeds) {
      const run: number[] = [];
      for (let season = 1; season <= 12; season++) for (let n = 1; n <= 12; n++) run.push(scheduledOpponent(seed, season, n).slot);
      for (let i = 1; i < run.length; i++) expect(run[i]).not.toBe(run[i - 1]);
      // Any five seasons in a row (60 series) reach all 29 teams.
      for (let start = 0; start + 60 <= run.length; start += 12) expect(new Set(run.slice(start, start + 60)).size).toBe(LEAGUE_SIZE);
    }
  });

  it('gives a Head Start week a team from the other league that isn’t on the schedule', () => {
    for (const seed of seeds) {
      const head = scheduledOpponent(seed, 1, 0);
      const a = seasonAlignment(seed, 1);
      expect(a.conferenceOf(head.slot)).not.toBe(a.conferenceOf(YOU));
      expect(seasonSchedule(seed, 1).map((x) => x.slot)).not.toContain(head.slot);
    }
  });
});

describe('the whole league’s schedule', () => {
  it('gives every team the player’s rules: 4 division rivals once each, then 8 more, never twice', () => {
    for (const seed of seeds) {
      for (let season = 1; season <= 4; season++) {
        const rounds = leagueRounds(seed, season)!;
        expect(rounds).toHaveLength(SERIES_PER_SEASON);
        const a = seasonAlignment(seed, season);
        const schedule = seasonSchedule(seed, season);
        const opponents = Array.from({ length: 30 }, () => [] as number[]);
        rounds.forEach((partner, week) => {
          expect(partner[YOU]).toBe(schedule[week]!.slot);
          partner.forEach((p, t) => {
            expect(partner[p]).toBe(t);
            opponents[t]!.push(p);
          });
        });
        const twoAndSix = [0, 0];
        opponents.forEach((list, t) => {
          expect(new Set(list).size).toBe(SERIES_PER_SEASON);
          const division = list.filter((o) => a.divisionOf(o) === a.divisionOf(t)).length;
          const other = list.filter((o) => a.conferenceOf(o) !== a.conferenceOf(t)).length;
          expect(division).toBe(4);
          expect([2, 3]).toContain(other);
          if (other === 2) twoAndSix[a.conferenceOf(t)]!++;
        });
        // A 15-team conference can't give everyone 3 games against the other: one team gets 2.
        expect(twoAndSix).toEqual([1, 1]);
        expect(leagueRounds(seed, season)).toEqual(rounds);
      }
    }
  });

  it('gives a 2.0 season 9 weeks: 4 division rivals, 3 from the conference, 2 from the other', () => {
    const from = { season: 1, fromSeries: 1 };
    for (const seed of seeds) {
      for (let season = 1; season <= 3; season++) {
        const rounds = leagueRounds(seed, season, from)!;
        expect(rounds).toHaveLength(REGULAR_SERIES);
        const a = seasonAlignment(seed, season);
        const schedule = seasonSchedule(seed, season, from);
        const opponents = Array.from({ length: 30 }, () => [] as number[]);
        rounds.forEach((partner, week) => {
          expect(partner[YOU]).toBe(schedule[week]!.slot);
          partner.forEach((p, t) => {
            expect(partner[p]).toBe(t);
            opponents[t]!.push(p);
          });
        });
        const threeOther = [0, 0];
        opponents.forEach((list, t) => {
          expect(new Set(list).size).toBe(REGULAR_SERIES);
          expect(list.filter((o) => a.divisionOf(o) === a.divisionOf(t)).length).toBe(4);
          const other = list.filter((o) => a.conferenceOf(o) !== a.conferenceOf(t)).length;
          expect([2, 3]).toContain(other);
          if (other === 3) threeOther[a.conferenceOf(t)]!++;
        });
        // Over 9 weeks a 15-team conference plays an odd number of games against the other: one team plays 3.
        expect(threeOther).toEqual([1, 1]);
      }
    }
  });

  it('keeps a converted season’s weeks already played, then draws the rest without repeats', () => {
    for (const seed of seeds) {
      for (const fromSeries of [2, 4, 7]) {
        const from = { season: 2, fromSeries };
        const rounds = leagueRounds(seed, 2, from)!;
        expect(rounds).toHaveLength(REGULAR_SERIES);
        expect(rounds.slice(0, fromSeries - 1)).toEqual(leagueRounds(seed, 2)!.slice(0, fromSeries - 1));
        const schedule = seasonSchedule(seed, 2, from);
        const opponents = Array.from({ length: 30 }, () => [] as number[]);
        rounds.forEach((partner, week) => {
          expect(partner[YOU]).toBe(schedule[week]!.slot);
          partner.forEach((p, t) => {
            expect(partner[p]).toBe(t);
            opponents[t]!.push(p);
          });
        });
        for (const list of opponents) expect(new Set(list).size).toBe(REGULAR_SERIES);
      }
    }
  });
});

describe('standings', () => {
  const allGames = (result: (i: number) => 'W' | 'L' | null): StandingsGame[] =>
    Array.from({ length: 84 }, (_, i) => ({ seriesNumber: Math.floor(i / 7) + 1, gameNumber: (i % 7) + 1, result: result(i), margin: result(i) === 'W' ? 2 : -2 }));

  it('gives a 2.0 season’s Head Start make-up games too, and everyone 63 plus those by the end', () => {
    const seed = seeds[1]!;
    const from = { season: 1, fromSeries: 1 };
    const headStart: StandingsGame[] = Array.from({ length: 4 }, (_, i) => ({ seriesNumber: 0, gameNumber: i + 4, result: 'W', margin: 3 }));
    const regular = allGames((i) => (i % 2 ? 'W' : 'L')).slice(0, 63);
    const mid = seasonStandings(seed, 1, [...headStart, ...regular.slice(0, 10)], 10, 4, from).league;
    for (const r of mid) expect(r.wins + r.losses).toBe(14);
    const done = seasonStandings(seed, 1, [...headStart, ...regular], 63, 4, from);
    expect(done.complete).toBe(true);
    for (const r of done.league) expect(r.wins + r.losses).toBe(67);
    const withoutHeadStart = seasonStandings(seed, 1, regular, 63, 0, from).league;
    const division = (rows: typeof withoutHeadStart) => rows.map((r) => [r.team, r.divWins, r.divLosses, r.conferenceWins, r.conferenceLosses]).sort((x, y) => x[0]! - y[0]!);
    expect(division(done.league)).toEqual(division(withoutHeadStart));
  });

  it('counts the player’s real games and everyone’s 84 by the end', () => {
    const seed = seeds[0]!;
    const s = seasonStandings(seed, 1, allGames((i) => (i % 3 === 0 ? 'L' : 'W')), 84);
    expect(s.complete).toBe(true);
    const all = s.conferences.flat();
    expect(all).toHaveLength(30);
    for (const r of all) expect(r.wins + r.losses).toBe(84);
    // Every team's division games are its 4 series against its rivals: 28 games.
    for (const r of all) expect(r.divWins + r.divLosses).toBe(28);
    const me = all.find((r) => r.team === YOU)!;
    expect(me).toMatchObject({ wins: 56, losses: 28 });
    expect(all.reduce((n, r) => n + r.wins, 0)).toBe(all.reduce((n, r) => n + r.losses, 0));
    expect(s.titles).not.toBeNull();
  });

  it('shows the race so far, with games back, and no titles until the season is over', () => {
    const seed = seeds[1]!;
    const games = allGames((i) => (i < 21 ? 'W' : null)).slice(0, 21);
    const s = seasonStandings(seed, 1, games, 21);
    expect(s.complete).toBe(false);
    expect(s.titles).toBeNull();
    for (const r of s.conferences.flat()) expect(r.wins + r.losses).toBe(21);
    for (const d of s.divisions) {
      expect(d[0]!.gamesBack).toBe(0);
      for (let i = 1; i < d.length; i++) expect(d[i]!.gamesBack).toBeGreaterThanOrEqual(d[i - 1]!.gamesBack);
    }
  });

  it('counts a Head Start, with make-up games for everyone else against the other conference', () => {
    const seed = seeds[3]!;
    // Five Head Start games (Wednesday to Sunday, 5–0), then Series 1 Monday to Wednesday (2–1).
    const headStart: StandingsGame[] = [3, 4, 5, 6, 7].map((gameNumber) => ({ seriesNumber: 0, gameNumber, result: 'W', margin: 2 }));
    const series1 = allGames((i) => (i === 2 ? 'L' : 'W')).slice(0, 3);
    const s = seasonStandings(seed, 1, [...headStart, ...series1], 3, 5);
    const all = s.conferences.flat();
    for (const r of all) expect(r.wins + r.losses).toBe(8);
    expect(all.find((r) => r.team === YOU)).toMatchObject({ wins: 7, losses: 1 });
    expect(all.reduce((n, r) => n + r.wins, 0)).toBe(all.reduce((n, r) => n + r.losses, 0));
    // The make-up games are against the other conference: division and conference records
    // are the same as without the Head Start.
    const without = seasonStandings(seed, 1, series1, 3).conferences.flat();
    for (const r of all) {
      const before = without.find((x) => x.team === r.team)!;
      expect([r.divWins, r.divLosses, r.conferenceWins, r.conferenceLosses]).toEqual([before.divWins, before.divLosses, before.conferenceWins, before.conferenceLosses]);
    }
    // Days settle one at a time: the first two make-up games don't change as more go final.
    const early = seasonStandings(seed, 1, headStart.slice(0, 2), 0, 2).conferences.flat();
    for (const r of early) expect(r.wins + r.losses).toBe(2);
  });

  it('gives a dominant season both titles, and a losing one neither', () => {
    const seed = seeds[2]!;
    expect(seasonStandings(seed, 1, allGames(() => 'W'), 84).titles).toEqual({ division: true, conference: true, league: true });
    expect(seasonStandings(seed, 1, allGames(() => 'L'), 84).titles).toEqual({ division: false, conference: false, league: false });
  });

  it('can win the season and still lose the division to a hot team', () => {
    // Somewhere across seeds and seasons, a winning record (46–38) isn't enough.
    let found = false;
    for (const seed of seeds) {
      for (let season = 1; season <= 8 && !found; season++) {
        const s = seasonStandings(seed, season, allGames((i) => (i % 84 < 46 ? 'W' : 'L')), 84);
        if (s.titles && !s.titles.division) found = true;
      }
    }
    expect(found).toBe(true);
  });

  it('ranks all 30 teams for the league title, and a conference champion can still miss it', () => {
    const seed = seeds[0]!;
    const s = seasonStandings(seed, 1, allGames((i) => (i % 3 === 0 ? 'L' : 'W')), 84);
    expect(s.league).toHaveLength(30);
    expect(s.league[0]!.gamesBack).toBe(0);
    for (let i = 1; i < 30; i++) expect(s.league[i]!.gamesBack).toBeGreaterThanOrEqual(s.league[i - 1]!.gamesBack);
    // The league leader leads its own conference too.
    expect(s.conferences.some((c) => c[0]!.team === s.league[0]!.team)).toBe(true);
    let found = false;
    for (const sd of seeds) {
      for (let season = 1; season <= 8 && !found; season++) {
        const t = seasonStandings(sd, season, allGames((i) => (i % 84 < 54 ? 'W' : 'L')), 84);
        if (t.titles?.conference && !t.titles.league) found = true;
      }
    }
    expect(found).toBe(true);
  });

  it('is the same every time for the same season', () => {
    const seed = seeds[3]!;
    const games = allGames((i) => (i % 2 ? 'W' : 'L'));
    expect(seasonStandings(seed, 2, games, 84)).toMatchObject({ divisions: seasonStandings(seed, 2, games, 84).divisions });
  });
});

describe('team names that fit', () => {
  it('keeps every new team’s name within TEAM_NAME_MAX, with no retired nickname', () => {
    for (let u = 0; u < 200; u++) {
      for (const t of generateLeague(leagueSeedFor(`fit-${u}`))) {
        expect(t.name.length).toBeLessThanOrEqual(TEAM_NAME_MAX);
        expect(t.mascot).not.toMatch(/Johnny-Come-Latelies|One-More-Episodes/);
      }
    }
  });

  it('tells which names break the rules, and draws a replacement that fits and clashes with nothing', () => {
    expect(teamNameNeedsReplacing('Joplin Johnny-Come-Latelies')).toBe(true);
    expect(teamNameNeedsReplacing('Oxford One-More-Episodes')).toBe(true);
    expect(teamNameNeedsReplacing('Pontiac Procrastinators')).toBe(false);
    const others = generateLeague(leagueSeedFor('swap')).map((t) => t.name).slice(1);
    const name = replacementTeamName(others, 42);
    expect(name.length).toBeLessThanOrEqual(TEAM_NAME_MAX);
    expect(teamNameNeedsReplacing(name)).toBe(false);
    expect(others.map((n) => n.split(' ').at(-1))).not.toContain(name.split(' ').at(-1));
  });

  it('names the two conferences, with short forms for division names', () => {
    expect(CONFERENCE_NAMES).toEqual(['Early Bird Conference', 'Night Owl Conference']);
    expect(CONFERENCE_ABBREVIATIONS).toEqual(['EBC', 'NOC']);
  });
});
