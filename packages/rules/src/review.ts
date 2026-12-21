// Scorer's review (GAME_DESIGN §4): the morning after, one look at last night's game.
// The first time the app is open on the next calendar day, a game that went final with
// lineup tasks left unchecked asks which of them were done before midnight. Checked ones
// count for that game, which is worked out again. It's offered once: answered (even with
// nothing) or not, it's gone, and so is the chance once that next day is over.

import { addDays, type LocalDate } from './dates';
import { isNoDecisionDetail, type GameResult, type GameStatus, type LineupRole, type ResultDetail } from './enums';
import { endOfLocalDay } from './time';

export interface ReviewEntry {
  role: LineupRole;
  completed: boolean;
}

export interface ReviewGame {
  playedDate: LocalDate;
  status: GameStatus;
  result: GameResult | null;
  resultDetail: ResultDetail | null;
  /** When the review was answered; null while it's still open. */
  reviewedAt: Date | null;
  entries: readonly ReviewEntry[];
}

/** Lineup tasks the review would offer: in the lineup and not checked off. */
export function reviewableEntries<E extends ReviewEntry>(entries: readonly E[]): E[] {
  return entries.filter((e) => e.role === 'lineup' && !e.completed);
}

/** True when `game` gets a Scorer's review on `today` (the user's local date). */
export function needsReview(game: ReviewGame, today: LocalDate): boolean {
  if (game.playedDate !== addDays(today, -1)) return false;
  if (game.status !== 'final' || game.reviewedAt !== null) return false;
  // A no-decision (suspended with no day left) has no result to change.
  if (game.result === null || isNoDecisionDetail(game.resultDetail)) return false;
  return reviewableEntries(game.entries).length > 0;
}

/** The time a check-off made in the review counts at: the last second of the game's day. */
export function reviewCheckoffAt(playedDate: LocalDate, timeZone: string): Date {
  return new Date(endOfLocalDay(playedDate, timeZone).getTime() - 1000);
}
