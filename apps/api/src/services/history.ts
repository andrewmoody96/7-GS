// History and career (GAME_DESIGN §5): every season so far, each season's series, and
// lifetime totals. Read-only views over the cached season and series rows.

import type { CareerDto, SeasonDto, SeriesSummaryDto } from '@7gs/contracts';
import { bestSeason, currentWinStreak, displayMargin, longestWinStreak, type GameResult } from '@7gs/rules';
import { and, asc, desc, eq, isNotNull } from 'drizzle-orm';
import type { Db } from '../db/client';
import { games, seasons, series, type UserRow } from '../db/schema';
import { seasonTitles } from './leagueStandings';
import { seasonPlayoffsOf } from './playoffs';
import { loadUserSeason } from './seasons';
import { themeOf } from './users';
import { seasonView, seriesSummaryView } from './views';

export async function listSeasons(tx: Db, user: UserRow): Promise<SeasonDto[]> {
  const rows = await tx.select().from(seasons).where(eq(seasons.userId, user.id)).orderBy(desc(seasons.number));
  const out: SeasonDto[] = [];
  for (const row of rows) out.push(await seasonView(tx, user, row));
  return out;
}

export async function listSeasonSeries(tx: Db, user: UserRow, seasonId: string): Promise<SeriesSummaryDto[]> {
  const season = await loadUserSeason(tx, user.id, seasonId);
  const rows = await tx.select().from(series).where(eq(series.seasonId, season.id)).orderBy(asc(series.number));
  return rows.map((row) => seriesSummaryView(row, season.number));
}

async function careerDisplayDifferential(tx: Db, user: UserRow): Promise<number> {
  const theme = themeOf(user);
  const finals = await tx
    .select({ id: games.id, result: games.result, resultDetail: games.resultDetail, runs: games.runs, threshold: games.threshold })
    .from(games)
    .where(and(eq(games.userId, user.id), eq(games.status, 'final')));
  return finals.reduce((n, g) => n + displayMargin(theme, { ...g, threshold: g.threshold ?? 1 }), 0);
}

async function titleCounts(
  tx: Db,
  user: UserRow,
  rows: (typeof seasons.$inferSelect)[],
): Promise<{
  divisionTitles: number;
  conferenceTitles: number;
  leagueTitles: number;
  playoffTrips: number;
  conferenceChamps: number;
  leagueChamps: number;
}> {
  const counts = { divisionTitles: 0, conferenceTitles: 0, leagueTitles: 0, playoffTrips: 0, conferenceChamps: 0, leagueChamps: 0 };
  for (const row of rows) {
    const titles = await seasonTitles(tx, row);
    if (titles?.division) counts.divisionTitles++;
    if (titles?.conference) counts.conferenceTitles++;
    if (titles?.league) counts.leagueTitles++;
    if (row.status === 'upcoming') continue;
    const player = (await seasonPlayoffsOf(tx, user, row, { race: false }))?.bracket?.player;
    if (player?.qualified) counts.playoffTrips++;
    if (player?.conferenceChampion) counts.conferenceChamps++;
    if (player?.leagueChampion) counts.leagueChamps++;
  }
  return counts;
}

export async function career(tx: Db, user: UserRow): Promise<CareerDto> {
  const rows = await tx.select().from(seasons).where(eq(seasons.userId, user.id));
  const sum = (pick: (s: (typeof rows)[number]) => number) => rows.reduce((n, s) => n + pick(s), 0);
  const wins = sum((s) => s.wins);
  const losses = sum((s) => s.losses);
  // Streaks run on across Review Weeks: they pause there, never break (GAME_DESIGN §5).
  const results = (
    await tx
      .select({ result: games.result })
      .from(games)
      .where(and(eq(games.userId, user.id), eq(games.status, 'final'), isNotNull(games.result)))
      .orderBy(asc(games.playedDate), asc(games.slot))
  ).flatMap((g) => (g.result ? [g.result as GameResult] : []));
  const best = bestSeason(rows.map((s) => ({ number: s.number, wins: s.wins, losses: s.losses })));
  return {
    seasonsPlayed: rows.filter((s) => s.wins + s.losses > 0).length,
    wins,
    losses,
    winPct: wins + losses === 0 ? null : Math.round((wins / (wins + losses)) * 1000) / 1000,
    rallyWins: sum((s) => s.rallyWins),
    seriesWon: sum((s) => s.seriesWon),
    seriesLost: sum((s) => s.seriesLost),
    runDifferential: sum((s) => s.runDifferential),
    displayDifferential: await careerDisplayDifferential(tx, user),
    currentWinStreak: currentWinStreak(results),
    longestWinStreak: longestWinStreak(results),
    ...(await titleCounts(tx, user, rows)),
    bestSeason: best ? { number: best.number, wins: best.wins, losses: best.losses, winPct: best.winPct } : null,
  };
}
