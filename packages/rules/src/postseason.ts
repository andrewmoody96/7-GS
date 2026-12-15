// A 2.0 season's playoff picture from the player's games (GAME_DESIGN §8a), shared by the
// API and the demo so both read the same: the regular-season standings, the bracket, when
// the player was eliminated or knocked out, and what the playoff badges need.
//
// Everything comes from the player's final games and how many days have gone final. Which
// of the player's weeks 10–12 were playoff series follows from the bracket itself: week 10
// is a Conference Semifinal if they qualified, week 11 a Conference Championship Series if
// they won it, and so on. Any other week 10–12 is an Exhibition.

import { playoffBracket, type Bracket, type PlayerSeries } from './bracket';
import { SERIES_LENGTH, WINS_TO_CLINCH } from './constants';
import type { LocalDate } from './dates';
import { seasonStandings, YOU, type SeasonStandings, type StandingsGame } from './opponents';
import {
  PLAYOFF_ROUNDS,
  RACE_MARKS_FROM_SERIES,
  REGULAR_GAMES,
  REGULAR_SERIES,
  seasonFormat,
  seriesOfRound,
  type PlayoffRound,
  type PlayoffsFrom,
} from './playoffs';

/**
 * The day 2.0 is released: where each player stands on this (local) date decides where 2.0
 * begins for them (rules playoffsFromFor). A Sunday, so a series in progress is on its last
 * game; the deploy can land the evening before without changing anyone's answer.
 */
export const PLAYOFFS_RELEASE_DAY: LocalDate = '2026-12-20' as LocalDate;

/** Days in a season's 12 weeks of play. */
const SEASON_DAYS = 12 * 7;

/** A game's day in the season: 1 for Opening Day (series 1, game 1) to 84. */
export function seasonDayOf(g: Pick<StandingsGame, 'seriesNumber' | 'gameNumber'>): number {
  return (g.seriesNumber - 1) * 7 + g.gameNumber;
}

export interface SeasonPlayoffsInput {
  leagueSeed: number;
  seasonNumber: number;
  from: PlayoffsFrom;
  /** The player's final games this season (Head Start and weeks 1–12). */
  games: readonly StandingsGame[];
  /** Days gone final from Opening Day: 0–84. */
  daysSettled: number;
  /** Head Start days gone final (rules seasonStandings). */
  headStartSettled?: number;
  /**
   * Work out when the player was eliminated (inHunt, eliminatedAfter, afterOut): a standings
   * run per day from week 6, so leave it off when only the bracket is needed. Default true.
   */
  race?: boolean;
}

export interface SeasonPlayoffs {
  /** Regular-season standings so far (weeks 1–9). */
  standings: SeasonStandings;
  /** null until the regular season is complete. */
  bracket: Bracket | null;
  /** The player's series in each round they reached. */
  player: Partial<Record<PlayoffRound, PlayerSeries>>;
  /** Days settled when the player was first marked eliminated (e); null if never. */
  eliminatedAfter: number | null;
  /** The season day their playoff run ended in a loss; null if it didn't (yet). */
  knockedOutAfter: number | null;
  /** Not eliminated going into week 9 (null until then). */
  inHunt: boolean | null;
  /** Decided games in their playoff series. */
  playoffWins: number;
  /** W–L from being eliminated or knocked out to the end of week 12; null if never out. */
  afterOut: { wins: number; losses: number } | null;
}

/** A playoff week as the player's games stand, and the day it was decided. */
function playerSeriesOf(
  games: readonly StandingsGame[],
  seriesNumber: number,
): PlayerSeries & { decidedOn: number | null } {
  const week = games.filter((g) => g.seriesNumber === seriesNumber).sort((a, b) => a.gameNumber - b.gameNumber);
  let wins = 0;
  let losses = 0;
  let runDiff = 0;
  let result: 'won' | 'lost' | null = null;
  let decidedOn: number | null = null;
  for (const g of week) {
    if (g.result === 'W') wins++;
    else if (g.result === 'L') losses++;
    runDiff += g.result === null ? 0 : g.margin;
    if (result === null && (wins === WINS_TO_CLINCH || losses === WINS_TO_CLINCH)) {
      result = wins === WINS_TO_CLINCH ? 'won' : 'lost';
      decidedOn = seasonDayOf(g);
    }
  }
  // Every final counts toward complete, no-decisions included (rules seriesStatus).
  const complete = week.length >= SERIES_LENGTH;
  if (complete && result === null) {
    if (wins !== losses) result = wins > losses ? 'won' : 'lost';
    else if (runDiff !== 0) result = runDiff > 0 ? 'won' : 'lost';
    decidedOn = seriesNumber * 7;
  }
  return { wins, losses, result, complete, decidedOn };
}

/** The playoff picture of a 2.0 season so far; null for a 1.x (classic) season. */
export function seasonPlayoffs(input: SeasonPlayoffsInput): SeasonPlayoffs | null {
  const { leagueSeed, seasonNumber, from } = input;
  if (seasonFormat(from, seasonNumber) !== 'playoffs') return null;
  const settled = Math.max(0, Math.min(SEASON_DAYS, input.daysSettled));
  const headStart = input.headStartSettled ?? 0;
  const regularGames = input.games.filter((g) => g.seriesNumber <= REGULAR_SERIES);
  const standingsAt = (days: number) =>
    seasonStandings(
      leagueSeed,
      seasonNumber,
      regularGames.filter((g) => g.seriesNumber < 1 || seasonDayOf(g) <= days),
      days,
      headStart,
      from,
    );
  const standings = standingsAt(Math.min(settled, REGULAR_GAMES));

  // When the e mark first appears (it never goes away: marks are never wrong).
  let eliminatedAfter: number | null = null;
  const youOut = (s: SeasonStandings) => s.league.find((r) => r.team === YOU)?.mark === 'e';
  if (input.race !== false && youOut(standings)) {
    for (let d = (RACE_MARKS_FROM_SERIES - 1) * 7; d <= Math.min(settled, REGULAR_GAMES); d++) {
      if (youOut(standingsAt(d))) {
        eliminatedAfter = d;
        break;
      }
    }
  }
  const huntCheck = (REGULAR_SERIES - 1) * 7;
  const inHunt = settled < huntCheck ? null : eliminatedAfter === null || eliminatedAfter > huntCheck;

  // The bracket, round by round: a round's player series is the week's games while alive.
  const player: Partial<Record<PlayoffRound, PlayerSeries>> = {};
  const postseasonDays = Math.max(0, settled - REGULAR_GAMES);
  let knockedOutAfter: number | null = null;
  const bracketNow = () =>
    playoffBracket({ leagueSeed, seasonNumber, from, standings, postseasonDays, player });
  let bracket = bracketNow();
  let playoffWins = 0;
  if (bracket?.player.qualified) {
    for (const round of PLAYOFF_ROUNDS) {
      const now: Bracket = bracket!;
      const yours = [...now.semifinals, ...now.conferenceFinals, now.leagueFinal].some(
        (x) => x?.round === round && x.yours,
      );
      if (!yours) break;
      const mine = playerSeriesOf(input.games, seriesOfRound(round));
      player[round] = { wins: mine.wins, losses: mine.losses, result: mine.result, complete: mine.complete };
      playoffWins += mine.wins;
      bracket = bracketNow();
      if (bracket!.player.outIn === round) {
        knockedOutAfter = mine.decidedOn ?? seriesOfRound(round) * 7;
        break;
      }
      if (mine.result === null && !mine.complete) break;
    }
  }

  const outDay =
    eliminatedAfter !== null ? eliminatedAfter : knockedOutAfter !== null ? knockedOutAfter : null;
  let afterOut: SeasonPlayoffs['afterOut'] = null;
  if (outDay !== null) {
    const after = input.games.filter((g) => g.seriesNumber >= 1 && seasonDayOf(g) > outDay);
    afterOut = {
      wins: after.filter((g) => g.result === 'W').length,
      losses: after.filter((g) => g.result === 'L').length,
    };
  }
  return { standings, bracket, player, eliminatedAfter, knockedOutAfter, inHunt, playoffWins, afterOut };
}
