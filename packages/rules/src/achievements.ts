// Achievements (badges). Pure: a catalog, the stats they're judged on, those stats worked
// out from an account's history (so a badge is earned for play from before badges existed),
// and a small day-by-day simulator for the demo's Achievements lab.
//
// Every badge is "this stat reached this number", so progress bars come for free and a
// badge can be retuned by changing one number.

import { SERIES_LENGTH, SERIES_PER_SEASON } from './constants';
import { addDays, type LocalDate } from './dates';

/** Easiest to hardest. Rookie badges come in the first days; Hall of Fame takes a year or more. */
export const ACHIEVEMENT_TIERS = ['rookie', 'regular', 'all_star', 'mvp', 'hall_of_fame'] as const;
export type AchievementTier = (typeof ACHIEVEMENT_TIERS)[number];

export const TIER_INFO: Record<AchievementTier, { name: string; blurb: string }> = {
  rookie: { name: 'Rookie', blurb: 'Your first days: getting set up and on the board.' },
  regular: { name: 'Regular', blurb: 'A few weeks in: the habit is forming.' },
  all_star: { name: 'All-Star', blurb: 'A strong month or two: streaks, sweeps and big weeks.' },
  mvp: { name: 'MVP', blurb: 'A season’s work: winning records and goals hit.' },
  hall_of_fame: { name: 'Hall of Fame', blurb: 'A year or more of real dedication.' },
};

/** Everything badges are judged on. Counts are lifetime unless the name says otherwise. */
export interface AchievementStats {
  /** Different days the app was opened (or brought to the front). */
  daysOpened: number;
  /** Longest run of consecutive days with the app opened. */
  longestOpenStreak: number;
  /** A team photo is set. 1 or 0. */
  teamPhoto: number;
  /** Weekdays (0–7) whose default lineup has at least one task. */
  defaultLineupsSet: number;
  /** Tasks checked off in games that went final. */
  tasksDone: number;
  /** Longest run of consecutive days with at least one task checked off. */
  longestCheckStreak: number;
  gamesPlayed: number;
  wins: number;
  longestWinStreak: number;
  /**
   * Perfect games that count for badges: a W with every lineup task done, runs to win of
   * at least PERFECT_FOR_BADGES.minRunsToWin and at least PERFECT_FOR_BADGES.minTasks tasks.
   */
  perfectGames: number;
  /** The most of those perfect games in a single series. */
  bestPerfectInSeries: number;
  /** A W the day after an L. */
  bounceBacks: number;
  rallyWins: number;
  seriesWon: number;
  /** Series won 7–0. */
  sweeps: number;
  /** Series won after trailing 0–3. */
  reverseSweeps: number;
  /** Game 7s won with the series tied 3–3. */
  game7Wins: number;
  /** Series won in a week played as scheduled (an Iron Man week: no Rainouts, no Suspended games). */
  ironManWins: number;
  /** The most Iron Man weeks in a row. */
  longestIronManRun: number;
  /** Finished seasons with more wins than losses. */
  winningSeasons: number;
  /** Seasons whose win goal was reached. */
  goalsReached: number;
  /** Seasons in which every series was won. */
  perfectSeasons: number;
  // Postseason (2.0, GAME_DESIGN §8a). Titles count every season, 1.x ones included.
  /** 2.0 seasons still in the playoff race going into the last regular-season week. */
  huntSeasons: number;
  /** Seasons that made the playoffs (Playoff Trips). */
  playoffTrips: number;
  /** Playoff games won (Exhibition games don't count). */
  postseasonWins: number;
  /** Finished seasons with a winning record after being eliminated or knocked out (7+ games). */
  finishingStrong: number;
  /** Best record in the division. */
  divisionTitles: number;
  /** Best record in the conference (1.x conference titles). */
  topSeeds: number;
  /** Playoff series won. */
  playoffSeriesWon: number;
  /** Playoff series won after trailing 1–3. */
  brinkComebacks: number;
  conferenceChamps: number;
  leagueChamps: number;
  /** Seasons with all 21 playoff games won. */
  perfectPostseasons: number;
  /** Seasons with the league's Best Record and the League Championship. */
  completeSeasons: number;
}

export type AchievementMetric = keyof AchievementStats;

/**
 * What a perfect game needs to count for badges, so a day of one or two big tasks can't
 * rack them up: runs to win of 5 or more, and at least 3 tasks in the lineup.
 */
export const PERFECT_FOR_BADGES = { minRunsToWin: 5, minTasks: 3 } as const;

export interface Achievement {
  id: string;
  name: string;
  tier: AchievementTier;
  /** What it takes, in the player's words. */
  description: string;
  /** A short glyph for the medal. */
  icon: string;
  metric: AchievementMetric;
  target: number;
}

const a = (
  id: string,
  tier: AchievementTier,
  name: string,
  icon: string,
  metric: AchievementMetric,
  target: number,
  description: string,
): Achievement => ({ id, tier, name, icon, metric, target, description });

export const ACHIEVEMENTS: readonly Achievement[] = [
  // Rookie: the first few days.
  a('first-pitch', 'rookie', 'First Pitch', '⚾', 'daysOpened', 1, 'Open the app for the first time.'),
  a('team-colors', 'rookie', 'Team Colors', '🎨', 'teamPhoto', 1, 'Add a team photo.'),
  a('game-plan', 'rookie', 'Game Plan', '📋', 'defaultLineupsSet', 7, 'Set a default lineup for all seven weekdays.'),
  a('on-the-board', 'rookie', 'On the Board', '✅', 'wins', 1, 'Win your first game.'),
  a('warm-up', 'rookie', 'Warm-Up', '🔥', 'tasksDone', 25, 'Check off 25 tasks.'),
  a('on-a-roll', 'rookie', 'On a Roll', '✔️', 'longestCheckStreak', 7, 'Check off at least one task every day for a week.'),

  // Regular: a few weeks in.
  a('series-winner', 'regular', 'Series Winner', '🏆', 'seriesWon', 1, 'Win your first series.'),
  a('hot-hand', 'regular', 'Hot Hand', '🖐️', 'longestWinStreak', 3, 'Win 3 games in a row.'),
  a('regular', 'regular', 'Regular', '📅', 'longestOpenStreak', 7, 'Open the app 7 days in a row.'),
  a('rally-believer', 'regular', 'Rally Cap Believer', '🧢', 'rallyWins', 1, 'Turn a loss into a win with a Rally Cap.'),
  a('shake-it-off', 'regular', 'Shake It Off', '💪', 'bounceBacks', 5, 'Win the day after a loss, 5 times.'),
  a('workhorse', 'regular', 'Workhorse', '🐴', 'tasksDone', 100, 'Check off 100 tasks.'),
  a('perfect-game', 'regular', 'Perfect Game', '💯', 'perfectGames', 5, 'Play 5 perfect games: every task done, with 5+ runs to win and 3+ tasks.'),

  // All-Star: a strong month or two.
  a('sweep', 'all_star', 'Sweep', '🧹', 'sweeps', 1, 'Win every game of a series: 7–0, or 6–0 with an off day.'),
  a('iron-man', 'all_star', 'Iron Man', '🦾', 'ironManWins', 1, 'Win a series in a week played as scheduled: no Rainouts, no Suspended games.'),
  a('sharp', 'all_star', 'Sharp', '✨', 'perfectGames', 15, 'Play 15 perfect games (5+ runs to win, 3+ tasks).'),
  a('on-fire', 'all_star', 'On Fire', '☄️', 'longestWinStreak', 10, 'Win 10 games in a row.'),
  a('game-seven', 'all_star', 'Game 7', '7️⃣', 'game7Wins', 1, 'Win a Game 7 with the series tied 3–3.'),
  a('every-day-player', 'all_star', 'Every Day Player', '🗓️', 'longestOpenStreak', 30, 'Open the app 30 days in a row.'),
  a('locked-in', 'all_star', 'Locked In', '🔒', 'bestPerfectInSeries', 5, 'Play 5 perfect games (5+ runs to win, 3+ tasks) in one series.'),
  a('contender', 'all_star', 'Contender', '🥇', 'seriesWon', 5, 'Win 5 series.'),
  a('grinder', 'all_star', 'Grinder', '⚙️', 'tasksDone', 500, 'Check off 500 tasks.'),
  a('habit-formed', 'all_star', 'Habit Formed', '🧠', 'longestCheckStreak', 30, 'Check off at least one task every day for 30 days.'),

  // MVP: a season's work.
  a('reverse-sweep', 'mvp', 'Reverse Sweep', '🔄', 'reverseSweeps', 1, 'Win a series after trailing 0–3.'),
  a('winning-season', 'mvp', 'Winning Season', '📈', 'winningSeasons', 1, 'Finish a season with more wins than losses.'),
  a('goal-getter', 'mvp', 'Goal Getter', '🎯', 'goalsReached', 1, 'Reach your season win goal.'),
  a('unstoppable', 'mvp', 'Unstoppable', '🚀', 'longestWinStreak', 20, 'Win 20 games in a row.'),
  a('thousand-club', 'mvp', 'Thousand Club', '🔢', 'tasksDone', 1000, 'Check off 1,000 tasks.'),
  a('precision', 'mvp', 'Precision', '💎', 'perfectGames', 50, 'Play 50 perfect games (5+ runs to win, 3+ tasks).'),
  a('ironclad', 'mvp', 'Ironclad', '🛡️', 'longestIronManRun', 4, 'Play 4 Iron Man weeks in a row: a month with no Rainouts or Suspended games.'),
  a('century', 'mvp', 'Century', '🏃', 'longestCheckStreak', 100, 'Check off at least one task every day for 100 days.'),

  // Hall of Fame: a year or more.
  a('perfect-season', 'hall_of_fame', 'Perfect Season', '👑', 'perfectSeasons', 1, 'Win every series in a season.'),
  a('dynasty', 'hall_of_fame', 'Dynasty', '🏛️', 'winningSeasons', 4, 'Have 4 winning seasons: a full year of them.'),
  a('iron-horse', 'hall_of_fame', 'Iron Horse', '🐎', 'daysOpened', 365, 'Open the app on 365 different days.'),
  a('untouchable', 'hall_of_fame', 'Untouchable', '🌟', 'longestWinStreak', 30, 'Win 30 games in a row.'),
  a('legend', 'hall_of_fame', 'Legend', '🏅', 'tasksDone', 5000, 'Check off 5,000 tasks.'),

  // Postseason (2.0): one or more in every tier.
  a('in-the-hunt', 'rookie', 'In the Hunt', '✋', 'huntSeasons', 1, 'Still be in the playoff race going into the last week of the regular season.'),
  a('punched-ticket', 'regular', 'Punched Your Ticket', '🎟️', 'playoffTrips', 1, 'Make the playoffs.'),
  a('postseason-w', 'regular', 'Postseason W', '✌️', 'postseasonWins', 1, 'Win a playoff game.'),
  a('finishing-strong', 'regular', 'Finishing Strong', '🏁', 'finishingStrong', 1, 'Win more games than you lose after you’re out of the playoff race (at least 7 games).'),
  a('division-champs', 'all_star', 'Division Champs', '🎖️', 'divisionTitles', 1, 'Win a division title.'),
  a('top-seed', 'all_star', 'Top Seed', '🔝', 'topSeeds', 1, 'Finish with the best record in your conference.'),
  a('advancing', 'all_star', 'Advancing', '⏭️', 'playoffSeriesWon', 1, 'Win a playoff series.'),
  a('conference-champs', 'mvp', 'Conference Champs', '🥈', 'conferenceChamps', 1, 'Win a Conference Championship Series.'),
  a('league-champs', 'mvp', 'League Champs', '💍', 'leagueChamps', 1, 'Win the League Championship Series.'),
  a('back-from-the-brink', 'mvp', 'Back from the Brink', '🧗', 'brinkComebacks', 1, 'Win a playoff series after trailing 1–3.'),
  a('perfect-postseason', 'hall_of_fame', 'Perfect Postseason', '💫', 'perfectPostseasons', 1, 'Win all 21 playoff games in a season.'),
  a('complete-season', 'hall_of_fame', 'Complete Season', '🏔️', 'completeSeasons', 1, 'Have the league’s best record and win the League Championship Series in the same season.'),
];

/** Postseason badges: they come with 2.0, so the badge screen can group them. */
export const POSTSEASON_BADGES: readonly string[] = [
  'in-the-hunt',
  'punched-ticket',
  'postseason-w',
  'finishing-strong',
  'division-champs',
  'top-seed',
  'advancing',
  'conference-champs',
  'league-champs',
  'back-from-the-brink',
  'perfect-postseason',
  'complete-season',
];

export interface AchievementProgress {
  achievement: Achievement;
  earned: boolean;
  /** Toward the target, capped at it. */
  current: number;
}

export function evaluateAchievements(stats: AchievementStats): AchievementProgress[] {
  return ACHIEVEMENTS.map((achievement) => {
    const value = stats[achievement.metric];
    return { achievement, earned: value >= achievement.target, current: Math.min(value, achievement.target) };
  });
}

/** Badges earned in `after` that weren't in `before`, catalog order. */
export function newlyEarned(before: AchievementStats, after: AchievementStats): Achievement[] {
  const had = new Set(evaluateAchievements(before).filter((p) => p.earned).map((p) => p.achievement.id));
  return evaluateAchievements(after)
    .filter((p) => p.earned && !had.has(p.achievement.id))
    .map((p) => p.achievement);
}

export const EMPTY_STATS: AchievementStats = {
  daysOpened: 0,
  longestOpenStreak: 0,
  teamPhoto: 0,
  defaultLineupsSet: 0,
  tasksDone: 0,
  longestCheckStreak: 0,
  gamesPlayed: 0,
  wins: 0,
  longestWinStreak: 0,
  perfectGames: 0,
  bestPerfectInSeries: 0,
  bounceBacks: 0,
  rallyWins: 0,
  seriesWon: 0,
  sweeps: 0,
  reverseSweeps: 0,
  game7Wins: 0,
  ironManWins: 0,
  longestIronManRun: 0,
  winningSeasons: 0,
  goalsReached: 0,
  perfectSeasons: 0,
  huntSeasons: 0,
  playoffTrips: 0,
  postseasonWins: 0,
  finishingStrong: 0,
  divisionTitles: 0,
  topSeeds: 0,
  playoffSeriesWon: 0,
  brinkComebacks: 0,
  conferenceChamps: 0,
  leagueChamps: 0,
  perfectPostseasons: 0,
  completeSeasons: 0,
};

// ── From history ─────────────────────────────────────────────────────────────

/** An account's history, as the API and the demo store it, boiled down to what badges need. */
export interface AchievementHistory {
  /** Local dates the app was used on, any order, duplicates allowed. */
  openDays: readonly LocalDate[];
  teamPhoto: boolean;
  /** Weekdays (0–7) whose default lineup has at least one task. */
  defaultLineupsSet: number;
  /** Every final game. */
  games: readonly {
    seriesId: string;
    gameNumber: number;
    playedDate: LocalDate;
    slot: number;
    /** null: a no-decision. */
    result: 'W' | 'L' | null;
    /** The week's off day (a no-decision with no lineup). */
    off?: boolean;
    rally: boolean;
    tasksDone: number;
    /** Every lineup task done. */
    allDone: boolean;
    /** The game's runs to win. */
    threshold: number;
    /** Tasks in its lineup. */
    lineupSize: number;
  }[];
  /**
   * Every series that's decided (won or lost, from the 4th W or L on, even with games still
   * to play that week) or finished. `ironMan` is null until the week has finished.
   */
  series: readonly {
    id: string;
    startDate: LocalDate;
    result: 'won' | 'lost' | null;
    wins: number;
    ironMan: boolean | null;
    /** A playoff series (2.0 weeks 10–12, not Exhibition). */
    playoff?: boolean;
  }[];
  seasons: readonly {
    wins: number;
    losses: number;
    winGoal: number | null;
    /** Played out (in its Review Week, or later). */
    finished: boolean;
    seriesWon: number;
    seriesLost: number;
    /** Regular-season titles once decided (1.x seasons too): best record in the division, conference, league. */
    titles?: { division: boolean; topSeed: boolean; bestRecord: boolean } | null;
    /** 2.0 seasons. */
    playoffs?: {
      /** Not eliminated going into the last regular-season week. */
      inHunt: boolean;
      qualified: boolean;
      conferenceChampion: boolean;
      leagueChampion: boolean;
      /** Decided playoff games (Exhibition not included). */
      playoffWins: number;
      /** From being eliminated (the e mark) or knocked out to the end of week 12; null if never out. */
      afterOut: { wins: number; losses: number } | null;
    } | null;
  }[];
}

/** Games it takes to earn Finishing Strong after being out of the race. */
export const FINISHING_STRONG_MIN_GAMES = 7;
/** Playoff games in a season: three best-of-7s, every game played. */
export const PLAYOFF_GAMES = 21;

/**
 * The longest run of consecutive dates in `dates`. A `bridge` date (an off day) between two
 * dates keeps the run going without adding to it.
 */
function longestRun(dates: Iterable<LocalDate>, bridge: ReadonlySet<LocalDate> = new Set()): number {
  const sorted = [...new Set(dates)].sort();
  let best = 0;
  let run = 0;
  let prev: LocalDate | null = null;
  for (const d of sorted) {
    let next = prev === null ? null : addDays(prev, 1);
    while (next !== null && next < d && bridge.has(next)) next = addDays(next, 1);
    run = next === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  return best;
}

/**
 * Badge stats from an account's history. The same rules as the simulator: a perfect game
 * is a W with every lineup task done (not a Rally W); win streaks and bounce-backs follow
 * decided games in order, skipping no-decisions; a series counts once it's decided.
 */
export function achievementStatsFromHistory(h: AchievementHistory): AchievementStats {
  const games = [...h.games].sort((a, b) => (a.playedDate === b.playedDate ? a.slot - b.slot : a.playedDate < b.playedDate ? -1 : 1));
  const s: AchievementStats = { ...EMPTY_STATS };

  const openDays = new Set(h.openDays);
  s.daysOpened = openDays.size;
  s.longestOpenStreak = longestRun(openDays);
  s.teamPhoto = h.teamPhoto ? 1 : 0;
  s.defaultLineupsSet = h.defaultLineupsSet;
  s.tasksDone = games.reduce((n, g) => n + g.tasksDone, 0);
  // An off day has no lineup, so it neither breaks nor extends the check-off streak.
  const offDates = new Set(games.filter((g) => g.off === true).map((g) => g.playedDate));
  s.longestCheckStreak = longestRun(
    games.filter((g) => g.tasksDone > 0).map((g) => g.playedDate),
    offDates,
  );

  const perfect = (g: (typeof games)[number]) =>
    g.result === 'W' &&
    !g.rally &&
    g.allDone &&
    g.threshold >= PERFECT_FOR_BADGES.minRunsToWin &&
    g.lineupSize >= PERFECT_FOR_BADGES.minTasks;
  let streak = 0;
  let last: 'W' | 'L' | null = null;
  const perfectBySeries = new Map<string, number>();
  for (const g of games) {
    if (g.result === null) continue;
    s.gamesPlayed += 1;
    if (g.result === 'W') {
      s.wins += 1;
      streak += 1;
      s.longestWinStreak = Math.max(s.longestWinStreak, streak);
      if (last === 'L') s.bounceBacks += 1;
      if (g.rally) s.rallyWins += 1;
      if (perfect(g)) {
        s.perfectGames += 1;
        const n = (perfectBySeries.get(g.seriesId) ?? 0) + 1;
        perfectBySeries.set(g.seriesId, n);
        s.bestPerfectInSeries = Math.max(s.bestPerfectInSeries, n);
      }
    } else {
      streak = 0;
    }
    last = g.result;
  }

  // Iron Man weeks in a row: finished weeks in order; one that wasn't Iron Man ends the run.
  let ironRun = 0;
  for (const sr of [...h.series].sort((a, b) => (a.startDate < b.startDate ? -1 : a.startDate > b.startDate ? 1 : 0))) {
    if (sr.ironMan === null) continue;
    ironRun = sr.ironMan ? ironRun + 1 : 0;
    s.longestIronManRun = Math.max(s.longestIronManRun, ironRun);
  }

  for (const sr of h.series) {
    if (sr.result !== 'won') continue;
    if (sr.ironMan) s.ironManWins += 1;
    s.seriesWon += 1;
    // Every game won: 7–0, or 6–0 in a week with an off day.
    const offGames = games.filter((g) => g.seriesId === sr.id && g.off === true).length;
    if (sr.wins === SERIES_LENGTH - offGames) s.sweeps += 1;
    const byNumber = new Map(games.filter((g) => g.seriesId === sr.id).map((g) => [g.gameNumber, g.result]));
    if ([1, 2, 3].every((n) => byNumber.get(n) === 'L')) s.reverseSweeps += 1;
    const firstSixWins = [1, 2, 3, 4, 5, 6].filter((n) => byNumber.get(n) === 'W').length;
    const firstSixLosses = [1, 2, 3, 4, 5, 6].filter((n) => byNumber.get(n) === 'L').length;
    if (firstSixWins === 3 && firstSixLosses === 3 && byNumber.get(7) === 'W') s.game7Wins += 1;
    if (sr.playoff) {
      s.playoffSeriesWon += 1;
      // Trailing 1–3 at any point, in game order.
      let w = 0;
      let l = 0;
      for (const n of [1, 2, 3, 4, 5, 6, 7]) {
        const r = byNumber.get(n);
        if (r === 'W') w++;
        else if (r === 'L') l++;
        if (w === 1 && l === 3) {
          s.brinkComebacks += 1;
          break;
        }
      }
    }
  }
  const playoffSeries = new Set(h.series.filter((sr) => sr.playoff).map((sr) => sr.id));
  s.postseasonWins = games.filter((g) => g.result === 'W' && playoffSeries.has(g.seriesId)).length;

  for (const se of h.seasons) {
    // A goal counts the day it's reached; the others wait for the season to finish.
    if (se.winGoal !== null && se.wins >= se.winGoal) s.goalsReached += 1;
    if (!se.finished) continue;
    if (se.wins > se.losses) s.winningSeasons += 1;
    if (se.seriesWon > 0 && se.seriesLost === 0) s.perfectSeasons += 1;
  }
  for (const se of h.seasons) {
    // Titles and playoff results count as soon as they're decided.
    if (se.titles?.division) s.divisionTitles += 1;
    if (se.titles?.topSeed) s.topSeeds += 1;
    const p = se.playoffs;
    if (!p) continue;
    if (p.inHunt) s.huntSeasons += 1;
    if (p.qualified) s.playoffTrips += 1;
    if (p.conferenceChampion) s.conferenceChamps += 1;
    if (p.leagueChampion) s.leagueChamps += 1;
    if (p.leagueChampion && p.playoffWins >= PLAYOFF_GAMES) s.perfectPostseasons += 1;
    if (p.leagueChampion && se.titles?.bestRecord) s.completeSeasons += 1;
    const out = p.afterOut;
    if (se.finished && out && out.wins > out.losses && out.wins + out.losses >= FINISHING_STRONG_MIN_GAMES) s.finishingStrong += 1;
  }
  return s;
}

// ── Simulator (for the lab) ──────────────────────────────────────────────────

/** Lifetime stats plus where the player is in the current series and season. */
export interface AchievementSim {
  stats: AchievementStats;
  openStreak: number;
  /** Consecutive days with at least one check-off, up to today. */
  checkStreak: number;
  winStreak: number;
  /** Iron Man weeks in a row so far. */
  ironManRun: number;
  lastResult: 'W' | 'L' | null;
  /** This series so far, in order. */
  series: ('W' | 'L')[];
  perfectInSeries: number;
  /** This season so far. */
  season: { wins: number; losses: number; seriesWon: number; seriesPlayed: number };
  /** The season win goal (the lab's default is a realistic 50 of 84). */
  winGoal: number;
}

export function newSim(stats: AchievementStats = EMPTY_STATS, winGoal = 50): AchievementSim {
  return {
    stats: { ...stats },
    openStreak: Math.min(stats.longestOpenStreak, stats.daysOpened),
    checkStreak: 0,
    winStreak: 0,
    ironManRun: 0,
    lastResult: null,
    series: [],
    perfectInSeries: 0,
    season: { wins: 0, losses: 0, seriesWon: 0, seriesPlayed: 0 },
    winGoal,
  };
}

export type SimDay =
  /** A day the app was opened but no game was played (or just the open). */
  | { kind: 'open' }
  /** A game day: opened, played and decided. */
  | { kind: 'game'; result: 'W' | 'L'; perfect?: boolean; rally?: boolean; tasks?: number };

/** One more day. A game day counts as an app open too. Pure: returns a new sim. */
export function simulateDay(sim: AchievementSim, day: SimDay): AchievementSim {
  const s: AchievementStats = { ...sim.stats };
  let { openStreak, checkStreak, winStreak, ironManRun, lastResult, perfectInSeries } = sim;
  let series = sim.series;
  let season = { ...sim.season };

  s.daysOpened += 1;
  openStreak += 1;
  s.longestOpenStreak = Math.max(s.longestOpenStreak, openStreak);

  // An open with nothing checked off ends the check-off streak.
  if (day.kind === 'open') checkStreak = 0;

  if (day.kind === 'game') {
    const won = day.result === 'W';
    const perfect = won && day.perfect === true && day.rally !== true;
    const tasks = day.tasks ?? (perfect ? 6 : won ? 4 : 2);
    s.gamesPlayed += 1;
    s.tasksDone += tasks;
    checkStreak = tasks > 0 ? checkStreak + 1 : 0;
    s.longestCheckStreak = Math.max(s.longestCheckStreak, checkStreak);
    if (won) {
      s.wins += 1;
      winStreak += 1;
      s.longestWinStreak = Math.max(s.longestWinStreak, winStreak);
      if (lastResult === 'L') s.bounceBacks += 1;
      if (day.rally) s.rallyWins += 1;
      if (perfect) {
        s.perfectGames += 1;
        perfectInSeries += 1;
        s.bestPerfectInSeries = Math.max(s.bestPerfectInSeries, perfectInSeries);
      }
      season.wins += 1;
    } else {
      winStreak = 0;
      season.losses += 1;
    }
    lastResult = day.result;
    series = [...series, day.result];

    if (series.length === SERIES_LENGTH) {
      const w = series.filter((r) => r === 'W').length;
      const wonSeries = w >= 4;
      if (wonSeries) {
        s.seriesWon += 1;
        season.seriesWon += 1;
        if (w === SERIES_LENGTH) s.sweeps += 1;
        if (series.slice(0, 3).every((r) => r === 'L')) s.reverseSweeps += 1;
        const firstSix = series.slice(0, 6).filter((r) => r === 'W').length;
        if (firstSix === 3 && series[6] === 'W') s.game7Wins += 1;
      }
      // Every simulated week is played as scheduled: an Iron Man week.
      if (wonSeries) s.ironManWins += 1;
      ironManRun += 1;
      s.longestIronManRun = Math.max(s.longestIronManRun, ironManRun);
      season.seriesPlayed += 1;
      series = [];
      perfectInSeries = 0;

      if (season.seriesPlayed === SERIES_PER_SEASON) {
        if (season.wins > season.losses) s.winningSeasons += 1;
        if (season.wins >= sim.winGoal) s.goalsReached += 1;
        if (season.seriesWon === SERIES_PER_SEASON) s.perfectSeasons += 1;
        season = { wins: 0, losses: 0, seriesWon: 0, seriesPlayed: 0 };
      }
    }
  }

  return { ...sim, stats: s, openStreak, checkStreak, winStreak, ironManRun, lastResult, series, perfectInSeries, season };
}

/** A day with the app left closed: the open streak ends. */
export function skipDay(sim: AchievementSim): AchievementSim {
  return { ...sim, openStreak: 0, checkStreak: 0 };
}
