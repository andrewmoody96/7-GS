// Server state with TanStack Query. Check-offs are optimistic; in http mode they fall
// back to the offline queue when the network is down (DATA_MODEL §9).

import type {
  GameDto,
  LineupPatchDto,
  MeDto,
  MePatchDto,
  ReviewRequestDto,
  StarterPutDto,
  TaskUpdateDto,
  TodayDto,
} from '@7gs/contracts';
import type { PushSubscriptionDto, ReminderPrefsDto } from '@7gs/contracts';
import {
  QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { addDays, headStartGames, localDateOf, weekday, type LocalDate, type TaskKind } from '@7gs/rules';
import { useTimeZone } from './hooks';
import { useCallback } from 'react';
import { isApiError, isRetryable } from '../api/client';
import { overlayQueue, type NewQueuedOp } from '../api/offlineQueue';
import { useApi, useCheckoffQueue, useQueuedOps } from './context';
import { errorMessage } from './errors';
import { useNotify } from './toast';
import { formatDateLong, formatMonthDay, weekdayLong, weekdayShort } from '../lib/format';
import { vocab } from '../vocab';

export const qk = {
  me: ['me'] as const,
  calendar: ['calendar'] as const,
  today: ['today'] as const,
  currentSeries: ['series', 'current'] as const,
  series: (id: string) => ['series', id] as const,
  tasks: ['tasks'] as const,
  starters: ['starters'] as const,
  currentSeason: ['season', 'current'] as const,
  game: (id: string) => ['game', id] as const,
  rally: (id: string) => ['rally', id] as const,
  rainout: (id: string) => ['rainout', id] as const,
  suspension: (id: string) => ['suspension', id] as const,
  weeks: ['weeks'] as const,
  week: (startDate: string) => ['week', startDate] as const,
  achievements: ['achievements'] as const,
};

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Let the service worker's cached responses answer while offline.
        networkMode: 'offlineFirst',
        staleTime: 15_000,
        retry: (count, error) => isRetryable(error) && count < 2,
      },
      // Mutations must run offline so check-offs can be queued instead of paused.
      mutations: { networkMode: 'always', retry: false },
    },
  });
}

// ── Reads ────────────────────────────────────────────────────────────────────

const ME_CACHE_KEY = '7gs.me';

function cachedMe(): MeDto | undefined {
  try {
    const raw = window.localStorage.getItem(ME_CACHE_KEY);
    return raw ? (JSON.parse(raw) as MeDto) : undefined;
  } catch {
    return undefined;
  }
}

export function forgetCachedMe(): void {
  try {
    window.localStorage.removeItem(ME_CACHE_KEY);
  } catch {
    // ignore
  }
}

/** Every account, for the admin page (ADMIN_EMAILS only). */
export function useAdminAccountsQuery() {
  const api = useApi();
  // A locked or password-less admin is a normal state here (an unlock form), not something to retry.
  return useQuery({ queryKey: ['admin', 'accounts'], queryFn: async () => (await api.call('listAccounts')).accounts, retry: false });
}

export function useMeQuery() {
  const api = useApi();
  return useQuery({
    queryKey: qk.me,
    queryFn: async () => {
      const me = await api.call('getMe');
      if (api.mode === 'http') {
        try {
          window.localStorage.setItem(ME_CACHE_KEY, JSON.stringify(me));
        } catch {
          // ignore
        }
      }
      return me;
    },
    // In http mode a cached profile lets the app open offline.
    initialData: api.mode === 'http' ? cachedMe : undefined,
    initialDataUpdatedAt: 0,
  });
}

export function useTodayQuery() {
  const api = useApi();
  const queued = useQueuedOps();
  const select = useCallback((data: TodayDto) => overlayQueue(data, queued), [queued]);
  return useQuery({ queryKey: qk.today, queryFn: () => api.call('getToday'), select });
}

export function useCurrentSeriesQuery() {
  const api = useApi();
  return useQuery({ queryKey: qk.currentSeries, queryFn: () => api.call('getCurrentSeries') });
}

export function useSeriesQuery(seriesId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: qk.series(seriesId ?? 'none'),
    queryFn: () => api.call('getSeries', { params: { seriesId: seriesId ?? '' } }),
    enabled: seriesId !== null,
  });
}

// ── Reminders ──

export function useRemindersQuery() {
  const api = useApi();
  return useQuery({ queryKey: ['reminders'], queryFn: () => api.call('getReminders') });
}

export function useUpdateReminders() {
  const api = useApi();
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: (body: Partial<ReminderPrefsDto>) => api.call('updateReminders', { body }),
    onSuccess: (settings) => qc.setQueryData(['reminders'], settings),
    onError: (error) => notify(errorMessage(error), 'error'),
  });
}

/** Save or drop this device's subscription on the server. */
export function useReminderDevice() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { subscribe: PushSubscriptionDto } | { unsubscribe: string }) =>
      'subscribe' in v
        ? api.call('subscribePush', { body: v.subscribe })
        : api.call('unsubscribePush', { body: { endpoint: v.unsubscribe } }),
    onSuccess: (settings) => qc.setQueryData(['reminders'], settings),
  });
}

export function useSendTestReminder() {
  const api = useApi();
  const notify = useNotify();
  return useMutation({
    mutationFn: () => api.call('sendTestReminder'),
    onSuccess: ({ devices, email }) => {
      if (devices === 0 && !email) notify('Nothing to send to yet: turn reminders on for this device first.', 'error');
      else notify(devices > 0 ? (email ? 'Test sent here and to your email.' : 'Test sent.') : 'Test sent to your email.', 'success');
    },
    onError: (error) => notify(errorMessage(error), 'error'),
  });
}

// ── History and career ──

export function useSeasonsQuery() {
  const api = useApi();
  return useQuery({ queryKey: ['seasons'], queryFn: async () => (await api.call('listSeasons')).seasons });
}

export function useSeasonSeriesQuery(seasonId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: ['seasons', seasonId ?? 'none', 'series'],
    queryFn: async () => (await api.call('listSeasonSeries', { params: { seasonId: seasonId ?? '' } })).series,
    enabled: seasonId !== null,
  });
}

/** Badge stats (rules ACHIEVEMENTS judges them). Refreshed with the game day. */
export function useAchievementsQuery() {
  const api = useApi();
  return useQuery({ queryKey: qk.achievements, queryFn: () => api.call('getAchievements') });
}

/** A season's standings (two leagues of three divisions), refreshed with the game day. */
export function useStandingsQuery(seasonId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: ['standings', seasonId],
    queryFn: () => api.call('getStandings', { params: { seasonId: seasonId! } }),
    enabled: seasonId !== null,
  });
}

/** A 2.0 season's bracket (404 for a 1.x season), refreshed with the game day. */
export function useBracketQuery(seasonId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: ['standings', seasonId, 'bracket'],
    queryFn: () => api.call('getBracket', { params: { seasonId: seasonId! } }),
    enabled: seasonId !== null,
  });
}

export function useCareerQuery() {
  const api = useApi();
  return useQuery({ queryKey: ['career'], queryFn: () => api.call('getCareer') });
}

export function useTasksQuery() {
  const api = useApi();
  return useQuery({ queryKey: qk.tasks, queryFn: async () => (await api.call('listTasks')).tasks });
}

export function useStartersQuery() {
  const api = useApi();
  return useQuery({ queryKey: qk.starters, queryFn: async () => (await api.call('listStarters')).starters });
}

export function useCurrentSeasonQuery() {
  const api = useApi();
  return useQuery({ queryKey: qk.currentSeason, queryFn: () => api.call('getCurrentSeason') });
}

export function useCalendarQuery() {
  const api = useApi();
  return useQuery({ queryKey: qk.calendar, queryFn: () => api.call('getCalendar') });
}

export function useGameQuery(gameId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: qk.game(gameId ?? 'none'),
    queryFn: () => api.call('getGame', { params: { gameId: gameId ?? '' } }),
    enabled: gameId !== null,
  });
}

export function useRallyQuoteQuery(gameId: string | null, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: qk.rally(gameId ?? 'none'),
    queryFn: () => api.call('getRallyQuote', { params: { gameId: gameId ?? '' } }),
    enabled: enabled && gameId !== null,
    staleTime: 60_000,
  });
}

export function useRainoutQuoteQuery(gameId: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: qk.rainout(gameId ?? 'none'),
    queryFn: () => api.call('getRainoutQuote', { params: { gameId: gameId ?? '' } }),
    enabled: gameId !== null,
    staleTime: 0,
  });
}

export function useSuspensionQuoteQuery(gameId: string | null, enabled = true) {
  const api = useApi();
  return useQuery({
    queryKey: qk.suspension(gameId ?? 'none'),
    queryFn: () => api.call('getSuspensionQuote', { params: { gameId: gameId ?? '' } }),
    enabled: enabled && gameId !== null,
    staleTime: 0,
  });
}

export function useWeeksQuery() {
  const api = useApi();
  return useQuery({ queryKey: qk.weeks, queryFn: async () => (await api.call('listWeeks')).weeks });
}

/** The weekly lineup card. Opening it builds the week's lineups (GAME_DESIGN §4a). */
export function useWeekQuery(startDate: string | null) {
  const api = useApi();
  return useQuery({
    queryKey: qk.week(startDate ?? 'none'),
    queryFn: () => api.call('getWeek', { params: { startDate: startDate ?? '' } }),
    enabled: startDate !== null,
  });
}

// ── Cache helpers ────────────────────────────────────────────────────────────

function patchTodayGame(qc: QueryClient, gameId: string, update: (game: GameDto) => GameDto): void {
  qc.setQueryData<TodayDto>(qk.today, (old) =>
    old ? { ...old, games: old.games.map((g) => (g.id === gameId ? update(g) : g)) } : old,
  );
}

export function putTodayGame(qc: QueryClient, game: GameDto): void {
  patchTodayGame(qc, game.id, () => game);
  qc.setQueryData(qk.game(game.id), game);
}

function invalidate(qc: QueryClient, ...keys: QueryKey[]): void {
  for (const queryKey of keys) void qc.invalidateQueries({ queryKey });
}

/** Everything a game-day change can ripple into. */
export function invalidateGameDay(qc: QueryClient): void {
  invalidate(qc, qk.today, ['series'], qk.currentSeason, qk.me, ['game'], ['week'], qk.weeks, ['suspension'], ['rally'], qk.achievements, ['standings'], ['career']);
}

// ── Check-offs (optimistic, offline-capable) ─────────────────────────────────

const CHECKOFF_KEY = ['checkoff'] as const;

type EntryAction =
  | { kind: 'complete'; gameId: string; entryId: string; clientAt: string }
  | { kind: 'uncomplete'; gameId: string; entryId: string; clientAt: string }
  | { kind: 'partial'; gameId: string; entryId: string; clientAt: string; partial: boolean };

function applyAction(game: GameDto, action: EntryAction): GameDto {
  const entries = game.entries.map((e) => {
    if (e.id !== action.entryId) return e;
    if (action.kind === 'complete') return { ...e, completedAt: e.completedAt ?? action.clientAt };
    if (action.kind === 'uncomplete') return { ...e, completedAt: null };
    return { ...e, partial: action.partial };
  });
  const lockedAt = action.kind === 'complete' ? (game.lockedAt ?? action.clientAt) : game.lockedAt;
  return { ...game, entries, lockedAt, status: lockedAt && game.status === 'scheduled' ? 'live' : game.status };
}

/** Check-off, undo, and warning-track changes share one optimistic pipeline. */
export function useEntryAction() {
  const api = useApi();
  const queue = useCheckoffQueue();
  const qc = useQueryClient();
  const notify = useNotify();

  return useMutation({
    mutationKey: CHECKOFF_KEY,
    mutationFn: async (action: EntryAction): Promise<GameDto | null> => {
      const enqueue = () => {
        queue.enqueue(action as NewQueuedOp);
        return null;
      };
      const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
      // Keep order: once anything is queued, later actions queue behind it.
      if (api.mode === 'http' && (offline || queue.size > 0)) return enqueue();
      try {
        const params = { gameId: action.gameId, entryId: action.entryId };
        if (action.kind === 'complete') {
          return await api.call('completeEntry', { params, body: { clientAt: action.clientAt } });
        }
        if (action.kind === 'uncomplete') return await api.call('uncompleteEntry', { params, body: { clientAt: action.clientAt } });
        return await api.call('patchEntry', { params, body: { partial: action.partial, clientAt: action.clientAt } });
      } catch (error) {
        if (api.mode === 'http' && isApiError(error) && error.isNetwork) return enqueue();
        throw error;
      }
    },
    onMutate: async (action) => {
      await qc.cancelQueries({ queryKey: qk.today });
      const previous = qc.getQueryData<TodayDto>(qk.today);
      patchTodayGame(qc, action.gameId, (g) => applyAction(g, action));
      return { previous };
    },
    onError: (error, _action, context) => {
      if (context?.previous) qc.setQueryData(qk.today, context.previous);
      notify(errorMessage(error), 'error');
      if (isApiError(error) && (error.code === 'STALE_CHECKOFF' || error.code === 'GAME_FINAL')) {
        invalidateGameDay(qc);
      }
    },
    onSuccess: (game) => {
      // Only the last in-flight check-off may overwrite the optimistic cache.
      if (game && qc.isMutating({ mutationKey: CHECKOFF_KEY }) <= 1) putTodayGame(qc, game);
    },
    onSettled: () => {
      if (qc.isMutating({ mutationKey: CHECKOFF_KEY }) <= 1) invalidate(qc, ['series'], qk.currentSeason);
    },
  });
}

// ── Game-day mutations ───────────────────────────────────────────────────────

function useGameMutation<V>(fn: (vars: V) => Promise<GameDto>, success?: string) {
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: fn,
    onSuccess: (game) => {
      putTodayGame(qc, game);
      invalidateGameDay(qc);
      if (success) notify(success, 'success');
    },
    onError: (error) => notify(errorMessage(error), 'error'),
  });
}

export function usePatchLineup() {
  const api = useApi();
  return useGameMutation((v: { gameId: string; patch: LineupPatchDto }) =>
    api.call('patchLineup', { params: { gameId: v.gameId }, body: v.patch }),
  );
}

export function useLockGame() {
  const api = useApi();
  return useGameMutation((gameId: string) => api.call('lockGame', { params: { gameId } }));
}

export function useSubstitute() {
  const api = useApi();
  return useGameMutation((v: { gameId: string; outEntryId: string; inEntryId: string }) =>
    api.call('substitute', { params: { gameId: v.gameId }, body: { outEntryId: v.outEntryId, inEntryId: v.inEntryId } }),
  );
}

/**
 * Add a task to a game (or promote a bench task); runs to win rises by its runs. A
 * must-hit unless `required` is false, which the server only allows for a later day.
 */
export function useAddPinchHitter() {
  const api = useApi();
  return useGameMutation((v: { gameId: string; taskId: string; required?: boolean }) =>
    api.call('addPinchHitter', { params: { gameId: v.gameId }, body: { taskId: v.taskId, required: v.required ?? true } }),
  );
}

export function useSuspendGame() {
  const api = useApi();
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: (v: { gameId: string; resumeDate: string | null }) =>
      api.call('suspendGame', { params: { gameId: v.gameId }, body: { resumeDate: v.resumeDate } }),
    onSuccess: (series) => {
      qc.setQueryData(qk.currentSeries, series);
      invalidateGameDay(qc);
      invalidate(qc, ['rainout'], qk.tasks);
    },
    onError: (error) => notify(errorMessage(error), 'error'),
  });
}

export function useAddToBench() {
  const api = useApi();
  return useGameMutation((v: { gameId: string; taskId: string }) =>
    api.call('addToBench', { params: { gameId: v.gameId }, body: { taskId: v.taskId } }),
  );
}

export function useCallRainout() {
  const api = useApi();
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: (v: { gameId: string; makeupDate: string }) =>
      api.call('callRainout', { params: { gameId: v.gameId }, body: { makeupDate: v.makeupDate } }),
    onSuccess: (series) => {
      qc.setQueryData(qk.currentSeries, series);
      invalidateGameDay(qc);
      invalidate(qc, ['rainout']);
    },
    onError: (error) => notify(errorMessage(error), 'error'),
  });
}

/** Rolls once per game; the key survives retries so a flaky network can't double-roll. */
export function useRollRally() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (gameId: string) => {
      const storageKey = `7gs.rally-key.${gameId}`;
      let key: string | null = null;
      try {
        key = window.sessionStorage.getItem(storageKey);
      } catch {
        key = null;
      }
      if (!key) {
        key = globalThis.crypto.randomUUID();
        try {
          window.sessionStorage.setItem(storageKey, key);
        } catch {
          // ignore
        }
      }
      return api.call('rollRally', { params: { gameId }, headers: { 'Idempotency-Key': key } });
    },
    onSuccess: (result) => {
      qc.setQueryData(qk.game(result.game.id), result.game);
      invalidateGameDay(qc);
      invalidate(qc, ['rally']);
    },
  });
}

// ── Roster, starters, season, profile ────────────────────────────────────────

function useRosterMutation<V, R>(fn: (vars: V) => Promise<R>, success?: (result: R) => string) {
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: fn,
    onSuccess: (result) => {
      invalidate(qc, qk.tasks, qk.starters, qk.today, ['week'], ['series']);
      if (success) notify(success(result), 'success');
    },
    onError: (error) => notify(errorMessage(error), 'error'),
  });
}

export function useCreateTask() {
  const api = useApi();
  return useRosterMutation(
    (body: { name: string; points: number; notes?: string | null; kind?: TaskKind }) => api.call('createTask', { body }),
    (task) => `Task added: ${task.name}.`,
  );
}

export function useUpdateTask() {
  const api = useApi();
  return useRosterMutation((v: { taskId: string; body: TaskUpdateDto }) =>
    api.call('updateTask', { params: { taskId: v.taskId }, body: v.body }),
  );
}

/** Delete a task. One still in a week under way stays there through that week. */
export function useRetireTask() {
  const api = useApi();
  return useRosterMutation(
    (taskId: string) => api.call('retireTask', { params: { taskId } }),
    (task) =>
      task.lockedThrough
        ? `${task.name} deleted. It stays in this week’s lineups through ${weekdayLong(task.lockedThrough)}.`
        : `${task.name} deleted.`,
  );
}

/** Undo a delete while the task is still in a week under way. */
export function useRestoreTask() {
  const api = useApi();
  return useRosterMutation(
    (taskId: string) => api.call('restoreTask', { params: { taskId } }),
    (task) => `${task.name} is back on your task list and in your ${vocab.flavor.rotation}.`,
  );
}

export function usePlaceOnInjuredList() {
  const api = useApi();
  const timeZone = useTimeZone();
  return useRosterMutation(
    (taskId: string) => api.call('placeOnInjuredList', { params: { taskId } }),
    ({ task }) => {
      const today = localDateOf(api.now(), timeZone);
      const from = task.ilStartedOn;
      const when = !from ? '' : from === today ? ' from today' : from === addDays(today, 1) ? ' from tomorrow' : ` from ${weekdayShort(from)}`;
      return `${task.name} sits out${when}. Its lineup spots are held and ${vocab.terms.threshold.toLowerCase()} stays put.`;
    },
  );
}

export function useActivateFromInjuredList() {
  const api = useApi();
  return useRosterMutation(
    (taskId: string) => api.call('activateFromInjuredList', { params: { taskId } }),
    ({ task }) => `${task.name} is back from the ${vocab.terms.pausedShort} and returns to its held spots from tomorrow.`,
  );
}

/**
 * Save a weekday's default lineup. With `alsoThisWeek`, the same day in any week already
 * open in This Week gets the new lineup too, as long as that week hasn't started (a week
 * copies its days from the defaults when it's first opened, so it wouldn't see the change).
 */
type ApiClient = ReturnType<typeof useApi>;

/**
 * Copy saved default lineups onto the days of weeks already open, for each weekday in
 * `bodies`. A day already played, or in a week that has started, keeps its lineup (`kept`).
 * Tasks on the IL or retired can't go in a week's lineup; the rest of the day still updates.
 */
async function applyToOpenWeeks(
  api: ApiClient,
  bodies: ReadonlyMap<number, StarterPutDto>,
  today: LocalDate,
  activeIds: ReadonlySet<string>,
): Promise<{ updated: LocalDate[]; kept: LocalDate[] }> {
  const updated: LocalDate[] = [];
  const kept: LocalDate[] = [];
  if (bodies.size === 0) return { updated, kept };
  const usable = <T extends { taskId: string }>(slots: T[]) => slots.filter((s) => activeIds.has(s.taskId));
  const { weeks } = await api.call('listWeeks');
  for (const w of weeks) {
    const week = await api.call('getWeek', { params: { startDate: w.startDate } });
    for (const game of week.games) {
      const body = bodies.get(weekday(game.scheduledDate));
      if (!body || game.playedDate < today || game.status === 'final') continue;
      if (game.editPolicy !== 'free') {
        kept.push(game.playedDate);
        continue;
      }
      await api.call('patchLineup', {
        params: { gameId: game.id },
        body: {
          entries: [
            ...usable(body.lineup).map((s) => ({ ...s, role: 'lineup' as const })),
            ...usable(body.bench).map((s) => ({ ...s, required: false, role: 'bench' as const })),
          ],
        },
      });
      updated.push(game.playedDate);
    }
  }
  return { updated, kept };
}

function savedMessage(first: string, updated: LocalDate[], kept: LocalDate[]): string {
  const parts = [first];
  if (updated.length > 0) parts.push(`Also updated ${updated.map(formatMonthDayShort).join(' and ')} on This Week.`);
  if (kept.length > 0) {
    parts.push(`${kept.map(formatMonthDayShort).join(' and ')} ${kept.length === 1 ? 'keeps its' : 'keep their'} lineup: that week has started.`);
  }
  return parts.join(' ');
}

export function usePutStarter() {
  const api = useApi();
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: async (v: { weekday: number; body: StarterPutDto; alsoThisWeek?: { today: LocalDate; activeIds: ReadonlySet<string> } }) => {
      const starter = await api.call('putStarter', { params: { weekday: v.weekday }, body: v.body });
      const { updated, kept } = v.alsoThisWeek
        ? await applyToOpenWeeks(api, new Map([[v.weekday, v.body]]), v.alsoThisWeek.today, v.alsoThisWeek.activeIds)
        : { updated: [], kept: [] };
      return { starter, updated, kept };
    },
    onSuccess: ({ updated, kept }) => {
      invalidate(qc, qk.starters, ['series']);
      if (updated.length > 0 || kept.length > 0) invalidateGameDay(qc);
      notify(savedMessage('Default lineup saved.', updated, kept), 'success');
    },
    onError: (error) => notify(errorMessage(error), 'error'),
  });
}

/**
 * Save several weekdays' default lineups at once (the week grid), and the same days on
 * weeks already open, unless started.
 */
export function useSaveWeekPlan({ quiet = false }: { quiet?: boolean } = {}) {
  const api = useApi();
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: async (v: { bodies: ReadonlyMap<number, StarterPutDto>; today: LocalDate | null; activeIds: ReadonlySet<string> }) => {
      for (const [day, body] of v.bodies) await api.call('putStarter', { params: { weekday: day }, body });
      const { updated, kept } = v.today ? await applyToOpenWeeks(api, v.bodies, v.today, v.activeIds) : { updated: [], kept: [] };
      return { days: v.bodies.size, updated, kept };
    },
    onSuccess: ({ days, updated, kept }) => {
      invalidate(qc, qk.starters, ['series']);
      if (updated.length > 0 || kept.length > 0) invalidateGameDay(qc);
      if (!quiet && days > 0) notify(savedMessage(days === 1 ? 'Default lineup saved.' : 'Default lineups saved.', updated, kept), 'success');
    },
    onError: (error) => {
      if (!quiet) notify(errorMessage(error), 'error');
    },
  });
}

function formatMonthDayShort(date: LocalDate): string {
  return `${weekdayShort(date)} ${formatMonthDay(date)}`;
}

export function useUpdateSeasonGoal() {
  const api = useApi();
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: (v: { seasonId: string; winGoal: number }) =>
      api.call('updateSeason', { params: { seasonId: v.seasonId }, body: { winGoal: v.winGoal } }),
    onSuccess: (season) => {
      qc.setQueryData(qk.currentSeason, season);
      notify(`Goal set: ${season.winGoal} wins.`, 'success');
    },
    onError: (error) => notify(errorMessage(error), 'error'),
  });
}

export interface NewTaskBody {
  name: string;
  points: number;
  kind: TaskKind;
}

/**
 * The Add task window: create a task and, optionally, put it in one game straight away.
 * While the week is still being planned that's an ordinary lineup edit (runs to win
 * stays put). Once the week has started it's an addition: runs to win rises by the
 * task's runs, and a task added to today is always a must-hit (the server enforces it).
 */
export function useAddTask() {
  const api = useApi();
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: async (v: {
      body: NewTaskBody;
      /** A day this week: into its lineup (a must-hit or not) or onto its bench. */
      schedule: { game: GameDto; required: boolean; role?: 'lineup' | 'bench' } | null;
      /** Weekdays (1 = Mon) whose default lineup (or bench) gets the task, with whether it's a must-hit. */
      everyWeek?: { weekdays: number[]; required: boolean; today: LocalDate; role?: 'lineup' | 'bench' } | null;
    }) => {
      const task = await api.call('createTask', { body: v.body });
      let game: GameDto | null = null;
      if (v.schedule) {
        const { game: target, required, role = 'lineup' } = v.schedule;
        const entry = role === 'bench' ? newBenchEntry(target, task.id) : newEntry(target, task.id, required);
        game =
          target.editPolicy === 'free'
            ? await api.call('patchLineup', { params: { gameId: target.id }, body: { entries: [...keptEntries(target), entry] } })
            : role === 'bench'
              ? await api.call('addToBench', { params: { gameId: target.id }, body: { taskId: task.id } })
              : await api.call('addPinchHitter', { params: { gameId: target.id }, body: { taskId: task.id, required } });
      }
      const days = v.everyWeek?.weekdays ?? [];
      if (v.everyWeek && days.length > 0) {
        const { required, today, role = 'lineup' } = v.everyWeek;
        const { starters } = await api.call('listStarters');
        for (const day of days) {
          const s = starters.find((x) => x.weekday === day);
          if (!s) continue;
          await api.call('putStarter', {
            params: { weekday: day },
            body: {
              name: s.name,
              lockTime: s.lockTime,
              lineup: role === 'bench' ? s.lineup : [...s.lineup, { taskId: task.id, position: s.lineup.length + 1, required }],
              bench: role === 'bench' ? [...s.bench, { taskId: task.id, position: s.bench.length + 1 }] : s.bench,
            },
          });
        }
        // Weeks already open copied their days before this; add it to those days too while
        // their week can still be planned freely.
        const { weeks } = await api.call('listWeeks');
        for (const w of weeks) {
          const week = await api.call('getWeek', { params: { startDate: w.startDate } });
          for (const g of week.games) {
            if (!days.includes(weekday(g.scheduledDate)) || g.playedDate < today || g.status === 'final' || g.editPolicy !== 'free') continue;
            if (g.entries.some((e) => e.taskId === task.id)) continue;
            const entry = role === 'bench' ? newBenchEntry(g, task.id) : newEntry(g, task.id, required);
            await api.call('patchLineup', { params: { gameId: g.id }, body: { entries: [...keptEntries(g), entry] } });
          }
        }
      }
      return { task, game, days, bench: v.schedule?.role === 'bench', benchEveryWeek: v.everyWeek?.role === 'bench' };
    },
    onSuccess: ({ task, game, days, bench, benchEveryWeek }) => {
      invalidateGameDay(qc);
      invalidate(qc, qk.tasks, qk.starters);
      const parts = [
        game
          ? bench
            ? `${task.name} is on ${weekdayLong(game.playedDate)}’s ${vocab.term.bench.toLowerCase()}.`
            : `${task.name} added to ${weekdayLong(game.playedDate)}. ${vocab.terms.threshold} is ${game.threshold}.`
          : `Task added: ${task.name}.`,
      ];
      if (days.length > 0) {
        parts.push(
          benchEveryWeek
            ? `It starts on the ${vocab.term.bench.toLowerCase()} every ${everyWeekLabel(days)}.`
            : `It’s in your default lineup every ${everyWeekLabel(days)}.`,
        );
      }
      notify(parts.join(' '), 'success');
    },
    onError: (error) => {
      // The task may exist even if scheduling it failed.
      invalidate(qc, qk.tasks, qk.starters);
      notify(errorMessage(error), 'error');
    },
  });
}

function keptEntries(game: GameDto) {
  return game.entries
    .filter((e) => e.role === 'lineup' || e.role === 'bench')
    .map((e) => ({ taskId: e.taskId, position: e.position, required: e.required, role: e.role as 'lineup' | 'bench' }));
}

function newBenchEntry(game: GameDto, taskId: string) {
  const seats = game.entries.filter((e) => e.role === 'bench').length;
  return { taskId, position: seats + 1, required: false, role: 'bench' as const };
}

function newEntry(game: GameDto, taskId: string, required: boolean) {
  const batting = game.entries.filter((e) => e.role === 'lineup').length;
  return { taskId, position: batting + 1, required, role: 'lineup' as const };
}

const WEEKDAY_SHORT = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;

/** "Mon, Wed and Fri", or "day" for all seven. */
export function everyWeekLabel(days: readonly number[]): string {
  if (days.length === 7) return 'day';
  const names = [...days].sort((a, b) => a - b).map((d) => WEEKDAY_SHORT[d - 1]);
  return names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Start playing today instead of waiting for Opening Day (Spring Training only). */
export function useStartHeadStart() {
  const api = useApi();
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: () => api.call('startHeadStart'),
    onSuccess: (me) => {
      qc.setQueryData(qk.me, me);
      invalidateGameDay(qc);
      invalidate(qc, qk.calendar);
      notify(vocab.headStart.started(headStartGames(me)), 'success');
    },
    onError: (error) => notify(errorMessage(error), 'error'),
  });
}

/**
 * Start the next season (offseason only; seasons never start on their own). Opening Day is
 * the coming Monday; `headStart`, after Review Week, plays from today.
 */
export function useStartNextSeason() {
  const api = useApi();
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: (headStart: boolean) => api.call('startNextSeason', { body: { headStart } }),
    onSuccess: (me, headStart) => {
      qc.setQueryData(qk.me, me);
      invalidateGameDay(qc);
      invalidate(qc, qk.calendar);
      invalidate(qc, qk.currentSeason);
      const season = me.seasonStarts.length + 1;
      if (headStart) notify(vocab.headStart.started(headStartGames(me, season)), 'success');
      else if (me.position.phase === 'season') notify(`${vocab.term.season} ${season} starts today.`, 'success');
      else notify(`${vocab.term.season} ${season} starts ${formatDateLong(me.position.phase === 'offseason' ? (me.position.nextSeasonStart ?? me.today) : me.today)}.`, 'success');
    },
    onError: (error) => notify(errorMessage(error), 'error'),
  });
}

/** Set, change (`current` needed) or remove the optional password. */
export function useSetPassword() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { current?: string; password: string }) => api.call('setPassword', { body: v }),
    onSuccess: (me) => qc.setQueryData(qk.me, me),
  });
}

export function useRemovePassword() {
  const api = useApi();
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (current: string) => api.call('removePassword', { body: { current } }),
    onSuccess: (me) => qc.setQueryData(qk.me, me),
  });
}

/** Upload a team photo (already squared and resized: lib/avatar.squarePhoto). */
export function useSetAvatar() {
  const api = useApi();
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: (image: string) => api.call('putAvatar', { body: { image } }),
    onSuccess: (me) => {
      qc.setQueryData(qk.me, me);
      notify('Team photo saved.', 'success');
    },
    onError: (error) => notify(errorMessage(error), 'error'),
  });
}

export function useClearAvatar() {
  const api = useApi();
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: () => api.call('deleteAvatar'),
    onSuccess: (me) => qc.setQueryData(qk.me, me),
    onError: (error) => notify(errorMessage(error), 'error'),
  });
}

/** Answer the Scorer's review: the reply is Today, with last night worked out again. */
export function useSubmitReview() {
  const api = useApi();
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: (body: ReviewRequestDto) => api.call('submitReview', { body }),
    onSuccess: (today) => {
      qc.setQueryData(qk.today, today);
      invalidateGameDay(qc);
    },
    onError: (error) => {
      notify(errorMessage(error), 'error');
      invalidateGameDay(qc);
    },
  });
}

export function useUpdateMe() {
  const api = useApi();
  const qc = useQueryClient();
  const notify = useNotify();
  return useMutation({
    mutationFn: (patch: MePatchDto) => api.call('updateMe', { body: patch }),
    onSuccess: (me) => {
      qc.setQueryData(qk.me, me);
      invalidateGameDay(qc);
    },
    onError: (error) => notify(errorMessage(error), 'error'),
  });
}
