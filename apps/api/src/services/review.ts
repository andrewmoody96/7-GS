// The Scorer's review (GAME_DESIGN §4): the morning after, last night's final games with
// lineup tasks left unchecked ask which were done before midnight. Offered once
// (rules.needsReview): answering, with or without check-offs, closes it. A check-off made
// here counts at the last second of the game's day (rules.reviewCheckoffAt), is marked
// `checked_in_review`, and the game is worked out again like any late check-off.

import type { ReviewDto, ReviewRequestDto } from '@7gs/contracts';
import { addDays, localDateOf, needsReview, reviewableEntries, reviewCheckoffAt, type LocalDate } from '@7gs/rules';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../db/client';
import { games, lineupEntries, type GameRow, type UserRow } from '../db/schema';
import { conflict, validationFailed } from '../errors';
import { gameTimeZone, loadEntries } from './lineups';
import { rescoreFinalGame } from './rescore';
import { gameViews } from './views';

interface PendingReview {
  date: LocalDate;
  rows: GameRow[];
  /** Entry ids the review offers, by game id. */
  offered: Map<string, { id: string; taskId: string }[]>;
}

async function pendingReview(tx: Db, user: UserRow, now: Date): Promise<PendingReview | null> {
  const today = localDateOf(now, user.timezone);
  const date = addDays(today, -1);
  const rows = await tx
    .select()
    .from(games)
    .where(and(eq(games.userId, user.id), eq(games.playedDate, date), eq(games.status, 'final'), isNull(games.reviewedAt)))
    .orderBy(games.slot);
  if (rows.length === 0) return null;
  const entries = await loadEntries(
    tx,
    rows.map((r) => r.id),
  );
  const offered = new Map<string, { id: string; taskId: string }[]>();
  const open: GameRow[] = [];
  for (const row of rows) {
    const own = entries
      .filter((e) => e.gameId === row.id)
      .map((e) => ({ ...e, completed: e.completedClientAt !== null }));
    const review = { ...row, entries: own };
    if (!needsReview(review, today)) continue;
    open.push(row);
    offered.set(
      row.id,
      reviewableEntries(own).map((e) => ({ id: e.id, taskId: e.taskId })),
    );
  }
  return open.length > 0 ? { date, rows: open, offered } : null;
}

/** Today's `review`: last night's games still waiting for their Scorer's review. */
export async function reviewView(tx: Db, user: UserRow, now: Date): Promise<ReviewDto | null> {
  const pending = await pendingReview(tx, user, now);
  if (!pending) return null;
  return { date: pending.date, games: await gameViews(tx, user, pending.rows, now) };
}

/** Answer the review: count the chosen entries, work the games out again, and close it. */
export async function submitReview(tx: Db, user: UserRow, body: ReviewRequestDto, now: Date): Promise<void> {
  const pending = await pendingReview(tx, user, now);
  if (!pending || pending.date !== body.date) {
    throw conflict('NOT_ELIGIBLE', 'Last night’s Scorer’s review is closed.', 'REVIEW_CLOSED');
  }
  const chosen = new Set(body.entryIds);
  const offeredIds = new Set([...pending.offered.values()].flat().map((e) => e.id));
  const unknown = [...chosen].filter((id) => !offeredIds.has(id));
  if (unknown.length > 0) {
    throw validationFailed(
      [{ path: 'entryIds', message: 'Only last night’s unchecked lineup tasks can be checked off here.' }],
      'Only last night’s unchecked lineup tasks can be checked off here.',
    );
  }

  for (const row of pending.rows) {
    const picks = (pending.offered.get(row.id) ?? []).filter((e) => chosen.has(e.id));
    if (picks.length === 0) continue;
    await tx
      .update(lineupEntries)
      .set({
        completedClientAt: reviewCheckoffAt(row.playedDate, gameTimeZone(row, user)),
        completedReceivedAt: now,
        checkedInReview: true,
      })
      .where(
        inArray(
          lineupEntries.id,
          picks.map((e) => e.id),
        ),
      );
    // Each task settles its own one-off bookkeeping; the result follows all of them.
    let game = row;
    for (const pick of picks) game = await rescoreFinalGame(tx, user, game, pick.taskId, now);
  }
  await tx
    .update(games)
    .set({ reviewedAt: now })
    .where(
      inArray(
        games.id,
        pending.rows.map((r) => r.id),
      ),
    );
}
