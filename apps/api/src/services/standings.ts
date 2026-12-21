// Cached aggregates (series W–L/result, season record) and streaks. Every function
// rebuilds from the game rows, so calling it again changes nothing (finalizer
// idempotency) and a Rally Cap hit can refresh them immediately.

import {
  currentWinStreak,
  HEAD_START_SERIES,
  isIronMan,
  isNoDecisionDetail,
  longestWinStreak,
  scoreline,
  seasonRecord,
  seriesStatus,
  taskStreaks,
  type GameResult,
  type SeriesGameState,
} from '@7gs/rules';
import { and, asc, count, eq, inArray, isNotNull } from 'drizzle-orm';
import type { Db } from '../db/client';
import {
  games,
  lineupEntries,
  rallyRolls,
  seasons,
  series,
  taskDefinitions,
  type GameRow,
  type SeasonRow,
  type SeriesRow,
  type UserRow,
} from '../db/schema';
import { grantIronManRainout, grantSeriesBonusToken } from './allowances';

/** A final with no decision: a suspended game that couldn't be resumed (GAME_DESIGN §7), or an off day. */
export function isNoDecision(g: Pick<GameRow, 'status' | 'resultDetail'>): boolean {
  return g.status === 'final' && isNoDecisionDetail(g.resultDetail);
}

export function seriesGameStates(rows: readonly GameRow[]): SeriesGameState[] {
  return rows.map((g) => {
    const result = g.status === 'final' ? g.result : null;
    return {
      gameNumber: g.gameNumber,
      playedDate: g.playedDate,
      slot: g.slot,
      // rules.isIronMan only knows `postponed`; a suspended-and-resumed game also moved,
      // which denies Iron Man (see the contract change requests).
      postponed: g.postponed,
      suspended: g.suspended,
      result,
      noDecision: isNoDecision(g),
      off: g.status === 'final' && g.resultDetail === 'off',
      runDiff: (() => {
        if (result === null) return 0;
        const line = scoreline({ result, resultDetail: g.resultDetail, runs: g.runs, threshold: g.threshold ?? 1 });
        return line.us - line.them;
      })(),
    };
  });
}

export function seriesGames(tx: Db, seriesId: string): Promise<GameRow[]> {
  return tx.select().from(games).where(eq(games.seriesId, seriesId)).orderBy(asc(games.gameNumber));
}

export async function recomputeSeries(tx: Db, seriesId: string): Promise<SeriesRow> {
  // Lock before reading the games so concurrent recomputes (finalizer, Rally Cap) apply
  // one after the other instead of overwriting each other with stale counts.
  const [current] = await tx.select().from(series).where(eq(series.id, seriesId)).for('update');
  if (!current) throw new Error(`Series ${seriesId} not found`);
  const rows = await seriesGames(tx, seriesId);
  const states = seriesGameStates(rows);
  const status = seriesStatus(states, { unscored: current.number === HEAD_START_SERIES });
  const ironMan = current.closedAt ? isIronMan(states) : null;
  if (
    current.wins === status.wins &&
    current.losses === status.losses &&
    current.result === status.result &&
    current.ironMan === ironMan
  ) {
    return current;
  }
  const [row] = await tx
    .update(series)
    .set({ wins: status.wins, losses: status.losses, result: status.result, ironMan })
    .where(eq(series.id, seriesId))
    .returning();
  return row ?? current;
}

/** Final games of a season in chronological order (played_date, slot). */
export function seasonFinalGames(tx: Db, seasonId: string) {
  return tx
    .select({
      id: games.id,
      playedDate: games.playedDate,
      slot: games.slot,
      result: games.result,
      resultDetail: games.resultDetail,
      runs: games.runs,
      threshold: games.threshold,
    })
    .from(games)
    .innerJoin(series, eq(series.id, games.seriesId))
    .where(and(eq(series.seasonId, seasonId), eq(games.status, 'final')))
    .orderBy(asc(games.playedDate), asc(games.slot));
}

export async function recomputeSeason(tx: Db, seasonId: string): Promise<SeasonRow> {
  await tx.select({ id: seasons.id }).from(seasons).where(eq(seasons.id, seasonId)).for('update');
  const finals = await seasonFinalGames(tx, seasonId);
  const record = seasonRecord(
    finals.map((g) => ({ result: g.result, resultDetail: g.resultDetail, runs: g.runs, threshold: g.threshold ?? 0 })),
  );
  const decided = await tx
    .select({ result: series.result, n: count() })
    .from(series)
    .where(eq(series.seasonId, seasonId))
    .groupBy(series.result);
  const seriesWon = decided.find((d) => d.result === 'won')?.n ?? 0;
  const seriesLost = decided.find((d) => d.result === 'lost')?.n ?? 0;
  const [row] = await tx
    .update(seasons)
    .set({
      wins: record.wins,
      losses: record.losses,
      rallyWins: record.rallyWins,
      noDecisions: record.noDecisions,
      runDifferential: record.runDifferential,
      seriesWon,
      seriesLost,
    })
    .where(eq(seasons.id, seasonId))
    .returning();
  if (!row) throw new Error(`Season ${seasonId} not found`);
  return row;
}

export async function seasonWinStreaks(tx: Db, seasonId: string): Promise<{ current: number; longest: number }> {
  // No-decision finals freeze the streak: they are skipped, not counted as a break.
  const results = (await seasonFinalGames(tx, seasonId)).flatMap((g) => (g.result ? [g.result as GameResult] : []));
  return { current: currentWinStreak(results), longest: longestWinStreak(results) };
}

/**
 * Task streaks over lineup appearances in final games, oldest first (DATA_MODEL §6).
 * Days a task isn't in the lineup (bench, IL, Review Week) don't count either way.
 */
export async function recomputeTaskStreaks(tx: Db, taskIds: readonly string[]): Promise<void> {
  const ids = [...new Set(taskIds)];
  if (ids.length === 0) return;
  const rows = await tx
    .select({ taskId: lineupEntries.taskId, completedAt: lineupEntries.completedClientAt })
    .from(lineupEntries)
    .innerJoin(games, eq(games.id, lineupEntries.gameId))
    .where(
      and(
        inArray(lineupEntries.taskId, ids),
        eq(lineupEntries.role, 'lineup'),
        eq(games.status, 'final'),
        // No-decision games freeze task streaks.
        isNotNull(games.result),
      ),
    )
    .orderBy(asc(games.playedDate), asc(games.slot));
  const appearances = new Map<string, boolean[]>(ids.map((id) => [id, []]));
  for (const row of rows) appearances.get(row.taskId)?.push(row.completedAt !== null);

  for (const [taskId, list] of appearances) {
    const { current, longest } = taskStreaks(list);
    await tx
      .update(taskDefinitions)
      .set({ currentStreak: current, longestStreak: longest })
      .where(eq(taskDefinitions.id, taskId));
  }
}

export async function seriesRallyUsed(tx: Db, seriesId: string): Promise<boolean> {
  const [row] = await tx
    .select({ n: count() })
    .from(rallyRolls)
    .innerJoin(games, eq(games.id, rallyRolls.gameId))
    .where(eq(games.seriesId, seriesId));
  return (row?.n ?? 0) > 0;
}

/**
 * Close a series once its Sunday is settled: record Iron Man and grant the bonuses
 * (GAME_DESIGN §6–7). Safe to call again (e.g. after a Rally Cap hit changes a result).
 */
export async function closeSeries(tx: Db, user: UserRow, seriesId: string, now: Date): Promise<SeriesRow> {
  const rows = await seriesGames(tx, seriesId);
  const [current] = await tx.select().from(series).where(eq(series.id, seriesId));
  if (!current) throw new Error(`Series ${seriesId} not found`);
  // The Head Start isn't a series: no Iron Man, no series bonus.
  if (current.number === HEAD_START_SERIES) return current;
  if (rows.length < 7 || rows.some((g) => g.status !== 'final')) return current;

  if (!current.closedAt) await tx.update(series).set({ closedAt: now }).where(eq(series.id, seriesId));
  const closed = await recomputeSeries(tx, seriesId);
  const [season] = await tx.select().from(seasons).where(eq(seasons.id, closed.seasonId));
  if (!season) throw new Error(`Season ${closed.seasonId} not found`);
  await recomputeSeason(tx, season.id);

  if (closed.ironMan) await grantIronManRainout(tx, user, closed, season, now);
  if (closed.result === 'won' && !(await seriesRallyUsed(tx, seriesId))) {
    await grantSeriesBonusToken(tx, user, closed, now);
  }
  return closed;
}
