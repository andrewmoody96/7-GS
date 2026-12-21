// 2.0 playoffs on the server (GAME_DESIGN §8a, rules playoffs / bracket / postseason).
//
// - Where 2.0 begins for a player (rules PlayoffsFrom) comes from where they stood on the
//   release day, and is stored the first time their row is locked (lockedUserTx), before
//   anything can change their season dates.
// - Weeks 10–12 of a 2.0 season are playoff rounds or Exhibition. Their opponent follows
//   the bracket, which can still move until last week's result is settled (late
//   check-offs, Rally Cap, Suspend game and the Scorer's review run to Monday noon), so an
//   open series in those weeks is settled again whenever it's loaded (ensureSeries). An
//   Exhibition keeps the opponent it was given; a playoff series follows the bracket; a
//   week whose opponent can't be known yet is 'undecided'.

import type { BracketDto, BracketSeriesDto, BracketTeamDto } from '@7gs/contracts';
import {
  addDays,
  localDateOf,
  needsReview,
  rallyDeadline,
  SERIES_LENGTH,
  CONFERENCE_ABBREVIATIONS,
  CONFERENCE_NAMES,
  leagueSeedFor,
  PLAYOFFS_RELEASE_DAY,
  playoffSeeds,
  playoffsFromFor,
  postseasonOpponent,
  REGULAR_GAMES,
  REGULAR_SERIES,
  roundOf,
  seasonFormat,
  seasonPlayoffs,
  SERIES_PER_SEASON,
  YOU,
  type BracketSeries,
  type PlayoffsFrom,
  type SeasonAnchor,
  type SeasonPlayoffs,
} from '@7gs/rules';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { games, series, users, type SeasonRow, type SeriesKind, type SeriesRow, type UserRow } from '../db/schema';
import { notFound } from '../errors';
import { ensureLeague, type LeagueTeamRow } from './league';
import { gameTimeZone, loadEntries } from './lineups';
import { seriesGames } from './standings';
import { daysSettled, standingsGames } from './leagueStandings';

type PlayoffsUser = SeasonAnchor & Pick<UserRow, 'playoffsFromSeason' | 'playoffsFromSeries'>;

/** Where 2.0 begins for this player: as stored, or as it will be stored. */
export function playoffsFromOf(user: PlayoffsUser): NonNullable<PlayoffsFrom> {
  if (user.playoffsFromSeason !== null && user.playoffsFromSeries !== null) {
    return { season: user.playoffsFromSeason, fromSeries: user.playoffsFromSeries };
  }
  return playoffsFromFor(user, PLAYOFFS_RELEASE_DAY);
}

/** Store where 2.0 begins, once (called with the user's row locked). */
export async function keepPlayoffsFrom(tx: Db, user: UserRow): Promise<UserRow> {
  if (user.playoffsFromSeason !== null && user.playoffsFromSeries !== null) return user;
  const from = playoffsFromOf(user);
  await tx
    .update(users)
    .set({ playoffsFromSeason: from.season, playoffsFromSeries: from.fromSeries })
    .where(eq(users.id, user.id));
  return { ...user, playoffsFromSeason: from.season, playoffsFromSeries: from.fromSeries };
}

export function isPlayoffSeason(user: PlayoffsUser, seasonNumber: number): boolean {
  return seasonFormat(playoffsFromOf(user), seasonNumber) === 'playoffs';
}

/** A 2.0 season's playoff picture so far (null for a 1.x season). */
export async function seasonPlayoffsOf(
  tx: Db,
  user: UserRow,
  season: SeasonRow,
  options: { race?: boolean } = {},
): Promise<SeasonPlayoffs | null> {
  const from = playoffsFromOf(user);
  if (seasonFormat(from, season.number) !== 'playoffs') return null;
  const days = daysSettled(user, season);
  return seasonPlayoffs({
    leagueSeed: leagueSeedFor(user.id),
    seasonNumber: season.number,
    from,
    games: await standingsGames(tx, season.id),
    daysSettled: days.season,
    headStartSettled: days.headStart,
    race: options.race,
  });
}

/** A playoff week's opponent, as far as it can be known now. */
export interface PostseasonAssignment {
  kind: Exclude<SeriesKind, 'regular'>;
  team: LeagueTeamRow | null;
  yourSeed: number | null;
  opponentSeed: number | null;
}

/** Shown for a playoff week whose opponent isn't decided yet. */
export const UNDECIDED_OPPONENT = { name: 'To Be Determined', colors: ['#5F6F66', '#F4EFE3'] as [string, string], seed: 0 };

export async function postseasonAssignment(
  tx: Db,
  user: UserRow,
  season: SeasonRow,
  seriesNumber: number,
  now: Date,
): Promise<PostseasonAssignment> {
  const undecided: PostseasonAssignment = { kind: 'undecided', team: null, yourSeed: null, opponentSeed: null };
  const round = roundOf(seriesNumber);
  if (!round || !(await lastWeekSettled(tx, user, season, seriesNumber, now))) return undecided;
  const p = await seasonPlayoffsOf(tx, user, season, { race: false });
  if (!round || !p?.bracket) return undecided;
  const opponent = postseasonOpponent(p.bracket, round, {
    leagueSeed: leagueSeedFor(user.id),
    seasonNumber: season.number,
    from: playoffsFromOf(user),
  });
  if (!opponent) return undecided;
  const team = (await ensureLeague(tx, user)).find((t) => t.slot === opponent.slot);
  if (!team) throw new Error(`League team ${opponent.slot} missing for ${user.id}`);
  return { kind: opponent.kind, team, yourSeed: opponent.yourSeed, opponentSeed: opponent.opponentSeed };
}

/**
 * Whether last week's result is in for good, so next week's opponent can be shown (until
 * then it reads "To Be Determined"). Results only ever move the player's way: a late
 * check-off or the Scorer's review can turn an L into a W, a W never becomes an L. So a
 * playoff series won, or a week of Exhibition (already out), is settled at once. Otherwise
 * every game must be final and past what could still change it: noon the next day (late
 * check-offs, Rally Cap, Suspend game) and the Scorer's review while it's still on offer.
 * Week 10 waits for all of week 9: a late W can change the seeds.
 */
async function lastWeekSettled(tx: Db, user: UserRow, season: SeasonRow, seriesNumber: number, now: Date): Promise<boolean> {
  const [prev] = await tx
    .select()
    .from(series)
    .where(and(eq(series.seasonId, season.id), eq(series.number, seriesNumber - 1)));
  if (!prev) return false;
  if (prev.number > REGULAR_SERIES && (prev.kind === 'exhibition' || (prev.kind === 'playoff' && prev.result === 'won'))) {
    return true;
  }
  const rows = await seriesGames(tx, prev.id);
  if (rows.length < SERIES_LENGTH || rows.some((g) => g.status !== 'final')) return false;
  const open = rows.filter((g) => g.result !== 'W');
  if (open.some((g) => now.getTime() < rallyDeadline(g.playedDate, gameTimeZone(g, user)).getTime())) return false;
  // The Scorer's review, while it's offered (rules needsReview).
  const today = localDateOf(now, user.timezone);
  const unanswered = open.filter((g) => g.reviewedAt === null && g.playedDate === addDays(today, -1));
  if (unanswered.length === 0) return true;
  const entries = await loadEntries(
    tx,
    unanswered.map((g) => g.id),
  );
  return !unanswered.some((g) =>
    needsReview(
      { ...g, entries: entries.filter((e) => e.gameId === g.id).map((e) => ({ ...e, completed: e.completedClientAt !== null })) },
      today,
    ),
  );
}

/** The columns a series row takes for an assignment. */
export function assignmentColumns(a: PostseasonAssignment) {
  return {
    kind: a.kind,
    opponentName: a.team?.name ?? UNDECIDED_OPPONENT.name,
    opponentColors: [...(a.team?.colors ?? UNDECIDED_OPPONENT.colors)],
    opponentSeed: a.team?.seed ?? UNDECIDED_OPPONENT.seed,
    opponentSlot: a.team?.slot ?? null,
    yourSeed: a.yourSeed,
    opponentPlayoffSeed: a.opponentSeed,
  };
}

/**
 * Bring an open playoff week (series 10–12 of a 2.0 season) in line with the bracket.
 * An Exhibition already drawn stays as it is; anything else follows the bracket.
 */
export async function settlePostseasonSeries(
  tx: Db,
  user: UserRow,
  season: SeasonRow,
  row: SeriesRow,
  now: Date,
): Promise<SeriesRow> {
  if (row.number <= REGULAR_SERIES || row.closedAt || !isPlayoffSeason(user, season.number)) return row;
  const a = await postseasonAssignment(tx, user, season, row.number, now);
  if (a.kind === 'exhibition' && row.kind === 'exhibition') return row;
  const same =
    a.kind === row.kind &&
    (a.team?.slot ?? null) === row.opponentSlot &&
    a.yourSeed === row.yourSeed &&
    a.opponentSeed === row.opponentPlayoffSeed;
  if (same) return row;
  const [updated] = await tx.update(series).set(assignmentColumns(a)).where(eq(series.id, row.id)).returning();
  return updated ?? row;
}

/**
 * A regular-season series created before 2.0 for a week that 2.0 now draws again (a
 * converted season's next week, opened on the Friday before the release): take the 2.0
 * opponent, as long as none of its games has been played.
 */
export async function redrawConvertedSeries(
  tx: Db,
  user: UserRow,
  season: SeasonRow,
  row: SeriesRow,
  team: LeagueTeamRow,
): Promise<SeriesRow> {
  if (row.opponentSlot !== null || row.kind !== 'regular' || row.number < 1) return row;
  if (!isPlayoffSeason(user, season.number)) return row;
  const from = playoffsFromOf(user);
  // A converted season's series before 2.0 began stay exactly as they were.
  if (from.season === season.number && row.number < from.fromSeries) return row;
  const [played] = await tx
    .select({ id: games.id })
    .from(games)
    .where(and(eq(games.seriesId, row.id), eq(games.status, 'final')))
    .limit(1);
  if (played) return row;
  const [updated] = await tx
    .update(series)
    .set({ opponentName: team.name, opponentColors: [...team.colors], opponentSeed: team.seed, opponentSlot: team.slot })
    .where(eq(series.id, row.id))
    .returning();
  return updated ?? row;
}

/** GET /v1/seasons/:id/bracket: a 2.0 season's bracket, or its seeds as they stand. */
export async function bracketView(tx: Db, user: UserRow, season: SeasonRow): Promise<BracketDto> {
  const p = await seasonPlayoffsOf(tx, user, season, { race: false });
  if (!p) throw notFound('Bracket');
  const league = await ensureLeague(tx, user);
  const records = new Map(p.standings.league.map((r) => [r.team, r]));
  const team = (slot: number, seed: number): BracketTeamDto => {
    const record = records.get(slot);
    const row = league.find((t) => t.slot === slot);
    return {
      you: slot === YOU,
      name: slot === YOU ? user.displayName : (row?.name ?? 'Opponent'),
      colors: slot === YOU || !row ? null : row.colors,
      seed,
      wins: record?.wins ?? 0,
      losses: record?.losses ?? 0,
    };
  };
  const seriesDto = (x: BracketSeries): BracketSeriesDto => ({
    round: x.round,
    conference: x.conference,
    high: team(x.high.team, x.high.seed),
    low: team(x.low.team, x.low.seed),
    highWins: x.highWins,
    lowWins: x.lowWins,
    played: x.played,
    winner: x.winner === null ? null : x.winner === x.high.team ? 'high' : 'low',
    yours: x.yours,
  });
  const seeds = p.bracket?.seeds ?? playoffSeeds(p.standings);
  const myConference = p.standings.alignment.conferenceOf(YOU);
  const b = p.bracket;
  const mine = b?.player;
  const youRow = records.get(YOU);
  return {
    seasonId: season.id,
    seasonNumber: season.number,
    startsOn: addDays(season.playEndDate, -(SERIES_PER_SEASON * 7 - 1) + REGULAR_GAMES),
    status: !b ? 'regularSeason' : b.leagueFinal?.winner != null ? 'complete' : 'playoffs',
    conferences: ([0, 1] as const).map((c) => ({
      name: CONFERENCE_NAMES[c],
      abbreviation: CONFERENCE_ABBREVIATIONS[c],
      yours: c === myConference,
      seeds: seeds[c].map((s) => team(s.team, s.seed)),
    })),
    semifinals: b ? b.semifinals.map(seriesDto) : [],
    conferenceFinals: b ? b.conferenceFinals.map((x) => (x ? seriesDto(x) : null)) : [null, null],
    leagueFinal: b?.leagueFinal ? seriesDto(b.leagueFinal) : null,
    player: {
      qualified: mine?.qualified ?? false,
      seed: mine?.seed ?? null,
      outIn: mine?.outIn ?? null,
      conferenceChampion: mine?.conferenceChampion ?? false,
      leagueChampion: mine?.leagueChampion ?? false,
      alive: mine ? mine.qualified && mine.outIn === null : youRow?.mark !== 'e',
    },
  };
}
