// The weekly lineup card (GAME_DESIGN §4a). Each series is planned as a week: anything
// goes until the week's first pitch, then lineups only grow (pinch hitters, bench adds).

import { SERIES_LENGTH } from './constants';
import { calendarPosition, type SeasonAnchor } from './calendar';
import { effectiveLockedAt } from './checkoff';
import { addDays, compareDates, nextMondayOnOrAfter, weekday, type LocalDate } from './dates';

export interface WeekGameLock {
  playedDate: LocalDate;
  lockedAt: Date | null;
  lockTime: string | null;
}

/**
 * The week locks at its first first pitch: the earliest lock (first check-off, manual
 * lock, or a scheduled lock time that has passed) of any game in the series.
 */
export function weekLockedAt(games: readonly WeekGameLock[], timeZone: string, now: Date): Date | null {
  let earliest: Date | null = null;
  for (const g of games) {
    const lock = effectiveLockedAt({ lockedAt: g.lockedAt, playedDate: g.playedDate, lockTime: g.lockTime, timeZone, now });
    if (lock && (earliest === null || lock.getTime() < earliest.getTime())) earliest = lock;
  }
  return earliest;
}

/**
 * - free: plan anything (add, remove, reorder, must-hits, runs to win)
 * - additions_only: after the week's first pitch; pinch hitters and bench adds only
 * - closed: the game is final or its day is over
 */
export const LINEUP_EDIT_POLICIES = ['free', 'additions_only', 'closed'] as const;
export type LineupEditPolicy = (typeof LINEUP_EDIT_POLICIES)[number];

export function lineupEditPolicy(input: { weekLocked: boolean; gameFinal: boolean; dayOver: boolean }): LineupEditPolicy {
  if (input.gameFinal || input.dayOver) return 'closed';
  return input.weekLocked ? 'additions_only' : 'free';
}

/**
 * Runs to win, worked out from a day's lineup (bench tasks don't count): every must-hit's
 * runs plus half of the other tasks' runs, rounded up. It never exceeds what the lineup
 * can score, so a day with tasks always starts winnable. An empty day still needs 1 run:
 * leave it empty and the loss stands; add to it and the first task sets the bar.
 */
export function lineupThreshold(lineup: readonly { points: number; required: boolean }[]): number {
  const must = lineup.filter((e) => e.required).reduce((sum, e) => sum + e.points, 0);
  const other = lineup.filter((e) => !e.required).reduce((sum, e) => sum + e.points, 0);
  return Math.max(1, must + Math.ceil(other / 2));
}

/**
 * A pinch hitter is a new must-hit; runs to win rises by exactly its runs. But a day
 * that was already out of reach (runs to win above everything in the lineup, as on an
 * empty day that needs 1 run) doesn't carry that shortfall forward: the raise starts
 * from what the lineup could score, so doing every task always wins. `lineupRuns` is
 * the lineup's total runs before the pinch hitter joins.
 */
export function pinchHitThreshold(threshold: number, points: number, lineupRuns: number = threshold): number {
  return Math.min(threshold, lineupRuns) + points;
}

/**
 * A substitution swaps one task's runs for another's, and runs to win follows the swap:
 * it moves by the difference (in − out), so the day is exactly as hard as before. Subbing
 * a 1-run task in for a 3-run task drops it by 2; a bigger task raises it. Never below 1.
 * Callers refuse a swap that would take it above LIMITS.thresholdMax.
 */
export function substitutionThreshold(threshold: number, outPoints: number, inPoints: number): number {
  return Math.max(1, threshold + inPoints - outPoints);
}

/** First day of next week's card opening: Friday (weekday 5). */
export const NEXT_WEEK_OPENS_WEEKDAY = 5;

/**
 * Series start dates the user can plan right now: the current week during the season
 * (or Opening Week during Spring Training), plus next week from Friday on when next
 * week is a game week.
 */
export function plannableWeeks(anchor: SeasonAnchor, today: LocalDate): LocalDate[] {
  const position = calendarPosition(anchor, today);
  const weeks: LocalDate[] = [];
  if (position.phase === 'preseason') return [position.openingDay];
  if (position.phase === 'season') weeks.push(position.seriesStart);
  if (weekday(today) >= NEXT_WEEK_OPENS_WEEKDAY) {
    const nextMonday = nextMondayOnOrAfter(addDays(today, 1));
    if (calendarPosition(anchor, nextMonday).phase === 'season') weeks.push(nextMonday);
  }
  return weeks;
}

/** The next date after `after` with a game (skips Review Week). For one-off carryovers. */
export function nextGameDate(anchor: SeasonAnchor, after: LocalDate): LocalDate {
  let d = addDays(after, 1);
  for (let i = 0; i < 400; i++, d = addDays(d, 1)) {
    if (calendarPosition(anchor, d).phase === 'season') return d;
  }
  throw new RangeError(`No game day found after ${after}`);
}

/** Dates of the series that starts on `seriesStart`. */
export function weekDates(seriesStart: LocalDate): LocalDate[] {
  return Array.from({ length: SERIES_LENGTH }, (_, i) => addDays(seriesStart, i));
}

/** True when `date` falls in the series that starts on `seriesStart`. */
export function isInWeek(seriesStart: LocalDate, date: LocalDate): boolean {
  return compareDates(date, seriesStart) >= 0 && compareDates(date, addDays(seriesStart, SERIES_LENGTH - 1)) <= 0;
}
