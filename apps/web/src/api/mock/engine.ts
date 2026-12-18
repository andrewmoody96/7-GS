// The mock backend's world model. It behaves like the API by running the same
// @7gs/rules functions the server uses: building lineups at the start of each game
// day, locking at first pitch, finalizing after the midnight settle window, closing
// series, and granting monthly allowances (DATA_MODEL §5).

import type {
  AllowancesDto,
  CareerDto,
  CalendarDto,
  ErrorCode,
  GameDto,
  GameSummaryDto,
  LineupEntryDto,
  LineupPatchDto,
  MeDto,
  RainoutQuoteDto,
  RallyQuoteDto,
  RallyRollDto,
  SeasonDto,
  SeriesDto,
  SeriesSummaryDto,
  StarterDto,
  StarterPutDto,
  SuspensionQuoteDto,
  TaskDto,
  TodayDto,
  ReviewDto,
  ReviewRequestDto,
  WeekDto,
  WeekSummaryDto,
  AchievementsDto,
  BracketDto,
  BracketSeriesDto,
  BracketTeamDto,
  StandingsDto,
  StandingsRowDto,
} from '@7gs/contracts';
import {
  addDays,
  needsReview,
  reviewCheckoffAt,
  buildLineup,
  calendarPosition,
  compareDates,
  currentWinStreak,
  diffDays,
  evaluateGame,
  bestSeason,
  displayMargin,
  finalizeAfter,
  gamesInSeason,
  HEAD_START_SERIES,
  headStartFrom,
  nextSeasonStartFor,
  seasonScheduled,
  isGameDay,
  isNoDecisionDetail,
  IL_MIN_DAYS,
  ilMinUntil,
  ilReturnDate,
  ilStartDate,
  restorePosition,
  isIronMan,
  LIMITS,
  lineupEditPolicy,
  nextGameDate,
  lineupThreshold,
  pinchHitThreshold,
  substitutionThreshold,
  streakBonusEarned,
  plannableWeeks,
  suspensionOptions,
  weekLockedAt,
  weekPosition,
  isRallyHit,
  localDateOf,
  longestWinStreak,
  monthKey,
  RALLY,
  rainoutOptions,
  rallyDeadline,
  rallyEligibility,
  rallyOdds,
  scheduledLockAt,
  seasonRecord,
  seasonWindow,
  SERIES_LENGTH,
  seriesStatus,
  starterWarnings,
  startOfLocalDay,
  taskStreaks,
  validateCheckoff,
  weekday,
  type EntryState,
  type GameRules,
  type LocalDate,
  type RainoutGame,
  type LineupEditPolicy,
  type SeriesGameState,
  type SuspensionGame,
  type TaskKind,
  type Weekday,
  achievementStatsFromHistory,
  DIVISION_NAMES,
  diffDays as diffLocalDays,
  generateLeague,
  CONFERENCE_ABBREVIATIONS,
  CONFERENCE_NAMES,
  leagueSeedFor,
  scheduledOpponent,
  scoreline,
  seasonStandings,
  YOU,
  type LeagueTeam,
  type SeasonStandings,
  type StandingsGame,
  type StandingsRow,
  SERIES_PER_SEASON,
  playoffSeeds,
  postseasonOpponent,
  REGULAR_GAMES,
  REGULAR_SERIES,
  roundOf,
  seasonFormat,
  seasonPlayoffs,
  type BracketSeries,
  type PlayoffsFrom,
  type SeasonPlayoffs,
} from '@7gs/rules';
import { ApiError } from '../client';
import type { EntryRow, GameRow, IlHoldRow, RallyRollRow, SeasonRow, SeriesRow, StarterRow, TaskRow, UserWorld } from './db';

export interface Env {
  ids: () => string;
  /** 1–100. */
  roll: () => number;
}

const iso = (d: Date) => d.toISOString();

export function fail(status: number, code: ErrorCode, message: string, reason?: string): never {
  throw new ApiError(status, code, message, reason ? { reason } : {});
}

// ── Lookups ──────────────────────────────────────────────────────────────────

export function todayOf(world: UserWorld, now: Date): LocalDate {
  return localDateOf(now, world.user.timezone);
}

export function chronological(a: GameRow, b: GameRow): number {
  return compareDates(a.playedDate, b.playedDate) || a.slot - b.slot || a.gameNumber - b.gameNumber;
}

export function findGame(world: UserWorld, gameId: string): GameRow {
  return world.games.find((g) => g.id === gameId) ?? fail(404, 'NOT_FOUND', 'Game not found.');
}

export function findTask(world: UserWorld, taskId: string): TaskRow {
  return world.tasks.find((t) => t.id === taskId) ?? fail(404, 'NOT_FOUND', 'Task not found.');
}

function findEntry(game: GameRow, entryId: string): EntryRow {
  return game.entries.find((e) => e.id === entryId) ?? fail(404, 'NOT_FOUND', 'Lineup entry not found.');
}

export function gamesOfSeries(world: UserWorld, seriesId: string): GameRow[] {
  return world.games.filter((g) => g.seriesId === seriesId).sort((a, b) => a.gameNumber - b.gameNumber);
}

function seriesById(world: UserWorld, seriesId: string): SeriesRow {
  return world.series.find((s) => s.id === seriesId) ?? fail(404, 'NOT_FOUND', 'Series not found.');
}

export function starterFor(world: UserWorld, day: Weekday): StarterRow {
  const starter = world.starters.find((s) => s.weekday === day);
  if (!starter) throw new Error(`Missing starter for weekday ${day}`);
  return starter;
}

function rulesOf(world: UserWorld, game: GameRow): GameRules & { starterName: string; lockTime: string | null } {
  if (game.snapshot) return game.snapshot;
  const starter = starterFor(world, game.templateWeekday);
  return {
    starterName: starter.name,
    threshold: starterThreshold(world, starter),
    minTasks: null,
    lockTime: starter.lockTime ?? world.user.defaultLockTime,
  };
}

/** A starter's runs to win from its lineup (rules.lineupThreshold); tasks on the IL count. */
export function starterThreshold(world: UserWorld, starter: StarterRow): number {
  return lineupThreshold(
    starter.lineup.flatMap((s) => {
      const task = world.tasks.find((t) => t.id === s.taskId);
      return task && (task.status === 'active' || task.status === 'injured') ? [{ points: task.points, required: s.required }] : [];
    }),
  );
}

/** Runs to win for a day still being planned: from its lineup, IL-held spots included. */
function plannedThreshold(game: GameRow): number {
  return Math.min(
    LIMITS.thresholdMax,
    lineupThreshold([...game.entries.filter((e) => e.role === 'lineup'), ...game.ilHolds.filter((h) => h.role === 'lineup')]),
  );
}

function isWeekLocked(world: UserWorld, game: GameRow, at: Date): boolean {
  return game.lockedAt !== null || weekLock(world, game.seriesId, at) !== null;
}

function toEntryState(e: EntryRow): EntryState {
  return { points: e.points, required: e.required, role: e.role, completed: e.completedClientAt !== null, partial: e.partial };
}

export function evaluate(world: UserWorld, game: GameRow) {
  return evaluateGame(game.entries.map(toEntryState), rulesOf(world, game));
}

function toSeriesGameState(world: UserWorld, g: GameRow): SeriesGameState {
  const final = g.status === 'final';
  const result = final ? g.result : null;
  let runDiff = 0;
  if (result) {
    const line = scoreline({ result, resultDetail: g.resultDetail, runs: g.runs, threshold: rulesOf(world, g).threshold });
    runDiff = line.us - line.them;
  }
  return {
    gameNumber: g.gameNumber,
    playedDate: g.playedDate,
    slot: g.slot,
    // A suspended game was moved too, so it also costs Iron Man (rules only see `postponed`).
    postponed: g.postponed,
      suspended: g.suspended,
    result,
    noDecision: final && isNoDecisionDetail(g.resultDetail),
    off: final && g.resultDetail === 'off',
    runDiff,
  };
}

function seasonNumberOfGame(world: UserWorld, game: GameRow): number {
  return seriesById(world, game.seriesId).seasonNumber;
}

// ── The daily job ────────────────────────────────────────────────────────────

function ensureSeason(world: UserWorld, env: Env, number: number): SeasonRow {
  let season = world.seasons.find((s) => s.number === number);
  if (!season) {
    const w = seasonWindow(world.user, number);
    season = {
      id: env.ids(),
      number,
      startDate: w.start,
      playEndDate: w.playEnd,
      offseasonEndDate: w.offseasonEnd,
      winGoal: null,
    };
    world.seasons.push(season);
  }
  return season;
}

const conferences = new Map<string, LeagueTeam[]>();

/** The demo player's league (rules generateLeague): drawn from their id, so it never changes. */
function leagueTeamsOf(userId: string): LeagueTeam[] {
  let league = conferences.get(userId);
  if (!league) {
    league = generateLeague(leagueSeedFor(userId));
    conferences.set(userId, league);
  }
  return league;
}

function ensureSeries(
  world: UserWorld,
  env: Env,
  seasonNumber: number,
  number: number,
  startDate: LocalDate,
  now: Date,
): SeriesRow {
  let series = world.series.find((s) => s.seasonNumber === seasonNumber && s.number === number);
  if (series) {
    // 2.0: a playoff week follows the bracket until it's settled (services/calendar).
    settleSeries(world, series, now);
    return series;
  }
  series = {
    id: env.ids(),
    seasonNumber,
    number,
    startDate,
    opponent: { ...UNDECIDED_OPPONENT },
    kind: 'regular',
    opponentSlot: null,
    yourSeed: null,
    opponentPlayoffSeed: null,
    closedAt: null,
    ironMan: null,
  };
  if (number > REGULAR_SERIES && isPlayoffSeason(world, seasonNumber)) {
    // From the bracket, once last week's result is in (or To Be Determined until then).
    applyAssignment(world, series, postseasonAssignment(world, seasonNumber, number, now));
  } else {
    // From the player's league, on the season's schedule, as the API does (services/league).
    const slot = scheduledOpponent(leagueSeedFor(world.user.id), seasonNumber, number, playoffsFromOf(world)).slot;
    const opp = leagueTeamsOf(world.user.id)[slot]!;
    series.opponent = { seed: opp.seed, name: opp.name, colors: [opp.colors[0], opp.colors[1]] };
    series.opponentSlot = slot;
  }
  series.offDay = number >= 1 ? (world.user.offDay ?? null) : null;
  world.series.push(series);
  for (let i = 0; i < SERIES_LENGTH; i++) {
    const date = addDays(startDate, i);
    // A Head Start week has no games before the day the user started.
    if (!isGameDay(world.user, date)) continue;
    world.games.push({
      id: env.ids(),
      seriesId: series.id,
      gameNumber: i + 1,
      scheduledDate: date,
      playedDate: date,
      slot: 1,
      postponed: false,
      suspended: false,
      templateWeekday: weekday(date),
      snapshot: null,
      lineupBuiltAt: null,
      lockedAt: null,
      status: 'scheduled',
      runs: 0,
      tasksDone: 0,
      missedRequired: 0,
      result: null,
      resultDetail: null,
      rallyDeadline: null,
      finalizedAt: null,
      entries: [],
      ilHolds: [],
      finalEffects: null,
    });
  }
  applyOffDay(world, series, now);
  return series;
}

// ── 2.0: the weekly off day (services/offDays) ──────────────────────────────

/** Make the week's games match its off day: that game is a no-decision ('off') from the start. */
function applyOffDay(world: UserWorld, series: SeriesRow, now: Date): void {
  for (const game of gamesOfSeries(world, series.id)) {
    const should = (series.offDay ?? null) !== null && game.gameNumber === series.offDay && !game.postponed && !game.suspended && game.slot === 1;
    const off = game.resultDetail === 'off';
    if (should && !off && game.status === 'scheduled' && game.lockedAt === null) {
      game.entries = [];
      game.ilHolds = [];
      game.snapshot = { starterName: 'Off day', threshold: 1, minTasks: null, lockTime: null };
      game.lineupBuiltAt = game.lineupBuiltAt ?? iso(now);
      game.status = 'final';
      game.result = null;
      game.resultDetail = 'off';
      game.runs = 0;
      game.tasksDone = 0;
      game.missedRequired = 0;
      game.rallyDeadline = null;
      game.finalizedAt = iso(now);
    } else if (!should && off) {
      game.snapshot = null;
      game.lineupBuiltAt = null;
      game.status = 'scheduled';
      game.resultDetail = null;
      game.finalizedAt = null;
    }
  }
}

/** Play the off day after all (services/offDays.playOffDay): an open game, empty lineup. */
function playOffDay(world: UserWorld, game: GameRow, now: Date): void {
  if (game.resultDetail !== 'off') return;
  assertBeforeMidnight(world, game, now);
  game.status = 'scheduled';
  game.result = null;
  game.resultDetail = null;
  game.finalizedAt = null;
  // Named for that weekday's default lineup, marked as the off day.
  const starter = world.starters.find((st) => st.weekday === weekday(game.scheduledDate));
  if (game.snapshot) {
    game.snapshot.threshold = 1;
    game.snapshot.starterName = `${starter?.name ?? 'Game'} (Off Day)`;
  }
}

/** A played off day emptied while the week is still being planned is the off day again. */
function restOffDayIfEmpty(world: UserWorld, game: GameRow, now: Date): void {
  const series = world.series.find((s) => s.id === game.seriesId);
  if (!series || series.offDay !== game.gameNumber || game.slot !== 1 || game.postponed || game.suspended) return;
  if (game.status !== 'scheduled' || game.lockedAt !== null) return;
  if (game.entries.some((e) => e.role === 'lineup')) return;
  applyOffDay(world, series, now);
}

/** Save the standing off day and apply it to every week that hasn't begun. */
export function setOffDay(world: UserWorld, offDay: number | null, now: Date): void {
  world.user.offDay = offDay;
  const today = todayOf(world, now);
  for (const series of world.series) {
    if (series.number < 1 || series.startDate <= today) continue;
    series.offDay = offDay;
    applyOffDay(world, series, now);
  }
}

function grantMonthly(world: UserWorld, env: Env, month: string): void {
  if (!world.rallyTokens.some((t) => t.source === 'monthly' && t.month === month)) {
    world.rallyTokens.push({ id: env.ids(), source: 'monthly', month, usedGameId: null, usedAt: null });
  }
  if (!world.rainouts.some((r) => r.source === 'monthly' && r.month === month)) {
    for (let i = 0; i < 2; i++) {
      world.rainouts.push({ id: env.ids(), source: 'monthly', month, expiresOn: null, usedGameId: null, usedAt: null });
    }
  }
}

export function buildGameLineup(world: UserWorld, env: Env, game: GameRow, at: Date): void {
  const starter = starterFor(world, game.templateWeekday);
  const snapshot = buildLineup(
    [
      ...starter.lineup.map((s) => ({ ...s, role: 'lineup' as const })),
      ...starter.bench.map((s) => ({ ...s, required: false, role: 'bench' as const })),
    ],
    world.tasks,
  );
  // Starter slots whose task is on the IL become holds (GAME_DESIGN §7).
  game.ilHolds = [];
  for (const [role, slots] of [
    ['lineup', starter.lineup],
    ['bench', starter.bench.map((s) => ({ ...s, required: false }))],
  ] as const) {
    const playable = [...slots]
      .sort((a, b) => a.position - b.position)
      .map((s) => ({ slot: s, task: world.tasks.find((t) => t.id === s.taskId) }))
      .filter((x) => x.task && (x.task.status === 'active' || x.task.status === 'injured'));
    playable.forEach(({ slot, task }, i) => {
      if (task?.status !== 'injured') return;
      game.ilHolds.push({ taskId: task.id, taskName: task.name, points: task.points, required: slot.required, role, position: i + 1 });
    });
  }
  game.entries = snapshot.map((e) => ({
    id: env.ids(),
    ...e,
    subbedInAt: null,
    pinchHitAt: null,
    carriedOver: false,
    completedClientAt: null,
    completedReceivedAt: null,
    partial: false,
  }));
  game.snapshot = {
    starterName: starter.name,
    threshold: starterThreshold(world, starter),
    minTasks: null,
    lockTime: starter.lockTime ?? world.user.defaultLockTime,
  };
  game.lineupBuiltAt = iso(at);
  placeCarryovers(world, env, at);
}

function runDay(world: UserWorld, env: Env, date: LocalDate, now: Date): void {
  const pos = calendarPosition(world.user, date);
  if (pos.phase === 'preseason') {
    ensureSeason(world, env, 1);
    return;
  }
  ensureSeason(world, env, pos.seasonNumber);
  if (pos.phase === 'offseason') {
    ensureSeason(world, env, pos.seasonNumber + 1);
    return;
  }
  ensureSeries(world, env, pos.seasonNumber, pos.seriesNumber, pos.seriesStart, now);
  grantMonthly(world, env, monthKey(date));
  const tz = world.user.timezone;
  for (const game of world.games) {
    if (game.playedDate === date && !game.lineupBuiltAt && game.status !== 'final') {
      buildGameLineup(world, env, game, startOfLocalDay(date, tz));
    }
  }
}

/** Copies roster names and points onto entries, as the API does at first pitch. */
/** Copies current task names onto a game's entries (names are labels; runs are set by edits). */
function snapshotNames(world: UserWorld, game: GameRow): void {
  for (const entry of game.entries) {
    const task = world.tasks.find((t) => t.id === entry.taskId);
    if (task) entry.taskName = task.name;
  }
}

/**
 * Built, unfinished games whose day isn't over, split by whether their week has started.
 * Locked ones keep every task exactly as planned (GAME_DESIGN §4a).
 */
function gamesByLock(world: UserWorld, now: Date): { planning: GameRow[]; locked: GameRow[] } {
  const today = todayOf(world, now);
  const planning: GameRow[] = [];
  const locked: GameRow[] = [];
  for (const g of world.games) {
    if (!g.lineupBuiltAt || g.status === 'final' || compareDates(g.playedDate, today) < 0) continue;
    (g.lockedAt || weekLock(world, g.seriesId, now) ? locked : planning).push(g);
  }
  return { planning, locked };
}

function lockedAppearance(world: UserWorld, taskId: string, now: Date): { through: LocalDate; points: number } | null {
  let found: { through: LocalDate; points: number } | null = null;
  for (const g of gamesByLock(world, now).locked) {
    const e = g.entries.find((x) => x.taskId === taskId && x.role !== 'subbed_out');
    if (e && (!found || compareDates(g.playedDate, found.through) > 0)) found = { through: g.playedDate, points: e.points };
  }
  return found;
}

function lockAt(world: UserWorld, game: GameRow, at: Date): void {
  if (game.lockedAt) return;
  snapshotNames(world, game);
  game.lockedAt = iso(at);
  if (game.status === 'scheduled') game.status = 'live';
}

function autoLock(world: UserWorld, now: Date): void {
  for (const game of world.games) {
    if (game.status === 'final' || game.lockedAt || !game.lineupBuiltAt) continue;
    const scheduled = scheduledLockAt(game.playedDate, rulesOf(world, game).lockTime, world.user.timezone);
    if (scheduled && scheduled.getTime() <= now.getTime()) lockAt(world, game, scheduled);
  }
}

function finalizeGame(world: UserWorld, env: Env, game: GameRow, at: Date): void {
  const ev = evaluate(world, game);
  game.status = 'final';
  game.runs = ev.runs;
  game.tasksDone = ev.tasksDone;
  game.missedRequired = ev.missedRequired;
  game.result = ev.result;
  game.resultDetail = ev.detail;
  game.rallyDeadline = iso(rallyDeadline(game.playedDate, world.user.timezone));
  game.finalizedAt = iso(at);
  applyFinalEffects(world, env, game, at);
  if (game.result === 'W') grantStreakBonus(world, env, game);
}

/**
 * The 3rd Rally Cap of the month (rules.streakBonusEarned): a 7-game win streak with 3
 * perfect games (every lineup task done) in it, for the month of the game completing it.
 */
function grantStreakBonus(world: UserWorld, env: Env, game: GameRow): void {
  const month = monthKey(game.playedDate);
  if (world.rallyTokens.some((t) => t.source === 'streak_bonus' && t.month === month)) return;
  if (world.rallyTokens.filter((t) => t.month === month && !t.usedGameId).length >= RALLY.maxHeld) return;
  const decided = seasonGames(world, seasonNumberOfGame(world, game))
    .filter((g) => g.status === 'final' && (g.result === 'W' || g.result === 'L'))
    .sort(chronological)
    .map((g) => {
      const lineup = g.entries.filter((e) => e.role === 'lineup');
      return { result: g.result as 'W' | 'L', perfect: lineup.length > 0 && lineup.every((e) => e.completedClientAt !== null) };
    });
  if (streakBonusEarned(decided)) {
    world.rallyTokens.push({ id: env.ids(), source: 'streak_bonus', month, usedGameId: null, usedAt: null });
  }
}

// ── One-offs and pinch hitters ───────────────────────────────────────────────

/**
 * GAME_DESIGN §4a: a one-off completed in a game retires when that game goes final; a
 * missed one-off must-hit carries over to the next game day as a pinch hitter.
 */
function applyFinalEffects(world: UserWorld, env: Env, game: GameRow, at: Date): void {
  const effects = { retired: [] as string[], carried: [] as string[] };
  for (const entry of game.entries) {
    if (entry.role !== 'lineup') continue;
    const task = world.tasks.find((t) => t.id === entry.taskId);
    if (!task || task.kind !== 'one_off') continue;
    if (entry.completedClientAt) {
      if (task.status === 'retired') continue;
      task.status = 'retired';
      task.carryover = false;
      task.carryoverDate = null;
      task.ilStartedOn = null;
      task.ilMinUntil = null;
      effects.retired.push(task.id);
    } else if (entry.required && task.status === 'active') {
      task.carryover = true;
      task.carryoverDate = nextGameDate(world.user, game.playedDate);
      effects.carried.push(task.id);
    }
  }
  game.finalEffects = effects;
  placeCarryovers(world, env, at);
}

/** Reverses applyFinalEffects when a final game is suspended the next morning. */
function undoFinalEffects(world: UserWorld, game: GameRow): void {
  const effects = game.finalEffects;
  game.finalEffects = null;
  if (!effects) return;
  for (const taskId of effects.retired) {
    const task = world.tasks.find((t) => t.id === taskId);
    if (task?.status === 'retired') task.status = 'active';
  }
  for (const taskId of effects.carried) {
    const task = world.tasks.find((t) => t.id === taskId);
    if (!task) continue;
    for (const other of world.games) {
      if (other.id === game.id || other.status === 'final') continue;
      const entry = other.entries.find((e) => e.taskId === taskId && e.carriedOver && !e.completedClientAt);
      if (!entry) continue;
      other.entries = other.entries.filter((e) => e !== entry);
      if (entry.pinchHitAt && other.snapshot) other.snapshot.threshold = Math.max(1, other.snapshot.threshold - entry.points);
      renumber(other);
    }
    const ownEntry = game.entries.find((e) => e.taskId === taskId);
    task.carryover = ownEntry?.carriedOver ?? false;
    task.carryoverDate = null;
  }
}

/**
 * Closes gaps so positions read 1, 2, 3. A subbed-out entry shares its replacement's
 * position (that's how the box score pairs them), so it moves with it.
 */
function renumber(game: GameRow): void {
  for (const role of ['lineup', 'bench'] as const) {
    const moved = new Map<number, number>();
    game.entries
      .filter((e) => e.role === role)
      .sort((a, b) => a.position - b.position)
      .forEach((e, i) => {
        if (e.position !== i + 1) moved.set(e.position, i + 1);
        e.position = i + 1;
      });
    if (role !== 'lineup') continue;
    for (const out of game.entries.filter((e) => e.role === 'subbed_out')) {
      out.position = moved.get(out.position) ?? out.position;
    }
  }
}

/** Puts an activated task back in a held spot (rules.restorePosition); runs to win untouched. */
function restoreHold(env: Env, game: GameRow, task: TaskRow, hold: IlHoldRow): void {
  if (game.entries.some((e) => e.taskId === task.id)) return;
  const { position, shiftFrom } = restorePosition(game.entries, hold.role, hold.position);
  for (const e of game.entries) {
    const sameSpots = hold.role === 'lineup' ? e.role === 'lineup' || e.role === 'subbed_out' : e.role === 'bench';
    if (sameSpots && e.position >= shiftFrom) e.position += 1;
  }
  game.entries.push({
    id: env.ids(),
    taskId: task.id,
    taskName: task.name,
    points: hold.points,
    required: hold.role === 'lineup' && hold.required,
    position,
    role: hold.role,
    subbedInAt: null,
    pinchHitAt: null,
    carriedOver: false,
    completedClientAt: null,
    completedReceivedAt: null,
    partial: false,
  });
}

/**
 * Makes `task` a must-hit in `game` and raises runs to win by exactly its runs
 * (rules.pinchHitThreshold). A bench task is promoted; a new task bats last.
 */
function addPinchHit(
  world: UserWorld,
  env: Env,
  game: GameRow,
  task: TaskRow,
  at: Date,
  carriedOver: boolean,
  required = true,
): void {
  const snapshot = game.snapshot ?? fail(409, 'NOT_ELIGIBLE', 'Open the week’s lineup card first.', 'NOT_BUILT');
  const existing = game.entries.find((e) => e.taskId === task.id && e.role !== 'subbed_out');
  if (existing?.role === 'lineup' && existing.required) {
    if (carriedOver) existing.carriedOver = true;
    return;
  }
  const weekLocked = isWeekLocked(world, game, at);
  if (existing?.role === 'lineup') {
    // Already batting: once the week is locked it just becomes required (no raise).
    existing.required = true;
    existing.carriedOver = existing.carriedOver || carriedOver;
    if (!weekLocked) snapshot.threshold = plannedThreshold(game);
    return;
  }
  const lastPosition = Math.max(0, ...game.entries.filter((e) => e.role === 'lineup').map((e) => e.position));
  const lineupRuns = [...game.entries.filter((e) => e.role === 'lineup'), ...game.ilHolds.filter((h) => h.role === 'lineup')].reduce(
    (sum, e) => sum + e.points,
    0,
  );
  // Locked week: only a new must-hit raises runs to win. Before that, it follows the lineup.
  if (weekLocked && required) {
    snapshot.threshold = Math.min(LIMITS.thresholdMax, pinchHitThreshold(snapshot.threshold, task.points, lineupRuns));
  }
  if (existing) {
    // Promote from the bench.
    existing.position = lastPosition + 1;
    existing.role = 'lineup';
    existing.required = required;
    existing.points = task.points;
    existing.pinchHitAt = iso(at);
    existing.carriedOver = existing.carriedOver || carriedOver;
  } else {
    game.entries.push({
      id: env.ids(),
      taskId: task.id,
      taskName: task.name,
      points: task.points,
      required,
      position: lastPosition + 1,
      role: 'lineup',
      subbedInAt: null,
      pinchHitAt: iso(at),
      carriedOver,
      completedClientAt: null,
      completedReceivedAt: null,
      partial: false,
    });
  }
  if (!weekLocked) snapshot.threshold = plannedThreshold(game);
  renumber(game);
}

/** Puts waiting one-off carryovers into the next game day that has a game with a built lineup. */
function placeCarryovers(world: UserWorld, env: Env, at: Date): void {
  for (const task of world.tasks) {
    if (task.carryoverDate === null) continue;
    if (task.status !== 'active') {
      if (task.status === 'retired') task.carryoverDate = null;
      continue;
    }
    let date: LocalDate = task.carryoverDate;
    // A day can be empty when its game was rained out or suspended; try the next one.
    for (let i = 0; i < 30; i++) {
      const open = world.games
        .filter((g) => g.playedDate === date && g.status !== 'final')
        .sort((a, b) => a.slot - b.slot);
      const target = open[0];
      if (target) {
        if (target.lineupBuiltAt) {
          addPinchHit(world, env, target, task, at, true);
          task.carryoverDate = null;
        } else {
          task.carryoverDate = date;
        }
        break;
      }
      if (!world.games.some((g) => g.scheduledDate === date)) {
        // That series isn't on the calendar yet; the carryover waits for it.
        task.carryoverDate = date;
        break;
      }
      date = nextGameDate(world.user, date);
    }
  }
}

function finalizeDue(world: UserWorld, env: Env, now: Date): void {
  const tz = world.user.timezone;
  const pending = world.games.filter((g) => g.status !== 'final').sort(chronological);
  for (const game of pending) {
    const due = finalizeAfter(game.playedDate, tz);
    if (now.getTime() < due.getTime()) continue;
    if (!game.lineupBuiltAt) buildGameLineup(world, env, game, startOfLocalDay(game.playedDate, tz));
    const scheduled = scheduledLockAt(game.playedDate, rulesOf(world, game).lockTime, tz);
    if (scheduled) lockAt(world, game, scheduled);
    finalizeGame(world, env, game, due);
  }
}

function closeSeries(world: UserWorld, env: Env, now: Date): void {
  const today = todayOf(world, now);
  const month = monthKey(today);
  for (const series of world.series) {
    // The Head Start isn't a series: no Iron Man, no series bonus.
    if (series.closedAt || series.number === HEAD_START_SERIES) continue;
    const games = gamesOfSeries(world, series.id);
    if (games.length < SERIES_LENGTH || games.some((g) => g.status !== 'final')) continue;
    series.closedAt = games.map((g) => g.finalizedAt ?? '').sort().at(-1) ?? iso(now);
    const states = games.map((g) => toSeriesGameState(world, g));
    series.ironMan = isIronMan(states);

    if (series.ironMan) {
      const earned = world.rainouts.some((r) => r.source === 'iron_man' && r.month === month);
      const held = world.rainouts.some(
        (r) => r.source === 'iron_man' && !r.usedGameId && r.expiresOn !== null && compareDates(today, r.expiresOn) <= 0,
      );
      if (!earned && !held) {
        const season = world.seasons.find((s) => s.number === series.seasonNumber);
        world.rainouts.push({
          id: env.ids(),
          source: 'iron_man',
          month,
          expiresOn: season?.playEndDate ?? null,
          usedGameId: null,
          usedAt: null,
        });
      }
    }

    const rallyUsed = world.rallyRolls.some((r) => games.some((g) => g.id === r.gameId));
    if (seriesStatus(states).result === 'won' && !rallyUsed) {
      const granted = world.rallyTokens.some((t) => t.source === 'series_bonus' && t.month === month);
      const held = world.rallyTokens.filter((t) => t.month === month && !t.usedGameId).length;
      if (!granted && held < RALLY.maxHeld) {
        world.rallyTokens.push({ id: env.ids(), source: 'series_bonus', month, usedGameId: null, usedAt: null });
      }
    }
  }
}

/** Brings the world up to `now`: the lazy equivalent of the API's scheduled finalizer. */
export function sync(world: UserWorld, env: Env, now: Date): void {
  const today = todayOf(world, now);
  let from = world.syncedThrough ? addDays(world.syncedThrough, 1) : world.user.startDate;
  if (diffDays(today, from) > 420) from = addDays(today, -420);
  for (let d = from; compareDates(d, today) <= 0; d = addDays(d, 1)) runDay(world, env, d, now);
  if (!world.syncedThrough || compareDates(today, world.syncedThrough) > 0) world.syncedThrough = today;
  autoLock(world, now);
  finalizeDue(world, env, now);
  settlePostseason(world, now);
  closeSeries(world, env, now);
}

// ── Allowances ───────────────────────────────────────────────────────────────

function availableRallyTokens(world: UserWorld, today: LocalDate) {
  const month = monthKey(today);
  return world.rallyTokens.filter((t) => t.month === month && !t.usedGameId);
}

function availableRainouts(world: UserWorld, today: LocalDate) {
  const month = monthKey(today);
  const monthly = world.rainouts.filter((r) => r.source === 'monthly' && r.month === month && !r.usedGameId);
  const ironMan = world.rainouts.filter(
    (r) => r.source === 'iron_man' && !r.usedGameId && r.expiresOn !== null && compareDates(today, r.expiresOn) <= 0,
  );
  return [...monthly, ...ironMan];
}

export function allowancesOf(world: UserWorld, now: Date): AllowancesDto {
  const today = todayOf(world, now);
  const rainouts = availableRainouts(world, today);
  return {
    month: monthKey(today),
    rallyTokens: availableRallyTokens(world, today).length,
    rainouts: rainouts.length,
    ironManBonusHeld: rainouts.some((r) => r.source === 'iron_man'),
  };
}

// ── DTOs ─────────────────────────────────────────────────────────────────────

export function toTaskDto(world: UserWorld, task: TaskRow, now: Date | null = null): TaskDto {
  const locked = now ? lockedAppearance(world, task.id, now) : null;
  const appearances: boolean[] = [];
  for (const game of world.games.filter((g) => g.status === 'final').sort(chronological)) {
    const entry = game.entries.find((e) => e.taskId === task.id && e.role === 'lineup');
    if (entry) appearances.push(entry.completedClientAt !== null);
  }
  const streaks = taskStreaks(appearances);
  return {
    id: task.id,
    name: task.name,
    notes: task.notes,
    points: task.points,
    status: task.status,
    kind: task.kind,
    carryover: task.carryover,
    ilStartedOn: task.ilStartedOn,
    ilMinUntil: task.ilMinUntil,
    currentStreak: streaks.current,
    longestStreak: streaks.longest,
    createdAt: task.createdAt,
    deletedAt: task.deletedAt ?? null,
    lockedThrough: locked?.through ?? null,
    lockedPoints: locked && locked.points !== task.points ? locked.points : null,
  };
}

export function toStarterDto(world: UserWorld, starter: StarterRow): StarterDto {
  const pointsOf = (taskId: string) => world.tasks.find((t) => t.id === taskId)?.points ?? 1;
  // A deleted task keeps its rotation spots (undo restores them) but they're hidden.
  const shown = (slot: { taskId: string }) => world.tasks.find((t) => t.id === slot.taskId)?.status !== 'retired';
  starter = { ...starter, lineup: starter.lineup.filter(shown), bench: starter.bench.filter(shown) };
  const warnings = starterWarnings(
    [
      ...starter.lineup.map((s) => ({ taskId: s.taskId, points: pointsOf(s.taskId), role: 'lineup' as const })),
      ...starter.bench.map((s) => ({ taskId: s.taskId, points: pointsOf(s.taskId), role: 'bench' as const })),
    ],
    starterThreshold(world, starter),
    null,
  );
  return {
    weekday: starter.weekday,
    name: starter.name,
    threshold: starterThreshold(world, starter),
    minTasks: null,
    lockTime: starter.lockTime,
    lineup: [...starter.lineup].sort((a, b) => a.position - b.position),
    bench: [...starter.bench].sort((a, b) => a.position - b.position),
    warnings,
  };
}

const ROLE_ORDER = { lineup: 0, bench: 1, subbed_out: 2 } as const;

function toEntryDto(e: EntryRow): LineupEntryDto {
  return {
    id: e.id,
    taskId: e.taskId,
    taskName: e.taskName,
    points: e.points,
    required: e.required,
    position: e.position,
    role: e.role,
    subbedInAt: e.subbedInAt,
    pinchHitAt: e.pinchHitAt,
    carriedOver: e.carriedOver,
    completedAt: e.completedClientAt,
    checkedInReview: e.checkedInReview ?? false,
    partial: e.partial,
  };
}

export function toGameSummary(world: UserWorld, game: GameRow): GameSummaryDto {
  const rules = rulesOf(world, game);
  const live = game.status === 'final' ? game : evaluate(world, game);
  return {
    id: game.id,
    seriesId: game.seriesId,
    gameNumber: game.gameNumber,
    scheduledDate: game.scheduledDate,
    playedDate: game.playedDate,
    slot: game.slot,
    postponed: game.postponed,
    suspended: game.suspended,
    starterName: rules.starterName,
    threshold: rules.threshold,
    minTasks: rules.minTasks,
    status: game.status,
    runs: live.runs,
    tasksDone: live.tasksDone,
    missedRequired: live.missedRequired,
    result: game.status === 'final' ? game.result : null,
    resultDetail: game.status === 'final' ? game.resultDetail : null,
  };
}

export function toRallyRollDto(roll: RallyRollRow): RallyRollDto {
  return {
    id: roll.id,
    gameId: roll.gameId,
    oddsPct: roll.oddsPct,
    breakdown: roll.breakdown,
    roll: roll.roll,
    hit: roll.hit,
    createdAt: roll.createdAt,
  };
}

// ── The week's lock ──────────────────────────────────────────────────────────

/** The series' first first pitch (GAME_DESIGN §4a), or null while it's still being planned. */
export function weekLock(world: UserWorld, seriesId: string, now: Date): Date | null {
  return weekLockedAt(
    gamesOfSeries(world, seriesId).map((g) => ({
      playedDate: g.playedDate,
      lockedAt: g.lockedAt ? new Date(g.lockedAt) : null,
      lockTime: rulesOf(world, g).lockTime,
    })),
    world.user.timezone,
    now,
  );
}

export function editPolicyOf(world: UserWorld, game: GameRow, now: Date): LineupEditPolicy {
  return lineupEditPolicy({
    weekLocked: weekLock(world, game.seriesId, now) !== null,
    gameFinal: game.status === 'final',
    dayOver: compareDates(todayOf(world, now), game.playedDate) > 0,
  });
}

export function toGameDto(world: UserWorld, game: GameRow, now: Date): GameDto {
  const roll = world.rallyRolls.find((r) => r.gameId === game.id);
  return {
    ...toGameSummary(world, game),
    lockTime: rulesOf(world, game).lockTime,
    lockedAt: game.lockedAt,
    rallyDeadline: game.rallyDeadline,
    finalizedAt: game.finalizedAt,
    editPolicy: editPolicyOf(world, game, now),
    entries: [...game.entries]
      .sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.position - b.position)
      .map(toEntryDto),
    ilHolds: [...game.ilHolds].sort((a, b) => (a.role === b.role ? a.position - b.position : a.role === 'lineup' ? -1 : 1)),
    rally: roll ? toRallyRollDto(roll) : null,
  };
}

export function toSeriesDto(world: UserWorld, series: SeriesRow): SeriesDto {
  const games = gamesOfSeries(world, series.id);
  const status = seriesStatus(
    games.map((g) => toSeriesGameState(world, g)),
    { unscored: series.number === HEAD_START_SERIES },
  );
  return {
    id: series.id,
    seasonNumber: series.seasonNumber,
    number: series.number,
    startDate: series.startDate,
    endDate: addDays(series.startDate, SERIES_LENGTH - 1),
    opponent: { seed: series.opponent.seed, name: series.opponent.name, colors: series.opponent.colors },
    wins: status.wins,
    losses: status.losses,
    result: status.result,
    ironMan: series.closedAt ? series.ironMan : null,
    kind: series.kind,
    round: series.kind === 'regular' ? null : roundOf(series.number),
    yourSeed: series.yourSeed,
    opponentSeed: series.opponentPlayoffSeed,
    games: games.map((g) => toGameSummary(world, g)),
  };
}

function seasonGames(world: UserWorld, seasonNumber: number): GameRow[] {
  const seriesIds = new Set(world.series.filter((s) => s.seasonNumber === seasonNumber).map((s) => s.id));
  return world.games.filter((g) => seriesIds.has(g.seriesId));
}

export function toSeasonDto(world: UserWorld, season: SeasonRow, now: Date): SeasonDto {
  const today = todayOf(world, now);
  const finals = seasonGames(world, season.number)
    .filter((g) => g.status === 'final')
    .sort(chronological);
  const record = seasonRecord(
    finals.map((g) => ({ result: g.result, resultDetail: g.resultDetail, runs: g.runs, threshold: rulesOf(world, g).threshold })),
  );
  const results = finals.flatMap((g) => (g.result ? [g.result] : []));
  let seriesWon = 0;
  let seriesLost = 0;
  for (const series of world.series.filter((s) => s.seasonNumber === season.number)) {
    if (series.number === HEAD_START_SERIES) continue;
    const result = seriesStatus(gamesOfSeries(world, series.id).map((g) => toSeriesGameState(world, g))).result;
    if (result === 'won') seriesWon++;
    if (result === 'lost') seriesLost++;
  }
  // A season the player hasn't started stays upcoming, wherever its dates fall.
  const status =
    !seasonScheduled(world.user, season.number) || compareDates(today, season.startDate) < 0
      ? 'upcoming'
      : compareDates(today, season.playEndDate) <= 0
        ? 'active'
        : compareDates(today, season.offseasonEndDate) <= 0
          ? 'offseason'
          : 'complete';
  return {
    id: season.id,
    number: season.number,
    startDate: season.startDate,
    playEndDate: season.playEndDate,
    offseasonEndDate: season.offseasonEndDate,
    status,
    winGoal: season.winGoal,
    wins: record.wins,
    losses: record.losses,
    rallyWins: record.rallyWins,
    noDecisions: record.noDecisions,
    seriesWon,
    seriesLost,
    runDifferential: record.runDifferential,
    displayDifferential: finals.reduce(
      (n, g) => n + displayMargin(world.user.theme ?? 'baseball', { ...g, threshold: rulesOf(world, g).threshold }),
      0,
    ),
    currentWinStreak: currentWinStreak(results),
    longestWinStreak: longestWinStreak(results),
    // Titles once the regular season is over (null until then): week 9 in 2.0.
    titles: status === 'upcoming' ? null : computeStandings(world, season, now).titles,
    format: isPlayoffSeason(world, season.number) ? 'playoffs' : 'classic',
    playoffs: status === 'upcoming' ? null : seasonPlayoffsDto(world, season, now),
  };
}

function seasonPlayoffsDto(world: UserWorld, season: SeasonRow, now: Date): SeasonDto['playoffs'] {
  const p = seasonPlayoffsOf(world, season, now, false);
  if (!p?.bracket) return null;
  const { qualified, seed, outIn, conferenceChampion, leagueChampion } = p.bracket.player;
  return { qualified, seed, outIn, conferenceChampion, leagueChampion };
}

// ── Standings (rules seasonStandings, as the API's services/leagueStandings) ────

/** The player's final games in a season's Head Start and 12 series, as standings count them. */
function standingsGames(world: UserWorld, season: SeasonRow): StandingsGame[] {
  return world.series
    .filter((s) => s.seasonNumber === season.number && s.number >= 0 && s.number <= SERIES_PER_SEASON)
    .flatMap((s) =>
      gamesOfSeries(world, s.id)
        .filter((g) => g.status === 'final')
        .map((g) => {
          const result = g.result === 'W' || g.result === 'L' ? g.result : null;
          const line = scoreline({ result, runs: g.runs, threshold: rulesOf(world, g).threshold });
          return { seriesNumber: s.number, gameNumber: g.gameNumber, result, margin: line.us - line.them };
        }),
    );
}

/**
 * The demo settles a day once it's over: the season's days from Opening Day, and a Head
 * Start's before it (the other teams play make-up games then).
 */
function daysSettled(world: UserWorld, season: SeasonRow, now: Date): { season: number; headStart: number } {
  const today = todayOf(world, now);
  const openingDay = addDays(season.playEndDate, -(SERIES_PER_SEASON * 7 - 1));
  return {
    season: Math.max(0, Math.min(SERIES_PER_SEASON * 7, diffLocalDays(today, openingDay))),
    headStart: Math.max(0, Math.min(diffLocalDays(openingDay, season.startDate), diffLocalDays(today, season.startDate))),
  };
}

/** A 2.0 season's standings are its 9 regular-season weeks (services/leagueStandings). */
function computeStandings(world: UserWorld, season: SeasonRow, now: Date): SeasonStandings {
  const days = daysSettled(world, season, now);
  const playoffs = isPlayoffSeason(world, season.number);
  return seasonStandings(
    leagueSeedFor(world.user.id),
    season.number,
    standingsGames(world, season),
    playoffs ? Math.min(days.season, REGULAR_GAMES) : days.season,
    days.headStart,
    playoffsFromOf(world),
  );
}

// ── 2.0 playoffs (as the API's services/playoffs) ────────────────────────────

/** The demo plays 2.0 from its first season. */
const DEMO_PLAYOFFS_FROM = { season: 1, fromSeries: 1 };

function playoffsFromOf(world: UserWorld): NonNullable<PlayoffsFrom> {
  return world.user.playoffsFrom ?? DEMO_PLAYOFFS_FROM;
}

function isPlayoffSeason(world: UserWorld, seasonNumber: number): boolean {
  return seasonFormat(playoffsFromOf(world), seasonNumber) === 'playoffs';
}

function seasonPlayoffsOf(world: UserWorld, season: SeasonRow, now: Date, race = true): SeasonPlayoffs | null {
  if (!isPlayoffSeason(world, season.number)) return null;
  const days = daysSettled(world, season, now);
  return seasonPlayoffs({
    leagueSeed: leagueSeedFor(world.user.id),
    seasonNumber: season.number,
    from: playoffsFromOf(world),
    games: standingsGames(world, season),
    daysSettled: days.season,
    headStartSettled: days.headStart,
    race,
  });
}

/** Shown for a playoff week whose opponent isn't decided yet. */
const UNDECIDED_OPPONENT: SeriesRow['opponent'] = { name: 'To Be Determined', colors: ['#5F6F66', '#F4EFE3'], seed: 0 };

interface Assignment {
  kind: Exclude<SeriesRow['kind'], 'regular'>;
  slot: number | null;
  yourSeed: number | null;
  opponentSeed: number | null;
}

function postseasonAssignment(world: UserWorld, seasonNumber: number, seriesNumber: number, now: Date): Assignment {
  const undecided: Assignment = { kind: 'undecided', slot: null, yourSeed: null, opponentSeed: null };
  const round = roundOf(seriesNumber);
  const season = world.seasons.find((s) => s.number === seasonNumber);
  if (!round || !season || !lastWeekSettled(world, seasonNumber, seriesNumber, now)) return undecided;
  const p = seasonPlayoffsOf(world, season, now, false);
  if (!p?.bracket) return undecided;
  const opponent = postseasonOpponent(p.bracket, round, {
    leagueSeed: leagueSeedFor(world.user.id),
    seasonNumber,
    from: playoffsFromOf(world),
  });
  if (!opponent) return undecided;
  return { kind: opponent.kind, slot: opponent.slot, yourSeed: opponent.yourSeed, opponentSeed: opponent.opponentSeed };
}

/**
 * Whether last week's result is in for good (services/playoffs lastWeekSettled): a playoff
 * series won or an Exhibition week at once; otherwise every game final, past noon the next
 * day, and past its Scorer's review.
 */
function lastWeekSettled(world: UserWorld, seasonNumber: number, seriesNumber: number, now: Date): boolean {
  const prev = world.series.find((s) => s.seasonNumber === seasonNumber && s.number === seriesNumber - 1);
  if (!prev) return false;
  const games = gamesOfSeries(world, prev.id);
  if (prev.number > REGULAR_SERIES) {
    if (prev.kind === 'exhibition') return true;
    if (prev.kind === 'playoff' && seriesStatus(games.map((g) => toSeriesGameState(world, g))).result === 'won') return true;
  }
  if (games.length < SERIES_LENGTH || games.some((g) => g.status !== 'final')) return false;
  const open = games.filter((g) => g.result !== 'W');
  if (open.some((g) => now.getTime() < rallyDeadline(g.playedDate, world.user.timezone).getTime())) return false;
  return !open.some((g) => pendingReview(world, now)?.games.includes(g));
}

function applyAssignment(world: UserWorld, series: SeriesRow, a: Assignment): void {
  const team = a.slot === null ? null : leagueTeamsOf(world.user.id)[a.slot];
  series.kind = a.kind;
  series.opponent = team ? { seed: team.seed, name: team.name, colors: [team.colors[0], team.colors[1]] } : { ...UNDECIDED_OPPONENT };
  series.opponentSlot = team ? a.slot : null;
  series.yourSeed = a.yourSeed;
  series.opponentPlayoffSeed = a.opponentSeed;
}

/** Bring an open playoff week in line with the bracket; an Exhibition already drawn stays. */
function settleSeries(world: UserWorld, series: SeriesRow, now: Date): void {
  if (series.number <= REGULAR_SERIES || series.closedAt || !isPlayoffSeason(world, series.seasonNumber)) return;
  const a = postseasonAssignment(world, series.seasonNumber, series.number, now);
  if (a.kind === 'exhibition' && series.kind === 'exhibition') return;
  applyAssignment(world, series, a);
}

/** Every open playoff week, in order (each one waits on the week before). */
function settlePostseason(world: UserWorld, now: Date): void {
  const open = world.series
    .filter((s) => s.number > REGULAR_SERIES && !s.closedAt)
    .sort((a, b) => a.seasonNumber - b.seasonNumber || a.number - b.number);
  for (const s of open) settleSeries(world, s, now);
}

/** GET /seasons/:id/bracket (services/playoffs bracketView). */
export function bracket(world: UserWorld, seasonId: string, now: Date): BracketDto {
  const season = seasonById(world, seasonId);
  const p = seasonPlayoffsOf(world, season, now, false) ?? fail(404, 'NOT_FOUND', 'Bracket not found.');
  const league = leagueTeamsOf(world.user.id);
  const records = new Map(p.standings.league.map((r) => [r.team, r]));
  const team = (slot: number, seed: number): BracketTeamDto => {
    const record = records.get(slot);
    const row = league[slot];
    return {
      you: slot === YOU,
      name: slot === YOU ? world.user.displayName : (row?.name ?? 'Opponent'),
      colors: slot === YOU || !row ? null : [row.colors[0], row.colors[1]],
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
  const b = p.bracket;
  const seeds = b?.seeds ?? playoffSeeds(p.standings);
  const myConference = p.standings.alignment.conferenceOf(YOU);
  const mine = b?.player;
  return {
    seasonId: season.id,
    seasonNumber: season.number,
    startsOn: addDays(season.playEndDate, -(SERIES_PER_SEASON * 7 - 1) + REGULAR_GAMES),
    status: !b ? 'regularSeason' : b.leagueFinal?.winner != null ? 'complete' : 'playoffs',
    conferences: ([0, 1] as const).map((c) => ({
      name: CONFERENCE_NAMES[c]!,
      abbreviation: CONFERENCE_ABBREVIATIONS[c]!,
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
      alive: mine ? mine.qualified && mine.outIn === null : records.get(YOU)?.mark !== 'e',
    },
  };
}

export function standings(world: UserWorld, seasonId: string, now: Date): StandingsDto {
  const season = seasonById(world, seasonId);
  const s = computeStandings(world, season, now);
  const league = leagueTeamsOf(world.user.id);
  const row = (r: StandingsRow): StandingsRowDto => {
    const you = r.team === YOU;
    const played = r.wins + r.losses;
    return {
      you,
      name: you ? world.user.displayName : (league[r.team]?.name ?? 'Opponent'),
      colors: you ? null : [league[r.team]!.colors[0], league[r.team]!.colors[1]],
      wins: r.wins,
      losses: r.losses,
      winPct: played === 0 ? 0 : Math.round((r.wins / played) * 1000) / 1000,
      gamesBack: r.gamesBack,
      divWins: r.divWins,
      divLosses: r.divLosses,
      conferenceWins: r.conferenceWins,
      conferenceLosses: r.conferenceLosses,
      runDiff: r.runDiff,
      mark: r.mark,
    };
  };
  const myConference = s.alignment.conferenceOf(YOU);
  const myDivision = s.alignment.divisionOf(YOU);
  return {
    seasonId: season.id,
    seasonNumber: season.number,
    complete: s.complete,
    format: isPlayoffSeason(world, season.number) ? 'playoffs' : 'classic',
    titles: s.titles,
    conferences: [0, 1].map((lg) => ({
      name: CONFERENCE_NAMES[lg]!,
      abbreviation: CONFERENCE_ABBREVIATIONS[lg]!,
      yours: lg === myConference,
      rows: s.conferences[lg]!.map(row),
      divisions: [0, 1, 2].map((d) => ({
        name: DIVISION_NAMES[d]!,
        yours: lg * 3 + d === myDivision,
        rows: s.divisions[lg * 3 + d]!.map(row),
      })),
    })),
    league: s.league.map(row),
  };
}

// ── History and career ───────────────────────────────────────────────────────

export function listSeasons(world: UserWorld, now: Date): SeasonDto[] {
  return [...world.seasons].sort((a, b) => b.number - a.number).map((s) => toSeasonDto(world, s, now));
}

export function listSeasonSeries(world: UserWorld, seasonId: string): SeriesSummaryDto[] {
  const season = world.seasons.find((s) => s.id === seasonId) ?? fail(404, 'NOT_FOUND', 'Season not found.');
  return world.series
    .filter((s) => s.seasonNumber === season.number)
    .sort((a, b) => a.number - b.number)
    .map((s) => {
      const { games: _games, ...summary } = toSeriesDto(world, s);
      return summary;
    });
}

export function career(world: UserWorld, now: Date): CareerDto {
  const rows = world.seasons.map((s) => toSeasonDto(world, s, now));
  const sum = (pick: (s: SeasonDto) => number) => rows.reduce((n, s) => n + pick(s), 0);
  const wins = sum((s) => s.wins);
  const losses = sum((s) => s.losses);
  // Streaks run on across Review Weeks: they pause there, never break.
  const results = world.games
    .filter((g) => g.status === 'final')
    .sort(chronological)
    .flatMap((g) => (g.result ? [g.result] : []));
  const best = bestSeason(rows);
  return {
    seasonsPlayed: rows.filter((s) => s.wins + s.losses > 0).length,
    wins,
    losses,
    winPct: wins + losses === 0 ? null : Math.round((wins / (wins + losses)) * 1000) / 1000,
    rallyWins: sum((s) => s.rallyWins),
    seriesWon: sum((s) => s.seriesWon),
    seriesLost: sum((s) => s.seriesLost),
    runDifferential: sum((s) => s.runDifferential),
    displayDifferential: sum((s) => s.displayDifferential),
    currentWinStreak: currentWinStreak(results),
    longestWinStreak: longestWinStreak(results),
    divisionTitles: rows.filter((r) => r.titles?.division).length,
    conferenceTitles: rows.filter((r) => r.titles?.conference).length,
    leagueTitles: rows.filter((r) => r.titles?.league).length,
    playoffTrips: rows.filter((r) => r.playoffs?.qualified).length,
    conferenceChamps: rows.filter((r) => r.playoffs?.conferenceChampion).length,
    leagueChamps: rows.filter((r) => r.playoffs?.leagueChampion).length,
    bestSeason: best ? { number: best.number, wins: best.wins, losses: best.losses, winPct: best.winPct } : null,
  };
}

/**
 * Badge stats from the demo world, as the API works them out (services/achievements).
 * The demo doesn't log app opens: today, the sign-up day and every day with a check-off.
 */
export function achievements(world: UserWorld, now: Date): AchievementsDto {
  const finals = world.games.filter((g) => g.status === 'final');
  const seasons = world.seasons.map((s) => toSeasonDto(world, s, now));
  return {
    stats: achievementStatsFromHistory({
      openDays: [
        todayOf(world, now),
        localDateOf(new Date(world.user.createdAt), world.user.timezone),
        ...finals.filter((g) => g.tasksDone > 0).map((g) => g.playedDate),
      ],
      teamPhoto: Boolean(world.user.avatar),
      defaultLineupsSet: world.starters.filter((s) => s.lineup.length > 0).length,
      games: finals.map((g) => {
        const lineup = g.entries.filter((e) => e.role === 'lineup');
        return {
          seriesId: g.seriesId,
          gameNumber: g.gameNumber,
          playedDate: g.playedDate,
          slot: g.slot,
          result: g.result === 'W' || g.result === 'L' ? g.result : null,
          off: g.resultDetail === 'off',
          rally: g.resultDetail === 'rally',
          tasksDone: g.tasksDone,
          allDone: lineup.length > 0 && lineup.every((e) => e.completedClientAt !== null),
          threshold: rulesOf(world, g).threshold,
          lineupSize: lineup.length,
        };
      }),
      // Decided series count at once (the 4th W or L); Iron Man waits for the week to end.
      series: world.series.flatMap((s) => {
        if (s.number === HEAD_START_SERIES) return [];
        const dto = toSeriesDto(world, s);
        const ironMan = s.closedAt !== null ? s.ironMan === true : null;
        return dto.result === null && ironMan === null
          ? []
          : [{ id: s.id, startDate: s.startDate, result: dto.result, wins: dto.wins, ironMan, playoff: s.kind === 'playoff' }];
      }),
      seasons: seasons.map((s) => {
        const row = seasonById(world, s.id);
        const p = s.status === 'upcoming' ? null : seasonPlayoffsOf(world, row, now);
        const player = p?.bracket?.player;
        return {
          wins: s.wins,
          losses: s.losses,
          winGoal: s.winGoal,
          finished: s.status === 'offseason' || s.status === 'complete',
          seriesWon: s.seriesWon,
          seriesLost: s.seriesLost,
          titles: s.titles ? { division: s.titles.division, topSeed: s.titles.conference, bestRecord: s.titles.league } : null,
          playoffs: p
            ? {
                inHunt: p.inHunt ?? false,
                qualified: player?.qualified ?? false,
                conferenceChampion: player?.conferenceChampion ?? false,
                leagueChampion: player?.leagueChampion ?? false,
                playoffWins: p.playoffWins,
                afterOut: p.afterOut,
              }
            : null,
        };
      }),
    }),
  };
}

export function currentSeasonRow(world: UserWorld, now: Date): SeasonRow | null {
  const pos = calendarPosition(world.user, todayOf(world, now));
  return world.seasons.find((s) => s.number === pos.seasonNumber) ?? null;
}

export function currentSeriesRow(world: UserWorld, now: Date): SeriesRow | null {
  const today = todayOf(world, now);
  const pos = calendarPosition(world.user, today);
  if (pos.phase !== 'season') return null;
  return world.series.find((s) => s.seasonNumber === pos.seasonNumber && s.number === pos.seriesNumber) ?? null;
}

export function toMeDto(world: UserWorld, now: Date): MeDto {
  const today = todayOf(world, now);
  const { user } = world;
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    avatar: user.avatar ?? null,
    seenRelease: user.seenRelease ?? null,
    // The demo shows the admin page with its own account.
    isAdmin: true,
    hasPassword: user.hasPassword ?? false,
    setupDone: user.setupDone ?? true,
    timezone: user.timezone,
    timezoneAuto: user.timezoneAuto ?? true,
    startDate: user.startDate,
    headStartFrom: headStartFrom(user),
    seasonStarts: user.seasonStarts ?? [],
    defaultLockTime: user.defaultLockTime,
    offDay: user.offDay ?? null,
    theme: user.theme ?? 'baseball',
    today,
    position: calendarPosition(user, today),
    allowances: allowancesOf(world, now),
  };
}

export function toCalendarDto(world: UserWorld, now: Date): CalendarDto {
  const today = todayOf(world, now);
  const position = calendarPosition(world.user, today);
  return {
    signupDate: world.user.startDate,
    today,
    position,
    seasons: [seasonWindow(world.user, position.seasonNumber), seasonWindow(world.user, position.seasonNumber + 1)],
  };
}

export function toTodayDto(world: UserWorld, now: Date): TodayDto {
  const today = todayOf(world, now);
  const series = currentSeriesRow(world, now);
  return {
    date: today,
    position: calendarPosition(world.user, today),
    games: world.games
      .filter((g) => g.playedDate === today)
      .sort((a, b) => a.slot - b.slot)
      .map((g) => toGameDto(world, g, now)),
    series: series ? toSeriesDto(world, series) : null,
    review: toReviewDto(world, now),
  };
}

// ── Scorer's review ──────────────────────────────────────────────────────────

/** Last night's final games still waiting for their Scorer's review (rules.needsReview). */
function pendingReview(world: UserWorld, now: Date): { date: LocalDate; games: GameRow[] } | null {
  const today = todayOf(world, now);
  const games = world.games
    .filter((g) =>
      needsReview(
        {
          ...g,
          reviewedAt: g.reviewedAt ? new Date(g.reviewedAt) : null,
          entries: g.entries.map((e) => ({ role: e.role, completed: e.completedClientAt !== null })),
        },
        today,
      ),
    )
    .sort((a, b) => a.slot - b.slot);
  return games.length > 0 ? { date: addDays(today, -1), games } : null;
}

function toReviewDto(world: UserWorld, now: Date): ReviewDto | null {
  const pending = pendingReview(world, now);
  return pending ? { date: pending.date, games: pending.games.map((g) => toGameDto(world, g, now)) } : null;
}

/** POST /review: count the chosen entries, work last night out again, and close the review. */
export function submitReview(world: UserWorld, env: Env, body: ReviewRequestDto, now: Date): TodayDto {
  const pending = pendingReview(world, now);
  if (!pending || pending.date !== body.date) fail(409, 'NOT_ELIGIBLE', 'Last night’s Scorer’s review is closed.', 'REVIEW_CLOSED');
  const offered = new Set(pending.games.flatMap((g) => g.entries.filter((e) => e.role === 'lineup' && !e.completedClientAt).map((e) => e.id)));
  if (body.entryIds.some((id) => !offered.has(id))) {
    fail(400, 'VALIDATION_FAILED', 'Only last night’s unchecked lineup tasks can be checked off here.');
  }
  for (const game of pending.games) {
    const picks = game.entries.filter((e) => body.entryIds.includes(e.id));
    if (picks.length > 0) {
      const at = iso(reviewCheckoffAt(game.playedDate, world.user.timezone));
      undoFinalEffects(world, game);
      for (const e of picks) {
        e.completedClientAt = at;
        e.completedReceivedAt = iso(now);
        e.checkedInReview = true;
      }
      const roll = world.rallyRolls.find((r) => r.gameId === game.id);
      finalizeGame(world, env, game, new Date(game.finalizedAt ?? iso(now)));
      if (roll && game.result === 'W') {
        // Won after all: the Rally Cap wasn't needed, so it's given back.
        world.rallyRolls = world.rallyRolls.filter((r) => r !== roll);
        const token = world.rallyTokens.find((t) => t.id === roll.tokenId);
        if (token) {
          token.usedGameId = null;
          token.usedAt = null;
        }
      } else if (roll) {
        game.rallyDeadline = null;
        if (roll.hit) {
          game.result = 'W';
          game.resultDetail = 'rally';
        }
      }
    }
    game.reviewedAt = iso(now);
  }
  // A W won back can settle next week's opponent (To Be Determined until then).
  settlePostseason(world, now);
  return toTodayDto(world, now);
}

// ── Game day operations ──────────────────────────────────────────────────────

function assertNotFinal(game: GameRow): void {
  if (game.status === 'final') fail(409, 'GAME_FINAL', 'This game is final.');
}

function assertBeforeMidnight(world: UserWorld, game: GameRow, now: Date): void {
  if (compareDates(todayOf(world, now), game.playedDate) > 0) {
    fail(409, 'STALE_CHECKOFF', 'The game day is over.', 'AFTER_MIDNIGHT');
  }
}

export function completeEntry(world: UserWorld, gameId: string, entryId: string, clientAt: Date, now: Date): GameDto {
  const game = findGame(world, gameId);
  const entry = findEntry(game, entryId);
  // The demo never goes offline, so it doesn't re-score a final game for a late check-off.
  if (game.status === 'final') fail(409, 'STALE_CHECKOFF', 'That check-off arrived too late to count.', 'GAME_FINAL');
  const check = validateCheckoff({
    playedDate: game.playedDate,
    timeZone: world.user.timezone,
    gameStatus: game.status,
    role: entry.role,
    clientAt,
    receivedAt: now,
  });
  if (!check.ok) {
    switch (check.reason) {
      case 'GAME_FINAL':
      case 'AFTER_MIDNIGHT':
        fail(409, 'STALE_CHECKOFF', 'That check-off arrived too late to count.', check.reason);
      case 'CLIENT_CLOCK_AHEAD':
        fail(400, 'VALIDATION_FAILED', 'The device clock is ahead of the server.', check.reason);
      default:
        fail(409, 'NOT_ELIGIBLE', 'That task can’t be checked off in this game.', check.reason);
    }
  }
  if (entry.completedClientAt) return toGameDto(world, game, now);
  lockAt(world, game, clientAt);
  entry.completedClientAt = iso(clientAt);
  entry.completedReceivedAt = iso(now);
  game.status = 'live';
  return toGameDto(world, game, now);
}

export function uncompleteEntry(world: UserWorld, gameId: string, entryId: string, now: Date): GameDto {
  const game = findGame(world, gameId);
  const entry = findEntry(game, entryId);
  if (game.status === 'final') fail(409, 'STALE_CHECKOFF', 'This game is final.', 'GAME_FINAL');
  assertBeforeMidnight(world, game, now);
  entry.completedClientAt = null;
  entry.completedReceivedAt = null;
  return toGameDto(world, game, now);
}

export function setPartial(world: UserWorld, gameId: string, entryId: string, partial: boolean, now: Date): GameDto {
  const game = findGame(world, gameId);
  const entry = findEntry(game, entryId);
  assertNotFinal(game);
  assertBeforeMidnight(world, game, now);
  if (!entry.required || entry.role !== 'lineup') {
    fail(409, 'NOT_ELIGIBLE', 'Only must-hits can be marked as warning track.', 'NOT_REQUIRED');
  }
  entry.partial = partial;
  return toGameDto(world, game, now);
}

export function lockGame(world: UserWorld, gameId: string, now: Date): GameDto {
  const game = findGame(world, gameId);
  assertNotFinal(game);
  if (game.lockedAt) return toGameDto(world, game, now);
  if (game.playedDate !== todayOf(world, now) || !game.lineupBuiltAt) {
    fail(409, 'NOT_ELIGIBLE', 'Only today’s game can be locked.', 'NOT_GAME_DAY');
  }
  lockAt(world, game, now);
  return toGameDto(world, game, now);
}

export function patchLineup(world: UserWorld, env: Env, gameId: string, patch: LineupPatchDto, now: Date): GameDto {
  const game = findGame(world, gameId);
  assertNotFinal(game);
  assertBeforeMidnight(world, game, now);
  // GAME_DESIGN §4a: free planning until the week's first pitch; after it, lineups only grow.
  if (weekLock(world, game.seriesId, now) !== null) {
    fail(409, 'GAME_LOCKED', 'The week’s first pitch has passed. Lineups only grow now.', 'WEEK_LOCKED');
  }
  if (game.lockedAt) fail(409, 'GAME_LOCKED', 'First pitch has passed; the lineup is locked.');
  if (!game.lineupBuiltAt || !game.snapshot) {
    fail(409, 'NOT_ELIGIBLE', 'Open the week’s lineup card to build this game first.', 'NOT_BUILT');
  }

  if (patch.entries) {
    const ids = patch.entries.map((e) => e.taskId);
    if (new Set(ids).size !== ids.length) fail(400, 'VALIDATION_FAILED', 'A task can appear only once per game.');
    for (const id of ids) {
      if (findTask(world, id).status !== 'active') {
        fail(409, 'NOT_ELIGIBLE', 'Only active tasks can play.', 'TASK_NOT_ACTIVE');
      }
    }
    const previous = new Map(game.entries.map((e) => [e.taskId, e]));
    const next: EntryRow[] = [];
    for (const role of ['lineup', 'bench'] as const) {
      const ordered = patch.entries.filter((e) => e.role === role).sort((a, b) => a.position - b.position);
      ordered.forEach((slot, i) => {
        const task = findTask(world, slot.taskId);
        const before = previous.get(slot.taskId);
        const required = role === 'lineup' && slot.required;
        next.push({
          id: before?.id ?? env.ids(),
          taskId: task.id,
          taskName: task.name,
          points: task.points,
          required,
          position: i + 1,
          role,
          subbedInAt: null,
          pinchHitAt: null,
          carriedOver: required && (before?.carriedOver ?? false),
          completedClientAt: null,
          completedReceivedAt: null,
          partial: false,
        });
      });
    }
    game.entries = next;
    // Re-planned while a task was on the IL: the user's plan stands.
    game.ilHolds = [];
    // Runs to win follows the new lineup (rules.lineupThreshold).
    game.snapshot.threshold = plannedThreshold(game);
    game.snapshot.minTasks = null;
    restOffDayIfEmpty(world, game, now);
  }
  return toGameDto(world, game, now);
}

export function addToBench(world: UserWorld, env: Env, gameId: string, taskId: string, now: Date): GameDto {
  const game = findGame(world, gameId);
  assertNotFinal(game);
  assertBeforeMidnight(world, game, now);
  if (!game.lineupBuiltAt) fail(409, 'NOT_ELIGIBLE', 'Lineups are built on game day.', 'NOT_GAME_DAY');
  const task = findTask(world, taskId);
  if (task.status !== 'active') fail(409, 'CONFLICT', 'Only active tasks can join the bench.', 'TASK_NOT_ACTIVE');
  if (game.entries.some((e) => e.taskId === taskId)) fail(409, 'CONFLICT', 'That task is already in this game.', 'ALREADY_IN_GAME');
  const benchPositions = game.entries.filter((e) => e.role === 'bench').map((e) => e.position);
  game.entries.push({
    id: env.ids(),
    taskId: task.id,
    taskName: task.name,
    points: task.points,
    required: false,
    position: Math.max(0, ...benchPositions) + 1,
    role: 'bench',
    subbedInAt: null,
    pinchHitAt: null,
    carriedOver: false,
    completedClientAt: null,
    completedReceivedAt: null,
    partial: false,
  });
  return toGameDto(world, game, now);
}

export function substitute(world: UserWorld, gameId: string, outEntryId: string, inEntryId: string, now: Date): GameDto {
  const game = findGame(world, gameId);
  assertNotFinal(game);
  assertBeforeMidnight(world, game, now);
  // Subs open with the week's first pitch, not just today's: the lineup can't shrink then.
  if (!isWeekLocked(world, game, now)) {
    fail(409, 'NOT_ELIGIBLE', 'The week hasn’t started yet, so edit the lineup instead.', 'NOT_LOCKED');
  }
  const snapshot = game.snapshot ?? fail(409, 'NOT_ELIGIBLE', 'Open the week’s lineup card first.', 'NOT_BUILT');
  const out = findEntry(game, outEntryId);
  const sub = findEntry(game, inEntryId);
  if (out.role !== 'lineup') fail(409, 'NOT_ELIGIBLE', 'That task isn’t in the lineup.', 'NOT_IN_LINEUP');
  if (out.required) fail(409, 'NOT_ELIGIBLE', 'Must-hits can’t be subbed out.', 'REQUIRED');
  if (out.completedClientAt) fail(409, 'NOT_ELIGIBLE', 'That task already scored.', 'COMPLETED');
  if (sub.role !== 'bench') fail(409, 'NOT_ELIGIBLE', 'Only bench tasks can come in.', 'NOT_ON_BENCH');
  // Runs to win follows the swap, so the day is exactly as hard as before.
  const threshold = substitutionThreshold(snapshot.threshold, out.points, sub.points);
  if (threshold > LIMITS.thresholdMax) {
    fail(409, 'NOT_ELIGIBLE', `Runs to win can’t go above ${LIMITS.thresholdMax}.`, 'THRESHOLD_MAX');
  }
  snapshot.threshold = threshold;
  sub.role = 'lineup';
  sub.required = false;
  sub.position = out.position;
  sub.subbedInAt = iso(now);
  out.role = 'subbed_out';
  return toGameDto(world, game, now);
}

// ── Rainouts ─────────────────────────────────────────────────────────────────

function toRainoutGame(g: GameRow): RainoutGame {
  return {
    id: g.id,
    scheduledDate: g.scheduledDate,
    playedDate: g.playedDate,
    postponed: g.postponed,
    status: g.status,
    lockedAt: g.lockedAt,
    off: g.resultDetail === 'off',
  };
}

export function rainoutQuote(world: UserWorld, gameId: string, now: Date): RainoutQuoteDto {
  const game = findGame(world, gameId);
  const today = todayOf(world, now);
  const allowancesAvailable = availableRainouts(world, today).length;
  const options = rainoutOptions({
    game: toRainoutGame(game),
    seriesGames: gamesOfSeries(world, game.seriesId).map(toRainoutGame),
    allowancesAvailable,
    today,
  });
  return {
    ok: options.ok,
    reason: options.ok ? null : options.reason,
    makeupDates: options.ok ? options.makeupDates : [],
    allowancesAvailable,
  };
}

export function callRainout(world: UserWorld, gameId: string, makeupDate: LocalDate, now: Date): SeriesDto {
  const game = findGame(world, gameId);
  const quote = rainoutQuote(world, gameId, now);
  if (!quote.ok) {
    const code: ErrorCode =
      quote.reason === 'GAME_FINAL'
        ? 'GAME_FINAL'
        : quote.reason === 'GAME_LOCKED'
          ? 'GAME_LOCKED'
          : quote.reason === 'NO_ALLOWANCE'
            ? 'NO_ALLOWANCE'
            : 'NOT_ELIGIBLE';
    fail(409, code, 'This game can’t be rained out.', quote.reason ?? undefined);
  }
  if (!quote.makeupDates.includes(makeupDate)) {
    fail(409, 'INVALID_MAKEUP_DATE', 'That makeup date isn’t available.');
  }
  const today = todayOf(world, now);
  const allowance = availableRainouts(world, today)[0] ?? fail(409, 'NO_ALLOWANCE', 'No Rainouts left.');
  allowance.usedGameId = game.id;
  allowance.usedAt = iso(now);
  // GAME_DESIGN §7: the game moves with its full lineup (pinch hitters and one-offs too).
  // A lineup not built yet is built from the starter on the makeup day.
  game.postponed = true;
  game.playedDate = makeupDate;
  game.slot = 2;
  game.lockedAt = null;
  game.status = 'scheduled';
  return toSeriesDto(world, seriesById(world, game.seriesId));
}

// ── Suspended games ──────────────────────────────────────────────────────────

function toSuspensionGame(g: GameRow): SuspensionGame {
  return {
    id: g.id,
    scheduledDate: g.scheduledDate,
    playedDate: g.playedDate,
    status: g.status,
    result: g.result,
    postponed: g.postponed,
    suspended: g.suspended,
    off: g.resultDetail === 'off',
  };
}

export function suspensionQuote(world: UserWorld, gameId: string, now: Date): SuspensionQuoteDto {
  const game = findGame(world, gameId);
  const today = todayOf(world, now);
  const allowancesAvailable = availableRainouts(world, today).length;
  const options = suspensionOptions({
    game: toSuspensionGame(game),
    seriesGames: gamesOfSeries(world, game.seriesId).map(toSuspensionGame),
    allowancesAvailable,
    rallyRolled: world.rallyRolls.some((r) => r.gameId === game.id),
    today,
    now,
    timeZone: world.user.timezone,
  });
  return {
    ok: options.ok,
    reason: options.ok ? null : options.reason,
    resumeDates: options.ok ? options.resumeDates : [],
    deadline: options.ok ? iso(options.deadline) : null,
    allowancesAvailable,
  };
}

/**
 * GAME_DESIGN §7. With a resume date the game moves there as game 2 of a doubleheader,
 * keeping its progress (a final L called the next morning is reopened and its effects
 * undone). With none left it ends as a no-decision. Either way it uses a Rainout.
 */
export function suspendGame(world: UserWorld, env: Env, gameId: string, resumeDate: LocalDate | null, now: Date): SeriesDto {
  const game = findGame(world, gameId);
  const quote = suspensionQuote(world, gameId, now);
  if (!quote.ok) {
    const code: ErrorCode =
      quote.reason === 'NO_ALLOWANCE' ? 'NO_ALLOWANCE' : quote.reason === 'NO_DECISION' ? 'GAME_FINAL' : 'NOT_ELIGIBLE';
    fail(409, code, 'This game can’t be suspended.', quote.reason ?? undefined);
  }
  if (quote.resumeDates.length > 0) {
    if (resumeDate === null || !quote.resumeDates.includes(resumeDate)) {
      fail(409, 'INVALID_MAKEUP_DATE', 'Pick one of the days it can resume on.');
    }
  } else if (resumeDate !== null) {
    fail(409, 'INVALID_MAKEUP_DATE', 'No days are left in the series; it ends as a no-decision.');
  }
  const today = todayOf(world, now);
  const allowance = availableRainouts(world, today)[0] ?? fail(409, 'NO_ALLOWANCE', 'No Rainouts left.');
  allowance.usedGameId = game.id;
  allowance.usedAt = iso(now);
  const wasFinal = game.status === 'final';

  if (resumeDate !== null) {
    if (wasFinal) undoFinalEffects(world, game);
    game.suspended = true;
    game.playedDate = resumeDate;
    game.slot = 2;
    game.status = game.lockedAt ? 'live' : 'scheduled';
    game.runs = 0;
    game.tasksDone = 0;
    game.missedRequired = 0;
    game.result = null;
    game.resultDetail = null;
    game.rallyDeadline = null;
    game.finalizedAt = null;
  } else {
    if (!wasFinal) {
      const ev = evaluate(world, game);
      game.runs = ev.runs;
      game.tasksDone = ev.tasksDone;
      game.missedRequired = ev.missedRequired;
      game.finalizedAt = iso(now);
    }
    game.status = 'final';
    game.result = null;
    game.resultDetail = 'suspended';
    game.rallyDeadline = null;
    // A missed one-off must-hit still carries over from a no-decision (§4a).
    if (!wasFinal) applyFinalEffects(world, env, game, now);
  }
  return toSeriesDto(world, seriesById(world, game.seriesId));
}

// ── Pinch hitters ────────────────────────────────────────────────────────────

/** POST /games/:id/pinch-hitters: a new must-hit (or a promoted bench task) until the game is final. */
export function pinchHitter(world: UserWorld, env: Env, gameId: string, taskId: string, now: Date, required = true): GameDto {
  const game = findGame(world, gameId);
  // Adding to the off day plays it after all: everything added there is a must-hit.
  if (game.resultDetail === 'off') {
    playOffDay(world, game, now);
    required = true;
  }
  assertNotFinal(game);
  assertBeforeMidnight(world, game, now);
  if (!game.lineupBuiltAt || !game.snapshot) {
    fail(409, 'NOT_ELIGIBLE', 'Open the week’s lineup card to build this game first.', 'NOT_BUILT');
  }
  const task = findTask(world, taskId);
  if (task.status !== 'active') fail(409, 'CONFLICT', 'Only active tasks can pinch hit.', 'TASK_NOT_ACTIVE');
  const existing = game.entries.find((e) => e.taskId === taskId);
  if (existing?.role === 'lineup' && existing.required) {
    fail(409, 'CONFLICT', 'That task is already a must-hit in this game.', 'ALREADY_REQUIRED');
  }
  if (existing?.role === 'subbed_out') {
    fail(409, 'CONFLICT', 'A task that was subbed out cannot come back in this game.', 'SUBBED_OUT');
  }
  if (!required) {
    // A regular (non-must-hit) add is only for a later day.
    if (compareDates(game.playedDate, todayOf(world, now)) <= 0) {
      fail(409, 'NOT_ELIGIBLE', 'A task added to today’s game is always a must-hit.', 'TODAY_MUST_HIT');
    }
    if (existing?.role === 'lineup') fail(409, 'CONFLICT', 'That task is already in this lineup.', 'ALREADY_IN_LINEUP');
  }
  if (required && existing?.role !== 'lineup' && isWeekLocked(world, game, now) && pinchHitThreshold(game.snapshot.threshold, task.points) > LIMITS.thresholdMax) {
    fail(409, 'CONFLICT', 'Runs to win would go past the limit.', 'THRESHOLD_MAX');
  }
  addPinchHit(world, env, game, task, now, false, required);
  return toGameDto(world, game, now);
}

// ── The weekly lineup card ───────────────────────────────────────────────────

export function listWeeks(world: UserWorld, now: Date): { weeks: WeekSummaryDto[] } {
  const today = todayOf(world, now);
  const position = calendarPosition(world.user, today);
  return {
    weeks: plannableWeeks(world.user, today).map((startDate) => {
      const series = world.series.find((s) => s.startDate === startDate);
      return {
        startDate,
        label:
          position.phase === 'preseason'
            ? 'opening'
            : position.phase === 'season' && position.seriesStart === startDate
              ? 'current'
              : 'next',
        locked: series ? weekLock(world, series.id, now) !== null : false,
      };
    }),
  };
}

/** GET /weeks/:startDate: the week's card. Opening it builds every lineup of the week. */
export function getWeek(world: UserWorld, env: Env, startDate: LocalDate, now: Date): WeekDto {
  const today = todayOf(world, now);
  if (!plannableWeeks(world.user, today).includes(startDate)) {
    fail(404, 'NOT_FOUND', 'That week’s lineup card isn’t open.');
  }
  const position = weekPosition(world.user, startDate) ?? fail(404, 'NOT_FOUND', 'That week has no games.');
  ensureSeason(world, env, position.seasonNumber);
  const series = ensureSeries(world, env, position.seasonNumber, position.seriesNumber, position.seriesStart, now);
  for (const game of gamesOfSeries(world, series.id)) {
    if (!game.lineupBuiltAt && game.status !== 'final') buildGameLineup(world, env, game, now);
  }
  const lock = weekLock(world, series.id, now);
  return {
    startDate: series.startDate,
    endDate: addDays(series.startDate, SERIES_LENGTH - 1),
    lockedAt: lock ? iso(lock) : null,
    locked: lock !== null,
    series: toSeriesDto(world, series),
    games: gamesOfSeries(world, series.id)
      .sort(chronological)
      .map((g) => toGameDto(world, g, now)),
  };
}

// ── Rally Cap ────────────────────────────────────────────────────────────────

function seasonWinStreakBefore(world: UserWorld, game: GameRow): number {
  const season = seasonNumberOfGame(world, game);
  const results = seasonGames(world, season)
    .filter((g) => g.status === 'final' && g.id !== game.id && chronological(g, game) < 0)
    .sort(chronological)
    .flatMap((g) => (g.result ? [g.result] : []));
  return currentWinStreak(results);
}

export function rallyQuote(world: UserWorld, gameId: string, now: Date): RallyQuoteDto {
  const game = findGame(world, gameId);
  const today = todayOf(world, now);
  const inSeason = calendarPosition(world.user, today).phase === 'season';
  const seriesGameIds = new Set(gamesOfSeries(world, game.seriesId).map((g) => g.id));
  const tokensAvailable = availableRallyTokens(world, today).length;
  const eligibility = rallyEligibility({
    inSeason,
    gameStatus: game.status,
    result: game.result,
    missedRequired: game.missedRequired,
    rallyDeadline: game.rallyDeadline ? new Date(game.rallyDeadline) : null,
    now,
    alreadyRolled: world.rallyRolls.some((r) => r.gameId === game.id),
    seriesRallyUsed: world.rallyRolls.some((r) => seriesGameIds.has(r.gameId)),
    tokensAvailable,
  });
  const streak = seasonWinStreakBefore(world, game);
  let odds: RallyQuoteDto['odds'] = null;
  if (eligibility.eligible) {
    const rules = rulesOf(world, game);
    odds = rallyOdds({
      seasonWinStreak: streak,
      runs: game.runs,
      threshold: rules.threshold,
      tasksDone: game.tasksDone,
      minTasks: rules.minTasks,
      missedRequired: game.missedRequired,
      partialOnMissed: evaluate(world, game).partialOnMissed,
      otherCapsHeld: Math.max(0, tokensAvailable - 1),
    });
  }
  return {
    eligible: eligibility.eligible,
    reason: eligibility.eligible ? null : eligibility.reason,
    odds,
    deadline: game.rallyDeadline,
    tokensAvailable,
    seasonWinStreak: streak,
  };
}

export function rollRally(
  world: UserWorld,
  env: Env,
  gameId: string,
  idempotencyKey: string | null,
  now: Date,
  forcedRoll?: number,
): RallyRollRow {
  const game = findGame(world, gameId);
  const existing = world.rallyRolls.find((r) => r.gameId === game.id);
  if (existing) return existing;
  const quote = rallyQuote(world, gameId, now);
  if (!quote.eligible || !quote.odds) {
    const code: ErrorCode =
      quote.reason === 'NO_TOKEN' ? 'NO_ALLOWANCE' : quote.reason === 'OUT_OF_SEASON' ? 'OUT_OF_SEASON' : 'NOT_ELIGIBLE';
    fail(409, code, 'This game can’t be rallied.', quote.reason ?? undefined);
  }
  const token =
    availableRallyTokens(world, todayOf(world, now))[0] ?? fail(409, 'NO_ALLOWANCE', 'No Rally Caps left this month.');
  const roll = forcedRoll ?? env.roll();
  const hit = isRallyHit(roll, quote.odds.pct);
  token.usedGameId = game.id;
  token.usedAt = iso(now);
  const row: RallyRollRow = {
    id: env.ids(),
    gameId: game.id,
    tokenId: token.id,
    oddsPct: quote.odds.pct,
    breakdown: quote.odds,
    roll,
    hit,
    createdAt: iso(now),
    idempotencyKey,
  };
  world.rallyRolls.push(row);
  if (hit) {
    game.result = 'W';
    game.resultDetail = 'rally';
  }
  return row;
}

// ── Roster ───────────────────────────────────────────────────────────────────

export function createTask(
  world: UserWorld,
  env: Env,
  body: { name: string; notes?: string | null; points: number; kind?: TaskKind },
  now: Date,
): TaskDto {
  const task: TaskRow = {
    id: env.ids(),
    name: body.name,
    notes: body.notes ?? null,
    points: body.points,
    status: 'active',
    kind: body.kind ?? 'recurring',
    carryover: false,
    carryoverDate: null,
    ilStartedOn: null,
    ilMinUntil: null,
    createdAt: iso(now),
  };
  world.tasks.push(task);
  return toTaskDto(world, task, now);
}

export function updateTask(
  world: UserWorld,
  taskId: string,
  body: { name?: string; notes?: string | null; points?: number; kind?: TaskKind },
  now: Date,
): TaskDto {
  const task = findTask(world, taskId);
  if (body.name !== undefined) task.name = body.name;
  if (body.notes !== undefined) task.notes = body.notes;
  if (body.points !== undefined) task.points = body.points;
  if (body.kind !== undefined) {
    task.kind = body.kind;
    if (body.kind === 'recurring') {
      task.carryover = false;
      task.carryoverDate = null;
    }
  }
  const { planning, locked } = gamesByLock(world, now);
  for (const game of [...planning, ...locked]) snapshotNames(world, game);
  if (body.points !== undefined) {
    // Only days whose week hasn't started take the new runs.
    for (const game of planning) {
      for (const e of game.entries) if (e.taskId === task.id) e.points = task.points;
      // Runs to win follows the planned lineup's runs.
      if (game.snapshot) game.snapshot.threshold = plannedThreshold(game);
    }
  }
  return toTaskDto(world, task, now);
}

export function retireTask(world: UserWorld, taskId: string, now: Date): TaskDto {
  const task = findTask(world, taskId);
  if (task.status === 'retired') return toTaskDto(world, task, now);
  task.status = 'retired';
  task.deletedAt = iso(now);
  task.carryover = false;
  task.carryoverDate = null;
  task.ilStartedOn = null;
  task.ilMinUntil = null;
  for (const game of world.games) game.ilHolds = game.ilHolds.filter((h) => h.taskId !== taskId);
  // Days in a week already under way keep it through that week; the rest drop it.
  for (const game of gamesByLock(world, now).planning) {
    game.entries = game.entries.filter((e) => e.taskId !== taskId);
    renumber(game);
    // Still being planned, so runs to win follows the smaller lineup.
    if (game.snapshot) game.snapshot.threshold = plannedThreshold(game);
  }
  return toTaskDto(world, task, now);
}

/** Undo a delete while the task is still in a week under way. */
export function restoreTask(world: UserWorld, taskId: string, now: Date): TaskDto {
  const task = findTask(world, taskId);
  if (task.status !== 'retired' || !task.deletedAt || !lockedAppearance(world, taskId, now)) {
    fail(409, 'NOT_ELIGIBLE', 'Only a deleted task that is still in this week’s lineups can be brought back.', 'NOT_QUEUED');
  }
  task.status = 'active';
  task.deletedAt = null;
  return toTaskDto(world, task, now);
}

export function placeOnInjuredList(world: UserWorld, taskId: string, now: Date): TaskDto {
  const task = findTask(world, taskId);
  if (task.status === 'retired') fail(409, 'NOT_ELIGIBLE', 'Retired tasks can’t go on the IL.', 'RETIRED');
  if (task.status === 'injured') return toTaskDto(world, task, now);
  const today = todayOf(world, now);
  // Today's game keeps it once that game (or its week) has had first pitch.
  const playsToday = world.games.some(
    (g) =>
      g.playedDate === today &&
      g.status !== 'final' &&
      (g.lockedAt !== null || weekLock(world, g.seriesId, now) !== null) &&
      g.entries.some((e) => e.taskId === taskId && e.role !== 'subbed_out'),
  );
  const start = ilStartDate(today, playsToday);
  task.status = 'injured';
  task.ilStartedOn = start;
  task.ilMinUntil = ilMinUntil(world.user, start);
  // From the stint's start, its unfinished entries leave every built game, held for its
  // return. Runs to win never changes: the IL only changes who clears the bar.
  for (const game of world.games) {
    if (game.status === 'final' || !game.lineupBuiltAt || compareDates(game.playedDate, start) < 0) continue;
    const leaving = game.entries.filter((e) => e.taskId === taskId && e.role !== 'subbed_out' && !e.completedClientAt);
    if (leaving.length === 0) continue;
    for (const e of leaving) {
      const role = e.role === 'bench' ? 'bench' : 'lineup';
      game.ilHolds.push({ taskId, taskName: e.taskName, points: e.points, required: e.required, role, position: e.position });
    }
    game.entries = game.entries.filter((e) => !leaving.includes(e));
    renumber(game);
  }
  return toTaskDto(world, task, now);
}

/**
 * Activation puts the task back in every spot its stint vacated from tomorrow on (or
 * everywhere, when cancelling a stint that hasn't started) and drops the rest.
 */
export function activateFromInjuredList(world: UserWorld, env: Env, taskId: string, now: Date): TaskDto {
  const task = findTask(world, taskId);
  if (task.status !== 'injured' || !task.ilStartedOn) fail(409, 'CONFLICT', 'That task isn’t on the Injured List.', 'NOT_INJURED');
  const today = todayOf(world, now);
  const notStartedYet = compareDates(today, task.ilStartedOn) < 0;
  if (!notStartedYet && task.ilMinUntil && compareDates(today, task.ilMinUntil) < 0) {
    fail(409, 'IL_MINIMUM', `The Injured List has a ${IL_MIN_DAYS}-day minimum.`, 'MINIMUM_STINT');
  }
  const from = ilReturnDate(today, task.ilStartedOn);
  task.status = 'active';
  task.ilStartedOn = null;
  task.ilMinUntil = null;
  for (const game of world.games) {
    const hold = game.ilHolds.find((h) => h.taskId === taskId);
    if (!hold) continue;
    game.ilHolds = game.ilHolds.filter((h) => h.taskId !== taskId);
    if (game.status === 'final' || !game.lineupBuiltAt || compareDates(game.playedDate, from) < 0) continue;
    restoreHold(env, game, task, hold);
  }
  return toTaskDto(world, task, now);
}

export function putStarter(world: UserWorld, day: Weekday, body: StarterPutDto): StarterDto {
  for (const slot of [...body.lineup, ...body.bench]) {
    const task = world.tasks.find((t) => t.id === slot.taskId);
    if (!task || task.status === 'retired') fail(400, 'VALIDATION_FAILED', 'Unknown or retired task in the starter.');
  }
  const starter = starterFor(world, day);
  starter.name = body.name;
  starter.minTasks = null;
  starter.lockTime = body.lockTime;
  starter.lineup = body.lineup.map((s) => ({ taskId: s.taskId, position: s.position, required: s.required }));
  starter.bench = body.bench.map((s) => ({ taskId: s.taskId, position: s.position }));
  starter.threshold = starterThreshold(world, starter);
  return toStarterDto(world, starter);
}

export function updateSeasonGoal(world: UserWorld, seasonId: string, winGoal: number, now: Date): SeasonDto {
  const season = world.seasons.find((s) => s.id === seasonId) ?? fail(404, 'NOT_FOUND', 'Season not found.');
  const dto = toSeasonDto(world, season, now);
  const total = gamesInSeason(world.user, season.number);
  if (winGoal > total) fail(400, 'VALIDATION_FAILED', `This season has ${total} games.`);
  const pos = calendarPosition(world.user, todayOf(world, now));
  // A Head Start counts as "hasn't started": the goal stays open until Opening Day.
  const headStart = pos.phase === 'season' && pos.seriesNumber === HEAD_START_SERIES && season.number === pos.seasonNumber;
  if (!headStart) {
    if (pos.phase === 'season') fail(409, 'OUT_OF_SEASON', 'Set the goal in Spring Training or Review Week.');
    if (dto.status !== 'upcoming') fail(409, 'NOT_ELIGIBLE', 'Only an upcoming season’s goal can be set.', 'NOT_UPCOMING');
  }
  season.winGoal = winGoal;
  return toSeasonDto(world, season, now);
}

/**
 * POST /me/head-start: play from today instead of waiting for Opening Day. The days left
 * this week become real games that count toward Season 1, not scored as a series.
 */
export function startHeadStart(world: UserWorld, env: Env, now: Date): MeDto {
  const today = todayOf(world, now);
  if (calendarPosition(world.user, today).phase !== 'preseason') {
    fail(409, 'NOT_ELIGIBLE', 'You can only start early during Spring Training, before Opening Day.', 'NOT_PRESEASON');
  }
  world.user.headStartFrom = today;
  const season = ensureSeason(world, env, 1);
  season.startDate = seasonWindow(world.user, 1).start;
  // Today is now a game day: build its game.
  runDay(world, env, today, now);
  return toMeDto(world, now);
}

/**
 * POST /me/next-season: seasons never start on their own (GAME_DESIGN §5). Opening Day is
 * the first Monday after Review Week (or the coming Monday if that's passed); after Review
 * Week, `headStart` plays from today.
 */
export function startNextSeason(world: UserWorld, env: Env, headStart: boolean, now: Date): MeDto {
  const today = todayOf(world, now);
  const pos = calendarPosition(world.user, today);
  const next = nextSeasonStartFor(world.user, today, headStart);
  if (!next) {
    if (pos.phase !== 'offseason') fail(409, 'NOT_ELIGIBLE', 'You can start the next season once this one is over.', 'SEASON_IN_PROGRESS');
    if (headStart) fail(409, 'NOT_ELIGIBLE', 'A Head Start can begin once Review Week is over, before Opening Day.', 'REVIEW_WEEK');
    fail(409, 'NOT_ELIGIBLE', 'The next season is already set to start.', 'ALREADY_SCHEDULED');
  }
  world.user.seasonStarts = [...(world.user.seasonStarts ?? []).slice(0, next.seasonNumber - 2), next.start];
  const season = ensureSeason(world, env, next.seasonNumber);
  const w = seasonWindow(world.user, next.seasonNumber);
  season.startDate = w.start;
  season.playEndDate = w.playEnd;
  season.offseasonEndDate = w.offseasonEnd;
  // Today may now be a game day (a Head Start, or a Monday): build its game.
  runDay(world, env, today, now);
  return toMeDto(world, now);
}

export function seasonById(world: UserWorld, seasonId: string): SeasonRow {
  return world.seasons.find((s) => s.id === seasonId) ?? fail(404, 'NOT_FOUND', 'Season not found.');
}

export function seriesDtoById(world: UserWorld, seriesId: string): SeriesDto {
  return toSeriesDto(world, seriesById(world, seriesId));
}
