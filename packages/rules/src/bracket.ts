// The playoff bracket of a 2.0 season (GAME_DESIGN §8a). Four teams per conference: the
// three division winners and one wild card (the best record among the rest), seeded by
// record, 1 v 4 and 2 v 3. Conference Semifinals in week 10, the Conference Championship
// Series in week 11, the League Championship Series in week 12: one best-of-7 a week.
//
// The player's series are decided by their own games; every other series is simulated a
// game a day from the teams' season strengths, so the bracket fills in as the week goes.
// Teams out of the playoffs (the player included) play Exhibition series.

import {
  hashSeed,
  log5,
  mulberry32,
  seasonSchedule,
  shuffle,
  teamStrengths,
  YOU,
  type SeasonStandings,
} from './opponents';
import { PLAYOFF_ROUNDS, type PlayoffRound, type PlayoffsFrom } from './playoffs';

export interface PlayoffSeed {
  team: number;
  /** 1–4 within the conference, by record. */
  seed: number;
  divisionWinner: boolean;
}

/** Each conference's four playoff teams, best seed first. Final standings only. */
export function playoffSeeds(standings: SeasonStandings): [PlayoffSeed[], PlayoffSeed[]] {
  const seedsOf = (conference: 0 | 1): PlayoffSeed[] => {
    const winners = new Set([0, 1, 2].map((i) => standings.divisions[conference * 3 + i]![0]!.team));
    const table = standings.conferences[conference]!;
    const wildCard = table.find((r) => !winners.has(r.team))!.team;
    return table
      .filter((r) => winners.has(r.team) || r.team === wildCard)
      .map((r, i) => ({ team: r.team, seed: i + 1, divisionWinner: winners.has(r.team) }));
  };
  return [seedsOf(0), seedsOf(1)];
}

/** The player's series in a playoff round, as their games stand (rules seriesStatus). */
export interface PlayerSeries {
  wins: number;
  losses: number;
  /** Decided: four wins either way, or the series is complete. null while it isn't. */
  result: 'won' | 'lost' | null;
  /** Every game final (a complete series tied on games and runs goes to the higher seed). */
  complete: boolean;
}

export interface BracketTeam {
  team: number;
  seed: number;
}

export interface BracketSeries {
  round: PlayoffRound;
  /** The conference, or null for the League Championship Series. */
  conference: 0 | 1 | null;
  /** The better seed (in the league final, the better regular-season record). */
  high: BracketTeam;
  low: BracketTeam;
  highWins: number;
  lowWins: number;
  /** Games final so far. */
  played: number;
  /** The team that advanced, once decided. */
  winner: number | null;
  /** The player's series. */
  yours: boolean;
}

export interface Bracket {
  seeds: [PlayoffSeed[], PlayoffSeed[]];
  /** Conference 0's 1 v 4 and 2 v 3, then conference 1's. */
  semifinals: BracketSeries[];
  /** Each conference's final, once both its semifinals are decided. */
  conferenceFinals: [BracketSeries | null, BracketSeries | null];
  /** Once both conference finals are decided. */
  leagueFinal: BracketSeries | null;
  player: {
    seed: number | null;
    /** Made the playoffs (Playoff Trips). */
    qualified: boolean;
    /** The round they were knocked out in, or null (didn't qualify, or still alive or champion). */
    outIn: PlayoffRound | null;
    conferenceChampion: boolean;
    leagueChampion: boolean;
  };
}

export interface BracketInput {
  leagueSeed: number;
  seasonNumber: number;
  from: PlayoffsFrom;
  /** Final regular-season standings (complete). */
  standings: SeasonStandings;
  /** Postseason days gone final: 0–21 (7 a round). */
  postseasonDays: number;
  /** The player's series so far, by round (only the rounds they're in matter). */
  player: Partial<Record<PlayoffRound, PlayerSeries>>;
}

/** The bracket so far, or null until the regular season is complete. */
export function playoffBracket(input: BracketInput): Bracket | null {
  const { standings } = input;
  if (!standings.complete) return null;
  const seeds = playoffSeeds(standings);
  const strength = teamStrengths(input.leagueSeed, input.seasonNumber, input.from);
  const leagueOrder = new Map(standings.league.map((r, i) => [r.team, i]));

  const series = (round: PlayoffRound, conference: 0 | 1 | null, a: BracketTeam, b: BracketTeam): BracketSeries => {
    const aFirst = a.seed !== b.seed ? a.seed < b.seed : leagueOrder.get(a.team)! < leagueOrder.get(b.team)!;
    const [high, low] = aFirst ? [a, b] : [b, a];
    const days = Math.max(0, Math.min(7, input.postseasonDays - PLAYOFF_ROUNDS.indexOf(round) * 7));
    if (high.team === YOU || low.team === YOU) {
      const mine = input.player[round] ?? { wins: 0, losses: 0, result: null, complete: false };
      const youHigh = high.team === YOU;
      const other = youHigh ? low.team : high.team;
      let winner: number | null = mine.result === 'won' ? YOU : mine.result === 'lost' ? other : null;
      if (winner === null && mine.complete) winner = high.team;
      return {
        round,
        conference,
        high,
        low,
        highWins: youHigh ? mine.wins : mine.losses,
        lowWins: youHigh ? mine.losses : mine.wins,
        played: mine.wins + mine.losses,
        winner,
        yours: true,
      };
    }
    // Simulated a game a day; it stops at four wins.
    const random = mulberry32(hashSeed(`${input.leagueSeed}:playoffs:${input.seasonNumber}:${round}:${high.team}:${low.team}`));
    const pHigh = log5(strength[high.team]!, strength[low.team]!);
    let highWins = 0;
    let lowWins = 0;
    let played = 0;
    for (let day = 0; day < 7 && highWins < 4 && lowWins < 4; day++) {
      const highWon = random() < pHigh;
      if (day >= days) continue;
      if (highWon) highWins++;
      else lowWins++;
      played++;
    }
    const winner = highWins === 4 ? high.team : lowWins === 4 ? low.team : null;
    return { round, conference, high, low, highWins, lowWins, played, winner, yours: false };
  };

  const seedOf = (team: number): BracketTeam => {
    const s = seeds[0].find((x) => x.team === team) ?? seeds[1].find((x) => x.team === team)!;
    return { team, seed: s.seed };
  };
  const semifinals = ([0, 1] as const).flatMap((c) => [
    series('semifinal', c, seedOf(seeds[c][0]!.team), seedOf(seeds[c][3]!.team)),
    series('semifinal', c, seedOf(seeds[c][1]!.team), seedOf(seeds[c][2]!.team)),
  ]);
  const conferenceFinals = ([0, 1] as const).map((c) => {
    const [a, b] = [semifinals[c * 2]!, semifinals[c * 2 + 1]!];
    return a.winner !== null && b.winner !== null ? series('conferenceFinal', c, seedOf(a.winner), seedOf(b.winner)) : null;
  }) as [BracketSeries | null, BracketSeries | null];
  const [f0, f1] = conferenceFinals;
  const leagueFinal =
    f0?.winner != null && f1?.winner != null ? series('leagueFinal', null, seedOf(f0.winner), seedOf(f1.winner)) : null;

  const mySeed = seeds[0].find((x) => x.team === YOU) ?? seeds[1].find((x) => x.team === YOU) ?? null;
  const all = [...semifinals, ...conferenceFinals, leagueFinal].filter((x): x is BracketSeries => x !== null);
  const lost = all.find((x) => x.yours && x.winner !== null && x.winner !== YOU);
  return {
    seeds,
    semifinals,
    conferenceFinals,
    leagueFinal,
    player: {
      seed: mySeed?.seed ?? null,
      qualified: mySeed !== null,
      outIn: lost?.round ?? null,
      conferenceChampion: conferenceFinals.some((x) => x?.yours && x.winner === YOU),
      leagueChampion: leagueFinal?.yours === true && leagueFinal.winner === YOU,
    },
  };
}

export interface PostseasonOpponent {
  slot: number;
  /** A playoff series, or an Exhibition for a team that's out. */
  kind: 'playoff' | 'exhibition';
  round: PlayoffRound;
  /** Playoff series only. */
  yourSeed: number | null;
  opponentSeed: number | null;
}

/** The series of a round that are set so far. */
function seriesIn(bracket: Bracket, round: PlayoffRound): BracketSeries[] {
  if (round === 'semifinal') return bracket.semifinals;
  if (round === 'conferenceFinal') return bracket.conferenceFinals.filter((x): x is BracketSeries => x !== null);
  return bracket.leagueFinal ? [bracket.leagueFinal] : [];
}

const SERIES_IN_ROUND: Record<PlayoffRound, number> = { semifinal: 4, conferenceFinal: 2, leagueFinal: 1 };

/**
 * Who the player plays in a playoff week (series 10–12): their bracket opponent while
 * they're alive, otherwise an Exhibition against a team that isn't playing in that round,
 * preferring one they haven't faced this season (or in an earlier Exhibition). null while
 * they're alive but the round's matchup isn't set (the round before isn't decided).
 */
export function postseasonOpponent(
  bracket: Bracket,
  round: PlayoffRound,
  input: Pick<BracketInput, 'leagueSeed' | 'seasonNumber' | 'from'>,
): PostseasonOpponent | null {
  const inRound = seriesIn(bracket, round);
  const mine = inRound.find((x) => x.yours);
  if (mine) {
    const you = mine.high.team === YOU ? mine.high : mine.low;
    const them = mine.high.team === YOU ? mine.low : mine.high;
    return { slot: them.team, kind: 'playoff', round, yourSeed: you.seed, opponentSeed: them.seed };
  }
  const alive = bracket.player.qualified && bracket.player.outIn === null;
  if (alive) return null;

  // Exhibition: anyone not busy in this round's playoff series. If the round isn't fully
  // set yet, everyone still alive in the bracket counts as busy.
  const busy = new Set(inRound.flatMap((x) => [x.high.team, x.low.team]));
  if (inRound.length < SERIES_IN_ROUND[round]) {
    for (const x of [...bracket.semifinals, ...bracket.conferenceFinals]) {
      if (!x) continue;
      if (x.winner === null) [x.high.team, x.low.team].forEach((t) => busy.add(t));
      else busy.add(x.winner);
    }
  }
  const faced = new Set(seasonSchedule(input.leagueSeed, input.seasonNumber, input.from).map((x) => x.slot));
  for (const earlier of PLAYOFF_ROUNDS.slice(0, PLAYOFF_ROUNDS.indexOf(round))) {
    const before = postseasonOpponent(bracket, earlier, input);
    if (before) faced.add(before.slot);
  }
  const candidates = Array.from({ length: YOU }, (_, t) => t).filter((t) => !busy.has(t));
  const fresh = candidates.filter((t) => !faced.has(t));
  const random = mulberry32(hashSeed(`${input.leagueSeed}:exhibition:${input.seasonNumber}:${round}`));
  const pool = shuffle(fresh.length > 0 ? fresh : candidates, random);
  return { slot: pool[0]!, kind: 'exhibition', round, yourSeed: null, opponentSeed: null };
}
