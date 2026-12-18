// Request and response bodies for /v1. Names match docs/DATA_MODEL_AND_API.md.

import {
  GAMES_PER_SEASON,
  GAME_RESULTS,
  GAME_STATUSES,
  LIMITS,
  LINEUP_EDIT_POLICIES,
  LINEUP_ROLES,
  PLAYOFF_ROUNDS,
  RAINOUT_INELIGIBLE_REASONS,
  RALLY_INELIGIBLE_REASONS,
  RESULT_DETAILS,
  SEASON_STATUSES,
  SERIES_LENGTH,
  SERIES_PER_SEASON,
  THEMES,
  SERIES_RESULTS,
  STARTER_WARNINGS,
  SUSPENSION_INELIGIBLE_REASONS,
  TASK_KINDS,
  TASK_STATUSES,
} from '@7gs/rules';
import { z } from 'zod';
import {
  Count,
  HexColor,
  Id,
  Instant,
  LocalDate,
  MinTasks,
  MonthKey,
  Points,
  TaskPoints,
  Threshold,
  TimeOfDay,
  TimeZone,
  Weekday,
} from './primitives';

// ── Calendar ─────────────────────────────────────────────────────────────────

/** A full season plus the longest possible Head Start (Tuesday through Sunday). */
export const MAX_WIN_GOAL = GAMES_PER_SEASON + SERIES_LENGTH - 1;

export const CalendarPosition = z.discriminatedUnion('phase', [
  z.object({
    phase: z.literal('preseason'),
    seasonNumber: z.literal(1),
    openingDay: LocalDate,
    daysUntilOpeningDay: Count,
  }),
  z.object({
    phase: z.literal('season'),
    seasonNumber: z.number().int().min(1),
    /** 0 = Head Start (the partial week before Opening Day, not scored as a series). */
    seriesNumber: z.number().int().min(0).max(SERIES_PER_SEASON),
    gameNumber: z.number().int().min(1).max(7),
    seriesStart: LocalDate,
    seriesEnd: LocalDate,
  }),
  z.object({
    phase: z.literal('offseason'),
    /** The season just played. */
    seasonNumber: z.number().int().min(1),
    /** During the Review Week after it; false once that week is over. */
    reviewWeek: z.boolean(),
    /** Opening Day of the next season, or null until the player starts it (seasons never start on their own). */
    nextSeasonStart: LocalDate.nullable(),
  }),
]);

export const SeasonWindow = z.object({
  number: z.number().int().min(1),
  start: LocalDate,
  playEnd: LocalDate,
  offseasonStart: LocalDate,
  offseasonEnd: LocalDate,
  /** False for a season not started yet: its dates are only the earliest it could run. */
  scheduled: z.boolean(),
});

/** When a later season starts, as the player chose (Season 2 on). */
export const SeasonStart = z.object({
  openingDay: LocalDate,
  headStartFrom: LocalDate.nullable(),
});

/** Start the next season: Opening Day the coming Monday, or (after Review Week) a Head Start from today. */
export const NextSeasonStart = z.object({ headStart: z.boolean() });

export const Calendar = z.object({
  signupDate: LocalDate,
  today: LocalDate,
  position: CalendarPosition,
  /** The current (or upcoming) season and the one after it. */
  seasons: z.array(SeasonWindow),
});

// ── Profile & allowances ─────────────────────────────────────────────────────

export const Allowances = z.object({
  month: MonthKey,
  rallyTokens: Count,
  rainouts: Count,
  /** Whether one of `rainouts` is the earned Iron Man bonus. */
  ironManBonusHeld: z.boolean(),
});

export const Me = z.object({
  id: Id,
  email: z.email(),
  displayName: z.string().min(1).max(40),
  timezone: TimeZone,
  /** Follow the phone's time zone: the app updates `timezone` when the phone's changes. */
  timezoneAuto: z.boolean(),
  startDate: LocalDate,
  /** First day of the Head Start, when the user chose to play before Opening Day. */
  headStartFrom: LocalDate.nullable(),
  /** The starts chosen for Season 2 on, in order. */
  seasonStarts: z.array(SeasonStart),
  defaultLockTime: TimeOfDay.nullable(),
  /** 2.0: the standing weekly off day (ISO weekday, 1 = Mon … 7 = Sun), a no-decision; null = none. */
  offDay: z.number().int().min(1).max(7).nullable(),
  /** Sport theme: words and look only, never the rules. */
  theme: z.enum(THEMES),
  /** The team photo as a data: URL, or null for the initials badge. */
  avatar: z.string().nullable(),
  /** The newest release notes this account has seen (null: none yet). */
  seenRelease: z.string().nullable(),
  /** On the ADMIN_EMAILS list: may open the admin pages (with a password). */
  isAdmin: z.boolean(),
  /** A password is set: sign-in asks for it after the email code or link. */
  hasPassword: z.boolean(),
  /** The guided setup (team, tasks, week, start) was finished or skipped. Shown once until then. */
  setupDone: z.boolean(),
  today: LocalDate,
  position: CalendarPosition,
  allowances: Allowances,
});

export const MePatch = z
  .object({
    displayName: z.string().trim().min(1).max(40),
    timezone: TimeZone,
    timezoneAuto: z.boolean(),
    defaultLockTime: TimeOfDay.nullable(),
    /** Applies from next week; the week being played keeps its off day. */
    offDay: z.number().int().min(1).max(7).nullable(),
    theme: z.enum(THEMES),
    seenRelease: z.string().min(1).max(32),
    /** Mark the guided setup finished (or skipped). There's no un-finishing it. */
    setupDone: z.literal(true),
  })
  .partial();

/** A square team photo, already resized on the device (a few KB). */
export const AvatarUpload = z.object({
  image: z
    .string()
    .max(200_000, 'That photo is too large.')
    .regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/, 'Upload a JPEG, PNG or WebP image.'),
});

// ── Auth (dev-friendly magic link) ───────────────────────────────────────────

export const MagicLinkRequest = z.object({ email: z.email() });
export const MagicLinkResponse = z.object({
  sent: z.literal(true),
  /** Returned when quick sign-in is on (ALLOW_DEV_LOGIN, or no email provider in development). */
  devToken: z.string().optional(),
  /** With a devToken: whether the link was also emailed (false = email isn't working). */
  emailed: z.boolean().optional(),
});
export const VerifyRequest = z.object({
  token: z.string().min(16),
  /** The device's IANA zone, used when creating a new account. */
  timezone: TimeZone,
});
export const Session = z.object({ me: Me, isNewUser: z.boolean() });
/** The email checked out; this account also has a password. Send it with the challenge. */
export const PasswordStep = z.object({ passwordRequired: z.literal(true), challenge: z.string(), email: z.email() });
/** What verifying an email code or link returns: signed in, or one more step. */
export const SignInResult = z.union([Session, PasswordStep]);
export const PasswordSignIn = z.object({ challenge: z.string().min(16), password: z.string().min(1).max(200) });

export const PASSWORD_MIN = 8;
/** Set or change the password; `current` is required when one is already set. */
export const PasswordSet = z.object({
  current: z.string().max(200).optional(),
  password: z.string().min(PASSWORD_MIN, `Use at least ${PASSWORD_MIN} characters.`).max(200),
});
export const PasswordRemove = z.object({ current: z.string().min(1).max(200) });
export const AdminUnlock = z.object({ password: z.string().min(1).max(200) });
/** The 6-digit code from the sign-in email, for when the link would open the wrong app. */
export const VerifyCodeRequest = z.object({
  email: z.email(),
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code from the email.'),
  timezone: TimeZone,
});

// ── Roster ───────────────────────────────────────────────────────────────────

export const Task = z.object({
  id: Id,
  name: z.string().min(1).max(LIMITS.taskNameMax),
  notes: z.string().max(LIMITS.notesMax).nullable(),
  points: Points,
  status: z.enum(TASK_STATUSES),
  kind: z.enum(TASK_KINDS),
  /** A missed one-off must-hit waiting to be added to the next game as a pinch hitter. */
  carryover: z.boolean(),
  ilStartedOn: LocalDate.nullable(),
  ilMinUntil: LocalDate.nullable(),
  currentStreak: Count,
  longestStreak: Count,
  createdAt: Instant,
  /** When the user deleted it (status retired). null otherwise, including a finished one-off. */
  deletedAt: Instant.nullable(),
  /**
   * The last day of a week already under way that still has this task in its lineup. Those
   * days keep the task as it was planned: a deleted task stays there until then, and a
   * new point value starts the day after. null when no such day is left.
   */
  lockedThrough: LocalDate.nullable(),
  /** The task's runs on those locked days, when they differ from `points`. */
  lockedPoints: Points.nullable(),
  /** A reminder at this time on days the task is in the lineup and not done yet. */
  remindAt: TimeOfDay.nullable(),
});

export const TaskCreate = z.object({
  name: z.string().trim().min(1).max(LIMITS.taskNameMax),
  notes: z.string().max(LIMITS.notesMax).nullable().optional(),
  points: TaskPoints.default(1),
  kind: z.enum(TASK_KINDS).default('recurring'),
  remindAt: TimeOfDay.nullable().optional(),
});

export const TaskUpdate = z
  .object({
    name: z.string().trim().min(1).max(LIMITS.taskNameMax),
    notes: z.string().max(LIMITS.notesMax).nullable(),
    points: TaskPoints,
    kind: z.enum(TASK_KINDS),
    remindAt: TimeOfDay.nullable(),
  })
  .partial();

export const TaskList = z.object({ tasks: z.array(Task) });

// ── Starters (fixed weekday rotation) ────────────────────────────────────────

export const StarterLineupSlot = z.object({
  taskId: Id,
  position: z.number().int().min(1),
  required: z.boolean(),
});
export const StarterBenchSlot = z.object({ taskId: Id, position: z.number().int().min(1) });

export const Starter = z.object({
  weekday: Weekday,
  name: z.string().min(1).max(LIMITS.starterNameMax),
  threshold: Threshold,
  minTasks: MinTasks,
  /** Overrides the user's default lock time. */
  lockTime: TimeOfDay.nullable(),
  lineup: z.array(StarterLineupSlot),
  bench: z.array(StarterBenchSlot),
  warnings: z.array(z.enum(STARTER_WARNINGS)),
});

/** Runs to win comes from the lineup and there's no minimum task count, so neither is sent. */
export const StarterPut = Starter.omit({ weekday: true, warnings: true, threshold: true, minTasks: true }).extend({
  name: z.string().trim().min(1).max(LIMITS.starterNameMax),
});

export const StarterList = z.object({ starters: z.array(Starter) });

// ── Games ────────────────────────────────────────────────────────────────────

export const LineupEntry = z.object({
  id: Id,
  taskId: Id,
  taskName: z.string(),
  points: Points,
  required: z.boolean(),
  position: z.number().int().min(1),
  role: z.enum(LINEUP_ROLES),
  subbedInAt: Instant.nullable(),
  /** Added as a pinch hitter after the week locked; raised runs to win by its points. */
  pinchHitAt: Instant.nullable(),
  /** A one-off must-hit carried over from an earlier game it was missed in. */
  carriedOver: z.boolean(),
  completedAt: Instant.nullable(),
  partial: z.boolean(),
  /** Checked off in the Scorer's review the morning after (it counts for its game's day). */
  checkedInReview: z.boolean(),
});

export const RallyOddsBreakdown = z.object({
  base: z.number().int(),
  closeness: z.number().int(),
  missedMustHit: z.number().int(),
  warningTrack: z.number().int(),
  runCushion: z.number().int(),
  /** +% for each other Rally Cap still held. */
  holding: z.number().int(),
  raw: z.number().int(),
  pct: z.number().int().min(1).max(100),
  limit: z.enum(['floor', 'cap']).nullable(),
  closenessRatio: z.number().min(0).max(1),
});

export const RallyRoll = z.object({
  id: Id,
  gameId: Id,
  oddsPct: z.number().int().min(1).max(100),
  breakdown: RallyOddsBreakdown,
  roll: z.number().int().min(1).max(100),
  hit: z.boolean(),
  createdAt: Instant,
});

/** A spot an Injured List stint vacated; the task returns to it on activation. */
export const IlHold = z.object({
  taskId: Id,
  taskName: z.string(),
  points: Points,
  required: z.boolean(),
  role: z.enum(['lineup', 'bench']),
  position: z.number().int().min(1),
});

const GameCore = {
  id: Id,
  seriesId: Id,
  gameNumber: z.number().int().min(1).max(7),
  scheduledDate: LocalDate,
  playedDate: LocalDate,
  slot: z.union([z.literal(1), z.literal(2)]),
  postponed: z.boolean(),
  /** Suspended and moved to resume on `playedDate` (slot 2), keeping earlier progress. */
  suspended: z.boolean(),
  starterName: z.string(),
  threshold: Threshold,
  minTasks: MinTasks,
  status: z.enum(GAME_STATUSES),
  runs: Count,
  tasksDone: Count,
  missedRequired: Count,
  result: z.enum(GAME_RESULTS).nullable(),
  resultDetail: z.enum(RESULT_DETAILS).nullable(),
};

export const GameSummary = z.object(GameCore);

export const Game = z.object({
  ...GameCore,
  lockTime: TimeOfDay.nullable(),
  lockedAt: Instant.nullable(),
  rallyDeadline: Instant.nullable(),
  finalizedAt: Instant.nullable(),
  /** free before the week's first pitch; additions_only after; closed when final or the day is over. */
  editPolicy: z.enum(LINEUP_EDIT_POLICIES),
  /** All entries (lineup, bench, subbed_out). Empty until the game's lineup is built. */
  entries: z.array(LineupEntry),
  /** Tasks on the Injured List that this game is holding a spot for. */
  ilHolds: z.array(IlHold),
  rally: RallyRoll.nullable(),
});

export const Opponent = z.object({
  seed: z.number().int().min(0),
  name: z.string(),
  colors: z.tuple([HexColor, HexColor]),
});

export const SERIES_KINDS = ['regular', 'playoff', 'exhibition', 'undecided'] as const;
/** A playoff seed within a conference. */
const Seed = z.number().int().min(1).max(4);

export const Series = z.object({
  id: Id,
  seasonNumber: z.number().int().min(1),
  /** 0 = Head Start. */
  number: z.number().int().min(0).max(SERIES_PER_SEASON),
  startDate: LocalDate,
  endDate: LocalDate,
  opponent: Opponent,
  wins: Count,
  losses: Count,
  result: z.enum(SERIES_RESULTS).nullable(),
  /** null until the series is complete. */
  ironMan: z.boolean().nullable(),
  /**
   * 2.0 (GAME_DESIGN §8a): a regular-season series, a playoff round, an Exhibition, or a
   * playoff week whose opponent isn't decided yet (the opponent then reads "To Be Determined").
   */
  kind: z.enum(SERIES_KINDS),
  /** Weeks 10–12 of a 2.0 season: the playoff round that week (Exhibition weeks too). */
  round: z.enum(PLAYOFF_ROUNDS).nullable(),
  /** Playoff series: the player's seed and the opponent's. */
  yourSeed: Seed.nullable(),
  opponentSeed: Seed.nullable(),
  /** Seven games ordered by game number. */
  games: z.array(GameSummary),
});

/**
 * The Scorer's review: last night's final games with lineup tasks left unchecked, offered
 * once the next day (rules.needsReview). Each game's unchecked lineup entries are the choices.
 */
export const Review = z.object({
  /** The day the games were played (yesterday). */
  date: LocalDate,
  games: z.array(Game).min(1),
});
/** Answer the review: the entries done before midnight (none is an answer too). */
export const ReviewRequest = z.object({
  date: LocalDate,
  entryIds: z.array(Id).max(100),
});

export const Today = z.object({
  date: LocalDate,
  position: CalendarPosition,
  /** 0 off-season, 1 normally, 2 on a doubleheader day. Ordered by slot. */
  games: z.array(Game),
  series: Series.nullable(),
  /** Last night's Scorer's review, until it's answered or the day ends. */
  review: Review.nullable(),
});

export const WeekSummary = z.object({
  startDate: LocalDate,
  /** 'current' is this series, 'next' opens on Friday, 'opening' is Opening Week during Spring Training. */
  label: z.enum(['current', 'next', 'opening']),
  locked: z.boolean(),
});
export const WeekList = z.object({ weeks: z.array(WeekSummary) });

export const Week = z.object({
  startDate: LocalDate,
  endDate: LocalDate,
  /** The week's first first pitch. After it, lineups only grow. */
  lockedAt: Instant.nullable(),
  locked: z.boolean(),
  series: Series,
  /** Every game of the week with lineups built (planning builds them early), by date and slot. */
  games: z.array(Game),
});

/** A new must-hit added after the week locks, or a bench task promoted to must-hit. */
/**
 * Add a task to a game once planning is over. `required` (default true) makes it a
 * must-hit. `required: false` adds it as a regular lineup task and is only allowed for a
 * later day: a task added to today is always a must-hit. Either way runs to win rises by
 * the task's runs.
 */
export const PinchHitter = z.object({ taskId: Id, required: z.boolean().optional() });

/** Runs to win isn't sent: it's worked out from the lineup (rules.lineupThreshold). */
export const LineupPatch = z
  .object({
    /** Replaces the whole lineup and bench. Only before first pitch. */
    entries: z.array(
      z.object({
        taskId: Id,
        position: z.number().int().min(1),
        required: z.boolean(),
        role: z.enum(['lineup', 'bench']),
      }),
    ),
  })
  .partial();

export const CompleteEntry = z.object({ clientAt: Instant });
/**
 * `clientAt`: when the device made the change, so one replayed from an offline queue is
 * judged at that time (an accidental check-off undone before midnight stays undone).
 * Left out, the server's time is used.
 */
export const UncompleteEntry = z.object({ clientAt: Instant.optional() });
export const EntryPatch = z.object({ partial: z.boolean(), clientAt: Instant.optional() });
export const Substitution = z.object({ outEntryId: Id, inEntryId: Id });
/** Any active roster task can join today's bench until the game is final. */
export const AddToBench = z.object({ taskId: Id });

// ── Rainouts ─────────────────────────────────────────────────────────────────

export const RainoutQuote = z.object({
  ok: z.boolean(),
  reason: z.enum(RAINOUT_INELIGIBLE_REASONS).nullable(),
  makeupDates: z.array(LocalDate),
  allowancesAvailable: Count,
});
export const RainoutRequest = z.object({ makeupDate: LocalDate });

// ── Suspended games ──────────────────────────────────────────────────────────

export const SuspensionQuote = z.object({
  ok: z.boolean(),
  reason: z.enum(SUSPENSION_INELIGIBLE_REASONS).nullable(),
  /** Empty when ok: the game would end as a no-decision. */
  resumeDates: z.array(LocalDate),
  deadline: Instant.nullable(),
  allowancesAvailable: Count,
});
/** `resumeDate` is required when the quote offers resume dates; null means no-decision. */
export const SuspendRequest = z.object({ resumeDate: LocalDate.nullable() });

// ── Rally Cap ────────────────────────────────────────────────────────────────

export const RallyQuote = z.object({
  eligible: z.boolean(),
  reason: z.enum(RALLY_INELIGIBLE_REASONS).nullable(),
  /** Present when eligible: shown to the user before they roll. */
  odds: RallyOddsBreakdown.nullable(),
  deadline: Instant.nullable(),
  tokensAvailable: Count,
  seasonWinStreak: Count,
});

export const RallyResult = z.object({ roll: RallyRoll, game: Game });

// ── Seasons ──────────────────────────────────────────────────────────────────

export const SeasonPlayoffs = z.object({
  qualified: z.boolean(),
  seed: Seed.nullable(),
  /** The round they were knocked out in; null if they didn't qualify, or are still alive. */
  outIn: z.enum(PLAYOFF_ROUNDS).nullable(),
  conferenceChampion: z.boolean(),
  leagueChampion: z.boolean(),
});

export const Season = z.object({
  id: Id,
  number: z.number().int().min(1),
  startDate: LocalDate,
  playEndDate: LocalDate,
  offseasonEndDate: LocalDate,
  status: z.enum(SEASON_STATUSES),
  winGoal: z.number().int().min(1).max(MAX_WIN_GOAL).nullable(),
  wins: Count,
  losses: Count,
  rallyWins: Count,
  noDecisions: Count,
  seriesWon: Count,
  seriesLost: Count,
  runDifferential: z.number().int(),
  /** The run differential as the account's theme scores it (basketball: points). */
  displayDifferential: z.number().int(),
  currentWinStreak: Count,
  longestWinStreak: Count,
  /**
   * Once the regular season is over (the season's end in 1.x, week 9 in 2.0): first in the
   * division / conference (Top Seed) / league (Best Record). null before.
   */
  titles: z.object({ division: z.boolean(), conference: z.boolean(), league: z.boolean() }).nullable(),
  /** 'playoffs': a 2.0 season (9 regular-season series, then three playoff weeks). */
  format: z.enum(['classic', 'playoffs']),
  /** A 2.0 season once its regular season is over: how the player's postseason went. */
  playoffs: SeasonPlayoffs.nullable(),
});

export const SeasonPatch = z.object({ winGoal: z.number().int().min(1).max(MAX_WIN_GOAL) });

/** Every season on the calendar so far, newest first. */
export const SeasonList = z.object({ seasons: z.array(Season) });

/** A series without its games, for history lists. */
export const SeriesSummary = Series.omit({ games: true });
export const SeriesList = z.object({ series: z.array(SeriesSummary) });

/** Lifetime totals across every season (GAME_DESIGN §5). */
/** Everything badges are judged on (rules AchievementStats); the app evaluates the catalog. */
export const AchievementStats = z.object({
  daysOpened: Count,
  longestOpenStreak: Count,
  teamPhoto: Count,
  defaultLineupsSet: Count,
  tasksDone: Count,
  longestCheckStreak: Count,
  gamesPlayed: Count,
  wins: Count,
  longestWinStreak: Count,
  perfectGames: Count,
  bestPerfectInSeries: Count,
  bounceBacks: Count,
  rallyWins: Count,
  seriesWon: Count,
  sweeps: Count,
  reverseSweeps: Count,
  game7Wins: Count,
  ironManWins: Count,
  longestIronManRun: Count,
  winningSeasons: Count,
  goalsReached: Count,
  perfectSeasons: Count,
  // Postseason (2.0). Defaults keep an older server's answer valid.
  huntSeasons: Count.default(0),
  playoffTrips: Count.default(0),
  postseasonWins: Count.default(0),
  finishingStrong: Count.default(0),
  divisionTitles: Count.default(0),
  topSeeds: Count.default(0),
  playoffSeriesWon: Count.default(0),
  brinkComebacks: Count.default(0),
  conferenceChamps: Count.default(0),
  leagueChamps: Count.default(0),
  perfectPostseasons: Count.default(0),
  completeSeasons: Count.default(0),
});

export const Achievements = z.object({ stats: AchievementStats });

/** One team in a standings table. */
export const StandingsRow = z.object({
  /** The player's own team. */
  you: z.boolean(),
  name: z.string(),
  /** null for the player (their badge is their team photo). */
  colors: z.tuple([HexColor, HexColor]).nullable(),
  wins: Count,
  losses: Count,
  winPct: z.number().min(0).max(1),
  /** Behind the table's leader (half games show as .5). */
  gamesBack: z.number().min(0),
  divWins: Count,
  divLosses: Count,
  conferenceWins: Count,
  conferenceLosses: Count,
  runDiff: z.number().int(),
  /** 2.0, from week 6: x clinched a playoff spot, y the division, z Top Seed; e eliminated. */
  mark: z.enum(['x', 'y', 'z', 'e']).nullable(),
});

/** A season's standings: two conferences of three divisions, dealt for that season. */
export const Standings = z.object({
  seasonId: Id,
  seasonNumber: z.number().int().min(1),
  /** Every regular-season game in: the titles are decided. */
  complete: z.boolean(),
  format: z.enum(['classic', 'playoffs']),
  titles: z.object({ division: z.boolean(), conference: z.boolean(), league: z.boolean() }).nullable(),
  conferences: z.array(
    z.object({
      name: z.string(),
      /** Its short form, for division names: "EBC" (EBC Central). */
      abbreviation: z.string(),
      /** The player's conference. */
      yours: z.boolean(),
      /** All 15 teams, best first (the conference title race). */
      rows: z.array(StandingsRow),
      divisions: z.array(z.object({ name: z.string(), yours: z.boolean(), rows: z.array(StandingsRow) })),
    }),
  ),
  /** All 30 teams, best first: the league title race. */
  league: z.array(StandingsRow),
});

export const Career = z.object({
  /** Seasons with at least one decided game. */
  seasonsPlayed: Count,
  wins: Count,
  losses: Count,
  /** null before the first decided game. */
  winPct: z.number().min(0).max(1).nullable(),
  rallyWins: Count,
  seriesWon: Count,
  seriesLost: Count,
  runDifferential: z.number().int(),
  /** The run differential as the account's theme scores it (basketball: points). */
  displayDifferential: z.number().int(),
  /** Win streaks run on across Review Weeks here (they pause, never break). */
  currentWinStreak: Count,
  longestWinStreak: Count,
  /** Seasons finished first in the division / the conference. */
  divisionTitles: Count,
  conferenceTitles: Count,
  /** Seasons finished with the best record in the whole league. */
  leagueTitles: Count,
  /** 2.0: seasons that made the playoffs, and championships won. */
  playoffTrips: Count,
  conferenceChamps: Count,
  leagueChamps: Count,
  bestSeason: z
    .object({ number: z.number().int().min(1), wins: Count, losses: Count, winPct: z.number().min(0).max(1) })
    .nullable(),
});

// ── Playoff bracket (2.0) ─────────────────────────────────────────────────────

export const BracketTeam = z.object({
  you: z.boolean(),
  name: z.string(),
  /** null for the player. */
  colors: z.tuple([HexColor, HexColor]).nullable(),
  seed: Seed,
  /** Regular-season record. */
  wins: Count,
  losses: Count,
});

export const BracketSeries = z.object({
  round: z.enum(PLAYOFF_ROUNDS),
  /** 0 or 1; null for the League Championship. */
  conference: z.number().int().min(0).max(1).nullable(),
  /** The better seed (in the league final, the better record). */
  high: BracketTeam,
  low: BracketTeam,
  highWins: Count,
  lowWins: Count,
  /** Games final so far. */
  played: Count,
  winner: z.enum(['high', 'low']).nullable(),
  /** The player's series. */
  yours: z.boolean(),
});

/** A 2.0 season's bracket (GAME_DESIGN §8a, Team → Playoffs). */
export const Bracket = z.object({
  seasonId: Id,
  seasonNumber: z.number().int().min(1),
  /** Monday of week 10. */
  startsOn: LocalDate,
  /** Before week 10 the seeds are as they stand; then the rounds fill in. */
  status: z.enum(['regularSeason', 'playoffs', 'complete']),
  conferences: z.array(
    z.object({
      name: z.string(),
      abbreviation: z.string(),
      yours: z.boolean(),
      /** The four playoff teams, best seed first (as they stand before week 10). */
      seeds: z.array(BracketTeam),
    }),
  ),
  semifinals: z.array(BracketSeries),
  conferenceFinals: z.array(BracketSeries.nullable()),
  leagueFinal: BracketSeries.nullable(),
  player: SeasonPlayoffs.extend({ alive: z.boolean() }),
});

// ── Task IL ──────────────────────────────────────────────────────────────────

export const InjuredListResponse = z.object({ task: Task });

// ── Errors ───────────────────────────────────────────────────────────────────

export const ERROR_CODES = [
  'UNAUTHORIZED',
  'NOT_FOUND',
  'VALIDATION_FAILED',
  'CONFLICT',
  'GAME_LOCKED',
  'GAME_FINAL',
  'NOT_ELIGIBLE',
  'NO_ALLOWANCE',
  'INVALID_MAKEUP_DATE',
  'IL_MINIMUM',
  'OUT_OF_SEASON',
  'STALE_CHECKOFF',
  'RATE_LIMITED',
] as const;
export type ErrorCode = (typeof ERROR_CODES)[number];

export const ApiError = z.object({
  error: z.object({
    code: z.enum(ERROR_CODES),
    message: z.string(),
    /** Machine-readable cause, e.g. a rules rejection reason like 'AFTER_MIDNIGHT'. */
    reason: z.string().optional(),
    issues: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});

export const Ok = z.object({ ok: z.literal(true) });

/** Deleting an account: the user types their email to confirm. */
export const DeleteAccount = z.object({ confirmEmail: z.string().trim().min(1) });

// ── Reminders ────────────────────────────────────────────────────────────────

export const ReminderPrefs = z.object({
  /** Evening check-in, only when today's game isn't won yet. */
  evening: z.boolean(),
  eveningAt: TimeOfDay,
  /** Around 10:30 p.m., only when a must-hit is still open. */
  lastCall: z.boolean(),
  /** The morning after an appealable loss, before the Rally Cap deadline. */
  rally: z.boolean(),
  /** Friday when next week's card opens, and Sunday evening if it hasn't been opened. */
  plan: z.boolean(),
  /** Each task's own reminder time (Task.remindAt), on days it's in the lineup and not done. */
  tasks: z.boolean(),
  /** Also send reminders by email. */
  email: z.boolean(),
});

export const ReminderSettings = ReminderPrefs.extend({
  /** Whether the server can send email (an email provider is set up). */
  emailAvailable: z.boolean(),
  /** The Web Push public key (VAPID) a device subscribes with. */
  pushKey: z.string().min(1),
  /** Devices currently subscribed to notifications. */
  devices: Count,
});

export const ReminderPrefsPatch = ReminderPrefs.partial();

export const PushSubscription = z.object({
  endpoint: z.url().max(2048),
  keys: z.object({ p256dh: z.string().min(1).max(512), auth: z.string().min(1).max(512) }),
});

export const PushUnsubscribe = z.object({ endpoint: z.url().max(2048) });

export const ReminderTestResult = z.object({ devices: Count, email: z.boolean() });

// ── Admin ────────────────────────────────────────────────────────────────────

/** One account, as the admin page lists it. */
export const AdminAccount = z.object({
  email: z.email(),
  displayName: z.string(),
  /** The team photo (a data: URL), shown as a small badge; null without one. */
  avatar: z.string().nullable(),
  /** When the account was created: its first sign-in. */
  createdAt: Instant,
  /** The last time it used the app, to the hour (null: not since this started being recorded). */
  lastSeenAt: Instant.nullable(),
  theme: z.enum(THEMES),
});
export const AdminAccountList = z.object({ accounts: z.array(AdminAccount) });

/** A read-only SQL query from the admin Query page: one SELECT (or WITH … SELECT). */
export const AdminQuerySort = z.object({
  /** 1-based column position in the result. */
  column: z.number().int().min(1).max(1600),
  dir: z.enum(['asc', 'desc']),
});
export const AdminQueryRequest = z.object({
  sql: z.string().trim().min(1, 'Write a query first.').max(20_000),
  /** 1-based; pages hold 50 rows. */
  page: z.number().int().min(1).default(1),
  sort: AdminQuerySort.nullable().default(null),
});
export const AdminQueryResult = z.object({
  columns: z.array(z.string()),
  /** Every value as Postgres prints it (null stays null); long ones are cut short with "…". */
  rows: z.array(z.array(z.string().nullable())),
  /** Rows in the whole result. */
  total: z.number().int().min(0),
  page: z.number().int().min(1),
  pageSize: z.number().int().min(1),
  /** How long the query took, in milliseconds. */
  ms: z.number().min(0),
});
/** The database's tables and columns, for the Query page's autocomplete. */
export const AdminSchema = z.object({
  tables: z.array(z.object({ name: z.string(), columns: z.array(z.object({ name: z.string(), type: z.string() })) })),
});
export const AdminQueryCsvRequest = AdminQueryRequest.omit({ page: true });
export const AdminQueryCsv = z.object({
  /** The whole result as CSV (UTF-8, header row first), every value in full. */
  csv: z.string(),
  rows: z.number().int().min(0),
  /** True when the result had more rows than a download holds (ADMIN_CSV_MAX_ROWS). */
  clipped: z.boolean(),
});
