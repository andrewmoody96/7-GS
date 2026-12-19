// 2.0: the weekly off day. A player can pick one standing weekday with no game; that
// day's game is final from the start as a no-decision ('off'), like a suspended game
// that couldn't resume. It counts as neither a W nor an L, so taking one never helps or
// hurts the record. A week copies the setting until it begins, then keeps it: changing
// the setting moves the off day from next week on, never in a week already under way.
// Head Start weeks (series 0) have no off day; nothing makes up or resumes on one
// (rules rainoutOptions / suspensionOptions).

import { localDateOf, weekday } from '@7gs/rules';
import { and, eq, gt, gte } from 'drizzle-orm';
import type { Db } from '../db/client';
import { games, lineupEntries, series, users, type GameRow, type SeriesRow, type UserRow } from '../db/schema';
import { dropHoldsForGame } from './ilHolds';
import { isDayOver } from './lineups';
import { starterFor } from './starters';
import { conflict } from '../errors';

/** The off day a new series takes from the player's setting. */
export function offDayForSeries(user: Pick<UserRow, 'offDay'>, number: number): number | null {
  return number >= 1 ? (user.offDay ?? null) : null;
}

/** Is this the game that should be the series' off day? (Its own, never a makeup.) */
function shouldBeOff(row: Pick<SeriesRow, 'offDay'>, game: GameRow): boolean {
  return row.offDay !== null && game.gameNumber === row.offDay && !game.postponed && !game.suspended && game.slot === 1;
}

/**
 * Make the series' games match its off day: its game becomes the 'off' no-decision
 * (anything planned for it is cleared), and a game that was the off day but no longer
 * is goes back to being an ordinary unbuilt game. Played or locked games never change.
 */
export async function applyOffDay(tx: Db, user: UserRow, row: SeriesRow, now: Date): Promise<void> {
  const rows = await tx.select().from(games).where(eq(games.seriesId, row.id));
  for (const game of rows) {
    const off = game.resultDetail === 'off';
    if (shouldBeOff(row, game) && !off) {
      if (game.status !== 'scheduled' || game.lockedAt !== null) continue;
      await tx.delete(lineupEntries).where(eq(lineupEntries.gameId, game.id));
      await dropHoldsForGame(tx, game.id);
      await tx
        .update(games)
        .set({
          status: 'final',
          result: null,
          resultDetail: 'off',
          templateId: null,
          starterName: 'Off day',
          threshold: 1,
          minTasks: null,
          lockTime: null,
          timeZone: game.timeZone ?? user.timezone,
          lineupBuiltAt: game.lineupBuiltAt ?? now,
          lockedAt: null,
          runs: 0,
          tasksDone: 0,
          missedRequired: 0,
          rallyDeadline: null,
          finalizedAt: now,
          reviewedAt: null,
        })
        .where(and(eq(games.id, game.id), eq(games.status, 'scheduled')));
    } else if (!shouldBeOff(row, game) && off) {
      // Back to a normal day: built from its starter at the start of the day (or when
      // the week's card is opened for planning).
      await tx
        .update(games)
        .set({
          status: 'scheduled',
          result: null,
          resultDetail: null,
          templateId: null,
          starterName: null,
          threshold: null,
          minTasks: null,
          lockTime: null,
          timeZone: null,
          lineupBuiltAt: null,
          lockedAt: null,
          runs: 0,
          tasksDone: 0,
          missedRequired: 0,
          finalizedAt: null,
        })
        .where(eq(games.id, game.id));
    }
  }
}

/** The name a played off day goes by. */
export function playedOffDayName(starterName: string): string {
  return `${starterName} (Off Day)`;
}

/**
 * The player wants to play on their off day after all: the game becomes an ordinary open
 * game, named for that weekday's default lineup, with an empty lineup (runs to win comes from what they add: every add is a must-hit).
 * Only until the day ends. The caller adds the task.
 */
export async function playOffDay(tx: Db, user: UserRow, game: GameRow, now: Date): Promise<GameRow> {
  if (game.resultDetail !== 'off') return game;
  if (isDayOver(game, user, now)) throw conflict('GAME_FINAL', 'The game day is over.', 'DAY_OVER');
  // Named for that weekday's default lineup, marked as the off day: "Midweek Grind (Off Day)".
  const starter = await starterFor(tx, user, weekday(game.scheduledDate), now);
  const [row] = await tx
    .update(games)
    .set({
      status: 'scheduled',
      result: null,
      resultDetail: null,
      finalizedAt: null,
      threshold: 1,
      starterName: playedOffDayName(starter.name),
      lineupBuiltAt: game.lineupBuiltAt ?? now,
    })
    .where(and(eq(games.id, game.id), eq(games.resultDetail, 'off')))
    .returning();
  return row ?? game;
}

/**
 * A played off day emptied again while the week is still being planned goes back to
 * being the off day (after the week's first pitch, lineups only grow, so it can't).
 */
export async function restOffDayIfEmpty(tx: Db, user: UserRow, row: SeriesRow, game: GameRow, now: Date): Promise<void> {
  if (!shouldBeOff(row, game) || game.status !== 'scheduled' || game.lockedAt !== null) return;
  const [entry] = await tx
    .select({ id: lineupEntries.id })
    .from(lineupEntries)
    .where(and(eq(lineupEntries.gameId, game.id), eq(lineupEntries.role, 'lineup')))
    .limit(1);
  if (entry) return;
  await applyOffDay(tx, user, row, now);
}

/**
 * Save the standing off day (or none) and apply it to every week that hasn't begun
 * (series starting after today). The week being played keeps the off day it had.
 */
export async function setOffDay(tx: Db, user: UserRow, offDay: number | null, now: Date): Promise<UserRow> {
  const [updated] = await tx.update(users).set({ offDay }).where(eq(users.id, user.id)).returning();
  const saved = updated ?? { ...user, offDay };
  const today = localDateOf(now, saved.timezone);
  const upcoming = await tx
    .select()
    .from(series)
    .where(and(eq(series.userId, user.id), gt(series.startDate, today), gte(series.number, 1)));
  for (const row of upcoming) {
    const [changed] = await tx.update(series).set({ offDay }).where(eq(series.id, row.id)).returning();
    await applyOffDay(tx, saved, changed ?? { ...row, offDay }, now);
  }
  return saved;
}
