// Playoffs (2.0, GAME_DESIGN §8a). A 2.0 season keeps the 13 weeks but splits them: 9
// regular-season series, then three playoff weeks (Conference Semifinals, Conference
// Championship Series, League Championship Series), then Review Week. Everyone plays a
// series every week: teams that miss the playoffs, or are knocked out, play Exhibition.
//
// Seasons switch to 2.0 by one value per player, `PlayoffsFrom`: the season (and the
// series within it) where 2.0 begins. Seasons before it are 1.x (12 regular series, no
// playoffs); a season that converted mid-way keeps the series it had already played.

import type { SeasonAnchor } from './calendar';
import { calendarPosition } from './calendar';
import type { LocalDate } from './dates';
import type { Theme } from './themes';

/** Regular-season series in a 2.0 season. */
export const REGULAR_SERIES = 9;
/** Regular-season games in a 2.0 season (standings and titles count these only). */
export const REGULAR_GAMES = REGULAR_SERIES * 7;
/** A season still in series 1–6 when 2.0 arrives converts; later ones finish under 1.x. */
export const LAST_SERIES_TO_CONVERT = 6;
/** Standings start marking the race (x, y, z, e) from this week. */
export const RACE_MARKS_FROM_SERIES = 6;

/**
 * Where 2.0 begins for a player: from `fromSeries` of `season` (1 = the whole season), and
 * every season after. null: not yet (every season is 1.x).
 */
export type PlayoffsFrom = { season: number; fromSeries: number } | null;

export type SeasonFormat = 'classic' | 'playoffs';

export function seasonFormat(playoffsFrom: PlayoffsFrom, seasonNumber: number): SeasonFormat {
  return playoffsFrom !== null && seasonNumber >= playoffsFrom.season ? 'playoffs' : 'classic';
}

/** A 2.0 season that started under 1.x: its first `fromSeries - 1` series were 1.x series. */
export function convertedSeason(playoffsFrom: PlayoffsFrom, seasonNumber: number): boolean {
  return playoffsFrom !== null && playoffsFrom.season === seasonNumber && playoffsFrom.fromSeries > 1;
}

/**
 * Where 2.0 begins for a player, from where they stand on the day it's released (a
 * Sunday, so every series in progress is on its last game). Deterministic: it doesn't
 * matter when they next open the app.
 *
 * - Spring Training, or a Head Start week: the season about to start is 2.0.
 * - Series 1–6: 2.0 from the next series of this season.
 * - Series 7–12: this season finishes under 1.x; the next one is 2.0.
 * - Review Week or a break after it: the next season is 2.0.
 */
export function playoffsFromFor(anchor: SeasonAnchor, releaseDay: LocalDate): NonNullable<PlayoffsFrom> {
  const pos = calendarPosition(anchor, releaseDay);
  if (pos.phase === 'preseason') return { season: pos.seasonNumber, fromSeries: 1 };
  if (pos.phase === 'offseason') return { season: pos.seasonNumber + 1, fromSeries: 1 };
  if (pos.seriesNumber <= LAST_SERIES_TO_CONVERT) return { season: pos.seasonNumber, fromSeries: pos.seriesNumber + 1 };
  return { season: pos.seasonNumber + 1, fromSeries: 1 };
}

// ── Rounds ──────────────────────────────────────────────────────────────────

export const PLAYOFF_ROUNDS = ['semifinal', 'conferenceFinal', 'leagueFinal'] as const;
export type PlayoffRound = (typeof PLAYOFF_ROUNDS)[number];

/** The playoff round a 2.0 series falls in (10, 11, 12), or null for the regular season. */
export function roundOf(seriesNumber: number): PlayoffRound | null {
  return PLAYOFF_ROUNDS[seriesNumber - REGULAR_SERIES - 1] ?? null;
}

/** The series number a round is played in. */
export function seriesOfRound(round: PlayoffRound): number {
  return REGULAR_SERIES + 1 + PLAYOFF_ROUNDS.indexOf(round);
}

export interface RoundName {
  /** "Conference Championship Series" */
  full: string;
  /** For the top bar: "Conf. Championship". */
  short: string;
}

/**
 * Each sport's words for the rounds: its natural word, never a trophy or brand name
 * (GAME_DESIGN §8a, Round names by sport).
 */
export const ROUND_NAMES: Record<Theme, Record<PlayoffRound, RoundName>> = {
  baseball: {
    semifinal: { full: 'Conference Semifinals', short: 'Conf. Semifinals' },
    conferenceFinal: { full: 'Conference Championship Series', short: 'Conf. Championship' },
    leagueFinal: { full: 'League Championship Series', short: 'League Championship' },
  },
  basketball: {
    semifinal: { full: 'Conference Semifinals', short: 'Conf. Semifinals' },
    conferenceFinal: { full: 'Conference Finals', short: 'Conf. Finals' },
    leagueFinal: { full: 'League Finals', short: 'League Finals' },
  },
  hockey: {
    semifinal: { full: 'Conference Semifinal', short: 'Conf. Semifinal' },
    conferenceFinal: { full: 'Conference Final', short: 'Conf. Final' },
    leagueFinal: { full: 'League Final', short: 'League Final' },
  },
};

/** What a week out of the playoffs is called, in every sport. */
export const EXHIBITION = 'Exhibition';
