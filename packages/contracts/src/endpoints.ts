// The /v1 endpoint registry. The API registers routes from it and the web client
// generates typed calls from it, so a path or shape can only change in one place.

import type { z } from 'zod';
import * as S from './schemas';

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface EndpointDef {
  method: HttpMethod;
  path: `/v1/${string}`;
  body?: z.ZodType;
  response: z.ZodType;
  /** Defaults to true. */
  auth?: boolean;
}

function endpoint<const E extends EndpointDef>(def: E): E {
  return def;
}

export const endpoints = {
  // Auth
  requestMagicLink: endpoint({
    method: 'POST',
    path: '/v1/auth/magic-link',
    body: S.MagicLinkRequest,
    response: S.MagicLinkResponse,
    auth: false,
  }),
  verifyMagicLink: endpoint({
    method: 'POST',
    path: '/v1/auth/verify',
    body: S.VerifyRequest,
    response: S.SignInResult,
    auth: false,
  }),
  /** Sign in with the 6-digit code from the email (single use, 15 minutes, 5 tries). */
  verifyLoginCode: endpoint({
    method: 'POST',
    path: '/v1/auth/code',
    body: S.VerifyCodeRequest,
    response: S.SignInResult,
    auth: false,
  }),
  /** The password step, for an account that has one (5 tries per challenge). */
  verifyPassword: endpoint({
    method: 'POST',
    path: '/v1/auth/password',
    body: S.PasswordSignIn,
    response: S.Session,
    auth: false,
  }),
  logout: endpoint({ method: 'POST', path: '/v1/auth/logout', response: S.Ok }),

  // Profile & calendar
  getMe: endpoint({ method: 'GET', path: '/v1/me', response: S.Me }),
  updateMe: endpoint({ method: 'PATCH', path: '/v1/me', body: S.MePatch, response: S.Me }),
  setPassword: endpoint({ method: 'PUT', path: '/v1/me/password', body: S.PasswordSet, response: S.Me }),
  removePassword: endpoint({ method: 'DELETE', path: '/v1/me/password', body: S.PasswordRemove, response: S.Me }),
  // Admin (ADMIN_EMAILS only; anyone else gets 404)
  unlockAdmin: endpoint({ method: 'POST', path: '/v1/admin/unlock', body: S.AdminUnlock, response: S.Ok }),
  listAccounts: endpoint({ method: 'GET', path: '/v1/admin/accounts', response: S.AdminAccountList }),
  /** Every table and its columns, for autocomplete on the Query page. */
  adminSchema: endpoint({ method: 'GET', path: '/v1/admin/schema', response: S.AdminSchema }),
  /** A read-only SQL query, a page of 50 rows at a time, sorted by any column. */
  adminQuery: endpoint({ method: 'POST', path: '/v1/admin/query', body: S.AdminQueryRequest, response: S.AdminQueryResult }),
  /** The same query's whole result as CSV. */
  adminQueryCsv: endpoint({ method: 'POST', path: '/v1/admin/query/csv', body: S.AdminQueryCsvRequest, response: S.AdminQueryCsv }),
  putAvatar: endpoint({ method: 'PUT', path: '/v1/me/avatar', body: S.AvatarUpload, response: S.Me }),
  deleteAvatar: endpoint({ method: 'DELETE', path: '/v1/me/avatar', response: S.Me }),
  /**
   * Start playing today instead of waiting for Opening Day (Spring Training only). The
   * days left this week become the Head Start: games that count toward the season record.
   */
  startHeadStart: endpoint({ method: 'POST', path: '/v1/me/head-start', response: S.Me }),
  /**
   * Start the next season (offseason only; seasons never start on their own). Opening Day
   * is the first Monday after Review Week, or the coming Monday if that's passed. With
   * `headStart`, after Review Week only, the days left this week are a Head Start.
   */
  startNextSeason: endpoint({ method: 'POST', path: '/v1/me/next-season', body: S.NextSeasonStart, response: S.Me }),
  /** Permanently deletes the account and everything in it, and ends every session. */
  deleteMe: endpoint({ method: 'DELETE', path: '/v1/me', body: S.DeleteAccount, response: S.Ok }),
  getCalendar: endpoint({ method: 'GET', path: '/v1/calendar', response: S.Calendar }),

  // Roster
  listTasks: endpoint({ method: 'GET', path: '/v1/tasks', response: S.TaskList }),
  createTask: endpoint({ method: 'POST', path: '/v1/tasks', body: S.TaskCreate, response: S.Task }),
  updateTask: endpoint({ method: 'PATCH', path: '/v1/tasks/:taskId', body: S.TaskUpdate, response: S.Task }),
  /**
   * Delete a task. It leaves the task list, the rotation and any day whose week hasn't
   * started; days in a week already under way keep it through that week.
   */
  retireTask: endpoint({ method: 'DELETE', path: '/v1/tasks/:taskId', response: S.Task }),
  /** Undo a delete while the task is still in a week under way (`lockedThrough` set). */
  restoreTask: endpoint({ method: 'POST', path: '/v1/tasks/:taskId/restore', response: S.Task }),
  placeOnInjuredList: endpoint({
    method: 'POST',
    path: '/v1/tasks/:taskId/injured-list',
    response: S.InjuredListResponse,
  }),
  activateFromInjuredList: endpoint({
    method: 'DELETE',
    path: '/v1/tasks/:taskId/injured-list',
    response: S.InjuredListResponse,
  }),

  // Starters
  listStarters: endpoint({ method: 'GET', path: '/v1/starters', response: S.StarterList }),
  putStarter: endpoint({ method: 'PUT', path: '/v1/starters/:weekday', body: S.StarterPut, response: S.Starter }),

  // Games
  getToday: endpoint({ method: 'GET', path: '/v1/today', response: S.Today }),
  /** Answer the Scorer's review (once): returns Today, with last night worked out again. */
  submitReview: endpoint({ method: 'POST', path: '/v1/review', body: S.ReviewRequest, response: S.Today }),
  getGame: endpoint({ method: 'GET', path: '/v1/games/:gameId', response: S.Game }),
  patchLineup: endpoint({ method: 'PATCH', path: '/v1/games/:gameId/lineup', body: S.LineupPatch, response: S.Game }),
  lockGame: endpoint({ method: 'POST', path: '/v1/games/:gameId/lock', response: S.Game }),
  completeEntry: endpoint({
    method: 'POST',
    path: '/v1/games/:gameId/entries/:entryId/complete',
    body: S.CompleteEntry,
    response: S.Game,
  }),
  uncompleteEntry: endpoint({
    method: 'DELETE',
    path: '/v1/games/:gameId/entries/:entryId/complete',
    body: S.UncompleteEntry,
    response: S.Game,
  }),
  patchEntry: endpoint({
    method: 'PATCH',
    path: '/v1/games/:gameId/entries/:entryId',
    body: S.EntryPatch,
    response: S.Game,
  }),
  addPinchHitter: endpoint({
    method: 'POST',
    path: '/v1/games/:gameId/pinch-hitters',
    body: S.PinchHitter,
    response: S.Game,
  }),
  addToBench: endpoint({
    method: 'POST',
    path: '/v1/games/:gameId/bench',
    body: S.AddToBench,
    response: S.Game,
  }),
  substitute: endpoint({
    method: 'POST',
    path: '/v1/games/:gameId/substitutions',
    body: S.Substitution,
    response: S.Game,
  }),

  // Rainouts
  getRainoutQuote: endpoint({ method: 'GET', path: '/v1/games/:gameId/rainout', response: S.RainoutQuote }),
  callRainout: endpoint({
    method: 'POST',
    path: '/v1/games/:gameId/rainout',
    body: S.RainoutRequest,
    response: S.Series,
  }),

  // Suspended games (emergencies; uses a Rainout allowance)
  getSuspensionQuote: endpoint({ method: 'GET', path: '/v1/games/:gameId/suspension', response: S.SuspensionQuote }),
  suspendGame: endpoint({
    method: 'POST',
    path: '/v1/games/:gameId/suspension',
    body: S.SuspendRequest,
    response: S.Series,
  }),

  // Weekly lineup card
  listWeeks: endpoint({ method: 'GET', path: '/v1/weeks', response: S.WeekList }),
  getWeek: endpoint({ method: 'GET', path: '/v1/weeks/:startDate', response: S.Week }),

  // Rally Cap (POST requires an Idempotency-Key header)
  getRallyQuote: endpoint({ method: 'GET', path: '/v1/games/:gameId/rally', response: S.RallyQuote }),
  rollRally: endpoint({ method: 'POST', path: '/v1/games/:gameId/rally', response: S.RallyResult }),

  // Series & seasons
  getCurrentSeries: endpoint({ method: 'GET', path: '/v1/series/current', response: S.Series.nullable() }),
  getSeries: endpoint({ method: 'GET', path: '/v1/series/:seriesId', response: S.Series }),
  getCurrentSeason: endpoint({ method: 'GET', path: '/v1/seasons/current', response: S.Season.nullable() }),
  getSeason: endpoint({ method: 'GET', path: '/v1/seasons/:seasonId', response: S.Season }),
  updateSeason: endpoint({ method: 'PATCH', path: '/v1/seasons/:seasonId', body: S.SeasonPatch, response: S.Season }),
  /** Every season so far, newest first (history). */
  listSeasons: endpoint({ method: 'GET', path: '/v1/seasons', response: S.SeasonList }),
  /** A season's series in order, without their games (history). */
  listSeasonSeries: endpoint({ method: 'GET', path: '/v1/seasons/:seasonId/series', response: S.SeriesList }),
  // Reminders
  getReminders: endpoint({ method: 'GET', path: '/v1/reminders', response: S.ReminderSettings }),
  updateReminders: endpoint({ method: 'PATCH', path: '/v1/reminders', body: S.ReminderPrefsPatch, response: S.ReminderSettings }),
  /** Save this device's notification subscription (idempotent by endpoint). */
  subscribePush: endpoint({ method: 'POST', path: '/v1/push-subscriptions', body: S.PushSubscription, response: S.ReminderSettings }),
  unsubscribePush: endpoint({ method: 'DELETE', path: '/v1/push-subscriptions', body: S.PushUnsubscribe, response: S.ReminderSettings }),
  /** Send a test reminder to every device (and email, if on). */
  sendTestReminder: endpoint({ method: 'POST', path: '/v1/reminders/test', response: S.ReminderTestResult }),

  /** Lifetime totals across every season. */
  getCareer: endpoint({ method: 'GET', path: '/v1/career', response: S.Career }),
  /** A season's standings so far: divisions, leagues, and titles once it's over. */
  getStandings: endpoint({ method: 'GET', path: '/v1/seasons/:seasonId/standings', response: S.Standings }),
  /** A 2.0 season's playoff bracket (404 for a 1.x season). */
  getBracket: endpoint({ method: 'GET', path: '/v1/seasons/:seasonId/bracket', response: S.Bracket }),
  /** Badge stats, worked out from the whole history (the catalog is in rules). */
  getAchievements: endpoint({ method: 'GET', path: '/v1/achievements', response: S.Achievements }),
} as const;

export type Endpoints = typeof endpoints;
export type EndpointName = keyof Endpoints;

type PathParamNames<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? Name | PathParamNames<`/${Rest}`>
  : P extends `${string}:${infer Name}`
    ? Name
    : never;

export type PathParams<N extends EndpointName> = Record<PathParamNames<Endpoints[N]['path']>, string | number>;

export type RequestBody<N extends EndpointName> = Endpoints[N] extends { body: infer B extends z.ZodType }
  ? z.input<B>
  : undefined;

export type ResponseBody<N extends EndpointName> = z.output<Endpoints[N]['response']>;

/** Fill `:params` in an endpoint path. Throws if one is missing. */
export function buildPath(path: string, params: Record<string, string | number> = {}): string {
  return path.replace(/:([A-Za-z]+)/g, (_, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`Missing path param "${name}" for ${path}`);
    return encodeURIComponent(String(value));
  });
}
