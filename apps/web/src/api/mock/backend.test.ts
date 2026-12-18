import { addDays, evaluateGame, startOfWeek, lineupThreshold, scoreline, seriesStatus, type LineupRole } from '@7gs/rules';
import { describe, expect, it } from 'vitest';
import { ApiError, withResponseValidation, type ApiClient } from '../client';
import { createMockApi } from './index';
import { SCENARIOS, type ScenarioName } from './db';
import { scenarioDates } from './seed';

// Friday 2 October 2026, noon in Chicago.
const REAL_NOW = Date.parse('2026-10-02T17:00:00Z');
const TZ = 'America/Chicago';
const DAY = 86_400_000;

function setup(scenario: ScenarioName = 'midseason') {
  let realNow = REAL_NOW;
  const { api, backend } = createMockApi({
    storage: null,
    realNow: () => realNow,
    timeZone: TZ,
    scenario,
    fresh: true,
  });
  const client: ApiClient = withResponseValidation(api);
  return {
    api: client,
    backend,
    /** Moves the device clock (and so the demo clock) forward. */
    tick: (ms: number) => {
      realNow += ms;
    },
  };
}

function project(game: { entries: { points: number; required: boolean; role: LineupRole; completedAt: string | null; partial: boolean }[]; threshold: number; minTasks: number | null }) {
  return evaluateGame(
    game.entries.map((e) => ({ ...e, completed: e.completedAt !== null })),
    { threshold: game.threshold, minTasks: game.minTasks },
  );
}

async function expectApiError(promise: Promise<unknown>, code: string, reason?: string) {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiError);
  expect((error as ApiError).code).toBe(code);
  if (reason) expect((error as ApiError).reason).toBe(reason);
}

describe('mock backend seeds', () => {
  it.each(SCENARIOS)('%s returns contract-valid data from every read endpoint', async (scenario) => {
    const { api } = setup(scenario);
    const me = await api.call('getMe');
    const today = await api.call('getToday');
    await api.call('getCalendar');
    await api.call('listTasks');
    const starters = await api.call('listStarters');
    const series = await api.call('getCurrentSeries');
    const season = await api.call('getCurrentSeason');
    expect(me.today).toBe(today.date);
    expect(starters.starters).toHaveLength(7);
    for (const game of today.games) await api.call('getGame', { params: { gameId: game.id } });
    if (series) await api.call('getSeries', { params: { seriesId: series.id } });
    if (season) await api.call('getSeason', { params: { seasonId: season.id } });
    if (season) await api.call('getBracket', { params: { seasonId: season.id } });
  });

  it('deletes the signed-in account after the email is typed to confirm', async () => {
    const { api } = setup();
    const me = await api.call('getMe');
    await expectApiError(api.call('deleteMe', { body: { confirmEmail: 'nope@example.com' } }), 'VALIDATION_FAILED');
    expect(await api.call('deleteMe', { body: { confirmEmail: me.email.toUpperCase() } })).toEqual({ ok: true });
    await expectApiError(api.call('getMe'), 'UNAUTHORIZED');
    const link = await api.call('requestMagicLink', { body: { email: me.email } });
    const again = await api.call('verifyMagicLink', { body: { token: link.devToken!, timezone: TZ } });
    expect('isNewUser' in again && again.isNewUser).toBe(true);
  });

  it('pins each scenario to its weekday near the real date', () => {
    expect(scenarioDates('midseason', '2026-10-02').demoToday).toBe('2026-10-02');
    expect(scenarioDates('midseason', '2026-10-05').demoToday).toBe('2026-10-02');
    expect(scenarioDates('midseason', '2026-10-07').demoToday).toBe('2026-10-09');
    expect(scenarioDates('doubleheader', '2026-10-02').demoToday).toBe('2026-10-03');
  });

  it('midseason: a series partway through with a live game, a rally win and a doubleheader ahead', async () => {
    const { api } = setup('midseason');
    const today = await api.call('getToday');
    expect(today.date).toBe('2026-10-02');
    expect(today.position).toMatchObject({ phase: 'season', seriesNumber: 10, gameNumber: 5 });
    expect(today.games).toHaveLength(1);

    const game = today.games[0]!;
    // Runs to win 7 (must-hits 5 plus half of the other 3, rounded up), plus 1 for Thursday's
    // missed one-off, carried over as a pinch hitter.
    expect(game).toMatchObject({ status: 'live', starterName: 'Friday Finisher', threshold: 8, runs: 3, editPolicy: 'additions_only' });
    expect(game.lockedAt).not.toBeNull();
    expect(game.entries.find((e) => e.taskName === 'Renew passport')).toMatchObject({
      role: 'lineup',
      required: true,
      carriedOver: true,
      completedAt: null,
    });
    expect(game.entries.find((e) => e.taskName === 'Renew passport')?.pinchHitAt).not.toBeNull();
    const projection = project(game);
    expect(projection).toMatchObject({ runsNeeded: 5, missedRequired: 2, result: 'L' });

    const series = today.series!;
    const byNumber = (n: number) => series.games.find((g) => g.gameNumber === n)!;
    expect(byNumber(1)).toMatchObject({ result: 'W', resultDetail: 'clean' });
    expect(byNumber(2)).toMatchObject({ result: 'L', resultDetail: 'forfeit' });
    expect(byNumber(3)).toMatchObject({ postponed: true, playedDate: '2026-10-03', slot: 2, status: 'scheduled' });
    expect(byNumber(4)).toMatchObject({ result: 'W', resultDetail: 'rally' });
    expect(seriesStatus(series.games).label).toBe('Leads 2–1');

    const thursday = await api.call('getGame', { params: { gameId: byNumber(4).id } });
    // Short and the one-off missed: 20 − 5 (missed must-hit) = 15%.
    expect(thursday.rally).toMatchObject({ hit: true, roll: 7, oddsPct: 10 });
    expect(thursday).toMatchObject({ threshold: 6, missedRequired: 1 });

    // Saturday's bench bat was promoted after the week locked: runs to win 4 → 5.
    const saturday = await api.call('getGame', { params: { gameId: byNumber(6).id } });
    expect(saturday.threshold).toBe(5);
    expect(saturday.entries.find((e) => e.taskName === 'Practice Spanish')).toMatchObject({ role: 'lineup', required: true });

    const tasks = (await api.call('listTasks')).tasks;
    expect(tasks.filter((t) => t.status === 'active')).toHaveLength(9);
    expect(tasks.find((t) => t.kind === 'one_off')).toMatchObject({ name: 'Renew passport', status: 'active', carryover: true });
    expect(tasks.find((t) => t.status === 'injured')).toMatchObject({ name: 'Guitar practice', ilMinUntil: '2026-10-03' });
    expect(tasks.find((t) => t.status === 'retired')?.name).toBe('Cold shower');

    // October's Rally Cap went on Thursday's game; Wednesday's rainout used September's.
    const me = await api.call('getMe');
    expect(me.allowances).toMatchObject({ month: '2026-10', rallyTokens: 0 });
    expect(me.allowances.rainouts).toBe(2 + (me.allowances.ironManBonusHeld ? 1 : 0));
  });

  it('doubleheader: two games today, game 2 is the makeup, and the series is at clinch', async () => {
    const { api } = setup('doubleheader');
    const today = await api.call('getToday');
    expect(today.date).toBe('2026-10-03');
    expect(today.games.map((g) => [g.slot, g.gameNumber, g.postponed])).toEqual([
      [1, 6, false],
      [2, 3, true],
    ]);
    expect(today.games[0]!.lockedAt).toBeNull();
    expect(today.games[1]!).toMatchObject({ status: 'live', runs: 2 });
    expect(seriesStatus(today.series!.games)).toMatchObject({ label: 'Leads 3–1', situation: 'clinch' });
  });

  it('starts early from Spring Training: the days left this week count, but not as a series', async () => {
    // Demo Thursday; Opening Day is Monday. Thursday to Sunday become the Head Start.
    const pre = setup('preseason');
    const me = await pre.api.call('startHeadStart');
    expect(me.headStartFrom).toBe(me.today);
    expect(me.position).toMatchObject({ phase: 'season', seasonNumber: 1, seriesNumber: 0, gameNumber: 4 });

    const today = await pre.api.call('getToday');
    expect(today.games).toHaveLength(1);
    expect(today.series).toMatchObject({ number: 0, result: null });
    const weeks = (await pre.api.call('listWeeks')).weeks;
    expect(weeks[0]).toMatchObject({ label: 'current' });
    const card = await pre.api.call('getWeek', { params: { startDate: weeks[0]!.startDate } });
    expect(card.games).toHaveLength(4);

    // 84 + 4 Head Start games; the goal stays open until Opening Day.
    const season = (await pre.api.call('getCurrentSeason'))!;
    expect(season).toMatchObject({ status: 'active', startDate: me.today });
    await expectApiError(pre.api.call('updateSeason', { params: { seasonId: season.id }, body: { winGoal: 89 } }), 'VALIDATION_FAILED');
    expect((await pre.api.call('updateSeason', { params: { seasonId: season.id }, body: { winGoal: 60 } })).winGoal).toBe(60);
    await expectApiError(pre.api.call('startHeadStart'), 'NOT_ELIGIBLE', 'NOT_PRESEASON');

    // Monday: Series 1 opens 0–0 and the four Head Start games are in the season record.
    pre.backend.advance(4 * DAY);
    expect((await pre.api.call('getToday')).position).toMatchObject({ seriesNumber: 1, gameNumber: 1 });
    expect(await pre.api.call('getCurrentSeries')).toMatchObject({ number: 1, wins: 0, losses: 0 });
    const after = (await pre.api.call('getCurrentSeason'))!;
    expect(after.wins + after.losses + after.noDecisions).toBe(4);
    expect(after).toMatchObject({ seriesWon: 0, seriesLost: 0 });
  });

  it('preseason and offseason have no games today', async () => {
    const pre = setup('preseason');
    const preToday = await pre.api.call('getToday');
    expect(preToday).toMatchObject({ games: [], series: null, position: { phase: 'preseason', daysUntilOpeningDay: 4 } });
    expect(await pre.api.call('getCurrentSeason')).toMatchObject({ number: 1, status: 'upcoming', winGoal: null });

    const off = setup('offseason');
    const offToday = await off.api.call('getToday');
    expect(offToday).toMatchObject({ games: [], series: null, position: { phase: 'offseason', seasonNumber: 1 } });
    const season = await off.api.call('getCurrentSeason');
    expect(season).toMatchObject({ status: 'offseason', winGoal: 55 });
    expect(season!.wins + season!.losses).toBe(84);
    expect(season!.seriesWon + season!.seriesLost).toBe(12);
  });
});

describe('mock backend game day', () => {
  it('check-off → projection → finalize at midnight', async () => {
    const { api, backend, tick } = setup('midseason');
    const game = (await api.call('getToday')).games[0]!;
    const deepWork = game.entries.find((e) => e.taskName === 'Deep work block')!;
    const passport = game.entries.find((e) => e.taskName === 'Renew passport')!;

    await api.call('completeEntry', {
      params: { gameId: game.id, entryId: passport.id },
      body: { clientAt: backend.now().toISOString() },
    });
    const after = await api.call('completeEntry', {
      params: { gameId: game.id, entryId: deepWork.id },
      body: { clientAt: backend.now().toISOString() },
    });
    expect(after.runs).toBe(7);
    expect(project(after)).toMatchObject({ result: 'L', runsNeeded: 1, missedRequired: 0 });
    const walk = game.entries.find((e) => e.taskName === 'Evening walk')!;
    const won = await api.call('completeEntry', {
      params: { gameId: game.id, entryId: walk.id },
      body: { clientAt: backend.now().toISOString() },
    });
    expect(won.runs).toBe(8);
    expect(project(won)).toMatchObject({ result: 'W', runsNeeded: 0, missedRequired: 0 });

    // Repeating a check-off is idempotent.
    const again = await api.call('completeEntry', {
      params: { gameId: game.id, entryId: deepWork.id },
      body: { clientAt: backend.now().toISOString() },
    });
    expect(again.entries.find((e) => e.id === deepWork.id)?.completedAt).toBe(
      after.entries.find((e) => e.id === deepWork.id)?.completedAt,
    );

    // Friday 11:50 p.m.: still live; Saturday 12:20 a.m.: final (games go final at midnight).
    tick(5 * 60 * 60 * 1000 + 10 * 60 * 1000);
    expect((await api.call('getGame', { params: { gameId: game.id } })).status).toBe('live');
    tick(30 * 60 * 1000);
    const final = await api.call('getGame', { params: { gameId: game.id } });
    expect(final).toMatchObject({ status: 'final', result: 'W', resultDetail: 'clean', runs: 8 });
    // The one-off was done in a game that went final, so it retires.
    expect((await api.call('listTasks')).tasks.find((t) => t.name === 'Renew passport')).toMatchObject({ status: 'retired', carryover: false });
    // Noon the next day, Chicago time.
    expect(final.rallyDeadline).toBe('2026-10-03T17:00:00.000Z');

    const today = await api.call('getToday');
    expect(today.date).toBe('2026-10-03');
    expect(today.games).toHaveLength(2);
    expect(seriesStatus(today.series!.games).label).toBe('Leads 3–1');
  });

  it('rejects check-offs made after midnight with STALE_CHECKOFF', async () => {
    const { api, backend, tick } = setup('midseason');
    const game = (await api.call('getToday')).games[0]!;
    const read = game.entries.find((e) => e.taskName === 'Read 20 pages')!;
    const lateClientAt = new Date(backend.now().getTime() + 6 * 60 * 60 * 1000).toISOString(); // 00:40 Saturday
    tick(6 * 60 * 60 * 1000);
    await expectApiError(
      api.call('completeEntry', { params: { gameId: game.id, entryId: read.id }, body: { clientAt: lateClientAt } }),
      'STALE_CHECKOFF',
    );
  });

  it('plans next week freely, then rejects edits once the week’s first pitch passes', async () => {
    const { api, tick } = setup('midseason');
    const weeks = (await api.call('listWeeks')).weeks;
    expect(weeks).toEqual([
      { startDate: '2026-09-28', label: 'current', locked: true },
      { startDate: '2026-10-05', label: 'next', locked: false },
    ]);
    const week = await api.call('getWeek', { params: { startDate: '2026-10-05' } });
    expect(week).toMatchObject({ locked: false, lockedAt: null, startDate: '2026-10-05', endDate: '2026-10-11' });
    expect(week.games).toHaveLength(7);
    expect(week.games.every((g) => g.entries.length > 0 && g.editPolicy === 'free')).toBe(true);

    const wednesday = week.games[2]!;
    const lineup = wednesday.entries.filter((e) => e.role === 'lineup');
    const reordered = [...lineup].reverse().map((e, i) => ({ taskId: e.taskId, position: i + 1, required: e.required, role: 'lineup' as const }));
    const patched = await api.call('patchLineup', {
      params: { gameId: wednesday.id },
      body: { entries: reordered },
    });
    // Runs to win follows the lineup: must-hits plus half the rest, rounded up.
    expect(patched.threshold).toBe(
      lineupThreshold(reordered.map((e) => ({ required: e.required, points: lineup.find((l) => l.taskId === e.taskId)!.points }))),
    );
    expect(patched.entries.filter((e) => e.role === 'lineup').map((e) => e.taskId)).toEqual(reordered.map((e) => e.taskId));
    expect(patched.entries.filter((e) => e.role === 'bench')).toHaveLength(0);

    // Monday's first pitch is 9:00 AM: from then on the whole week only grows.
    tick(2 * DAY + 14 * 60 * 60 * 1000 + 25 * 60 * 1000); // Monday 09:05
    const locked = await api.call('getWeek', { params: { startDate: '2026-10-05' } });
    expect(locked.locked).toBe(true);
    expect(locked.lockedAt).toBe('2026-10-05T14:00:00.000Z');
    expect(locked.games.find((g) => g.id === wednesday.id)?.editPolicy).toBe('additions_only');
    await expectApiError(
      api.call('patchLineup', { params: { gameId: wednesday.id }, body: { entries: [] } }),
      'GAME_LOCKED',
      'WEEK_LOCKED',
    );
  });

  it('subs a bench task in for a non-required lineup task after first pitch', async () => {
    const { api } = setup('midseason');
    const game = (await api.call('getToday')).games[0]!;
    const bench = game.entries.find((e) => e.role === 'bench')!;
    const mustHit = game.entries.find((e) => e.role === 'lineup' && e.required && !e.completedAt)!;
    const walk = game.entries.find((e) => e.taskName === 'Evening walk')!;
    await expectApiError(
      api.call('substitute', { params: { gameId: game.id }, body: { outEntryId: mustHit.id, inEntryId: bench.id } }),
      'NOT_ELIGIBLE',
      'REQUIRED',
    );
    const after = await api.call('substitute', {
      params: { gameId: game.id },
      body: { outEntryId: walk.id, inEntryId: bench.id },
    });
    expect(after.entries.find((e) => e.id === walk.id)?.role).toBe('subbed_out');
    expect(after.entries.find((e) => e.id === bench.id)).toMatchObject({ role: 'lineup', position: walk.position });
    expect(after.entries.find((e) => e.id === bench.id)?.subbedInAt).not.toBeNull();
    // Runs to win follows the swap.
    expect(after.threshold).toBe(Math.max(1, game.threshold + bench.points - walk.points));
  });

  it('adds any roster task to today’s bench, even after first pitch', async () => {
    const { api } = setup('midseason');
    const game = (await api.call('getToday')).games[0]!;
    const task = await api.call('createTask', { body: { name: 'Yoga', points: 2 } });
    const after = await api.call('addToBench', { params: { gameId: game.id }, body: { taskId: task.id } });
    expect(after.entries.find((e) => e.taskId === task.id)).toMatchObject({ role: 'bench', required: false, points: 2 });
    expect(after.runs).toBe(game.runs);
    await expectApiError(api.call('addToBench', { params: { gameId: game.id }, body: { taskId: task.id } }), 'CONFLICT', 'ALREADY_IN_GAME');
  });

  it('marks a must-hit as warning track', async () => {
    const { api } = setup('midseason');
    const game = (await api.call('getToday')).games[0]!;
    const mustHit = game.entries.find((e) => e.required && !e.completedAt)!;
    const after = await api.call('patchEntry', { params: { gameId: game.id, entryId: mustHit.id }, body: { partial: true } });
    expect(after.entries.find((e) => e.id === mustHit.id)?.partial).toBe(true);
  });
});

describe('mock backend rainouts, Rally Cap and IL', () => {
  it('quotes and calls a rainout for a future game', async () => {
    const { api } = setup('midseason');
    const series = (await api.call('getCurrentSeries'))!;
    const sunday = series.games.find((g) => g.gameNumber === 7)!;
    expect(await api.call('getRainoutQuote', { params: { gameId: sunday.id } })).toMatchObject({ ok: false, reason: 'SUNDAY' });

    const saturday = series.games.find((g) => g.gameNumber === 6)!;
    const before = (await api.call('getMe')).allowances.rainouts;
    const quote = await api.call('getRainoutQuote', { params: { gameId: saturday.id } });
    expect(quote).toMatchObject({ ok: true, makeupDates: ['2026-10-04'], allowancesAvailable: before });
    const after = await api.call('callRainout', { params: { gameId: saturday.id }, body: { makeupDate: '2026-10-04' } });
    expect(after.games.find((g) => g.gameNumber === 6)).toMatchObject({ postponed: true, playedDate: '2026-10-04', slot: 2 });
    expect((await api.call('getMe')).allowances.rainouts).toBe(before - 1);
  });

  it('shows the odds before rolling and rolls once per game', async () => {
    const { api } = setup('rally');
    const today = await api.call('getToday');
    const thursday = today.series!.games.find((g) => g.gameNumber === 4)!;
    expect(thursday).toMatchObject({ result: 'L', resultDetail: 'forfeit' });

    const quote = await api.call('getRallyQuote', { params: { gameId: thursday.id } });
    expect(quote).toMatchObject({ eligible: true, seasonWinStreak: 4, tokensAvailable: 1 });
    expect(quote.odds).toMatchObject({ base: 31, closeness: -10, missedMustHit: -5, warningTrack: 4, runCushion: 0, pct: 20 });

    await expectApiError(api.call('rollRally', { params: { gameId: thursday.id } }), 'VALIDATION_FAILED');
    const first = await api.call('rollRally', { params: { gameId: thursday.id }, headers: { 'Idempotency-Key': 'k1' } });
    const second = await api.call('rollRally', { params: { gameId: thursday.id }, headers: { 'Idempotency-Key': 'k1' } });
    expect(second.roll).toEqual(first.roll);
    expect(first.game.result).toBe(first.roll.hit ? 'W' : 'L');
    expect(await api.call('getRallyQuote', { params: { gameId: thursday.id } })).toMatchObject({
      eligible: false,
      reason: 'ALREADY_ROLLED',
    });
  });

  it('enforces the Injured List minimum', async () => {
    const { api, tick } = setup('midseason');
    const guitar = (await api.call('listTasks')).tasks.find((t) => t.status === 'injured')!;
    await expectApiError(api.call('activateFromInjuredList', { params: { taskId: guitar.id } }), 'IL_MINIMUM');
    tick(DAY);
    const back = await api.call('activateFromInjuredList', { params: { taskId: guitar.id } });
    expect(back.task).toMatchObject({ status: 'active', ilMinUntil: null });
  });

  it('only sets the win goal outside the season', async () => {
    const mid = setup('midseason');
    const season = (await mid.api.call('getCurrentSeason'))!;
    await expectApiError(mid.api.call('updateSeason', { params: { seasonId: season.id }, body: { winGoal: 50 } }), 'OUT_OF_SEASON');

    const pre = setup('preseason');
    const upcoming = (await pre.api.call('getCurrentSeason'))!;
    const updated = await pre.api.call('updateSeason', { params: { seasonId: upcoming.id }, body: { winGoal: 60 } });
    expect(updated.winGoal).toBe(60);
  });
});

const HOUR = 60 * 60 * 1000;

describe('mock backend: the next season starts when the player starts it', () => {
  it('starts from Review Week on the Monday after it, never on its own', async () => {
    const { api, tick } = setup('offseason');
    const review = await api.call('getToday');
    expect(review.position).toMatchObject({ phase: 'offseason', seasonNumber: 1, reviewWeek: true, nextSeasonStart: null });
    await expectApiError(api.call('startNextSeason', { body: { headStart: true } }), 'NOT_ELIGIBLE', 'REVIEW_WEEK');
    const me = await api.call('startNextSeason', { body: { headStart: false } });
    const monday = addDays(startOfWeek(review.date), 7);
    expect(me.seasonStarts).toEqual([{ openingDay: monday, headStartFrom: null }]);
    expect(me.position).toMatchObject({ phase: 'offseason', reviewWeek: true, nextSeasonStart: monday });
    tick(5 * DAY);
    const opening = await api.call('getToday');
    expect(opening.position).toMatchObject({ phase: 'season', seasonNumber: 2, seriesNumber: 1, gameNumber: 1 });
    expect(await api.call('getCurrentSeason')).toMatchObject({ number: 2, status: 'active', wins: 0, losses: 0 });
  });

  it('waits after Review Week with no games, then takes a Head Start', async () => {
    const { api, tick } = setup('offseason');
    tick(15 * DAY); // Two weeks on: Review Week is long over.
    const later = await api.call('getToday');
    expect(later).toMatchObject({ games: [], position: { phase: 'offseason', seasonNumber: 1, reviewWeek: false, nextSeasonStart: null } });
    expect(await api.call('getCurrentSeason')).toMatchObject({ number: 1, losses: expect.any(Number) });
    const me = await api.call('startNextSeason', { body: { headStart: true } });
    expect(me.position).toMatchObject({ phase: 'season', seasonNumber: 2, seriesNumber: 0 });
    expect((await api.call('getToday')).games).toHaveLength(1);
    expect(await api.call('getCurrentSeason')).toMatchObject({ number: 2, status: 'active', wins: 0, losses: 0 });
  });
});

describe('mock backend history and career', () => {
  it('lists every season, a season’s series, and lifetime totals', async () => {
    const { api } = setup('offseason');
    const { seasons } = await api.call('listSeasons');
    expect(seasons[0]!.number).toBeGreaterThanOrEqual(seasons.at(-1)!.number);
    const played = seasons.find((s) => s.wins + s.losses > 0)!;
    const { series } = await api.call('listSeasonSeries', { params: { seasonId: played.id } });
    expect(series.length).toBeGreaterThan(0);
    expect(series.every((x) => !('games' in x))).toBe(true);
    const career = await api.call('getCareer');
    expect(career.wins).toBe(seasons.reduce((n, s) => n + s.wins, 0));
    expect(career.losses).toBe(seasons.reduce((n, s) => n + s.losses, 0));
    expect(career.seriesWon + career.seriesLost).toBe(series.filter((x) => x.result !== null).length);
    expect(career.bestSeason?.number).toBe(played.number);
    expect(career.longestWinStreak).toBeGreaterThanOrEqual(played.longestWinStreak);
  });
});

describe('mock backend editing and deleting tasks mid-week', () => {
  it('keeps a deleted task in the week under way, then lets the delete be undone', async () => {
    const { api } = setup('midseason');
    const today = (await api.call('getToday')).games[0]!;
    const batter = today.entries.find((e) => e.role === 'lineup' && e.required && e.completedAt === null)!;
    const weekStart = (await api.call('listWeeks')).weeks[0]!.startDate;
    const before = await api.call('getWeek', { params: { startDate: weekStart } });

    const deleted = await api.call('retireTask', { params: { taskId: batter.taskId } });
    expect(deleted.status).toBe('retired');
    expect(deleted.deletedAt).not.toBeNull();
    expect(deleted.lockedThrough).not.toBeNull();

    const after = await api.call('getWeek', { params: { startDate: weekStart } });
    for (const game of after.games.filter((g) => g.status !== 'final')) {
      const was = before.games.find((g) => g.id === game.id)!;
      expect(game.threshold).toBe(was.threshold);
      expect(game.entries.map((e) => e.taskId).sort()).toEqual(was.entries.map((e) => e.taskId).sort());
    }
    const { starters } = await api.call('listStarters');
    expect(starters.every((st) => st.lineup.every((slot) => slot.taskId !== batter.taskId))).toBe(true);

    const restored = await api.call('restoreTask', { params: { taskId: batter.taskId } });
    expect(restored).toMatchObject({ status: 'active', deletedAt: null });
    await expectApiError(api.call('restoreTask', { params: { taskId: batter.taskId } }), 'NOT_ELIGIBLE', 'NOT_QUEUED');
  });

  it('keeps planned runs on days under way when a task’s worth changes', async () => {
    const { api } = setup('midseason');
    const today = (await api.call('getToday')).games[0]!;
    const entry = today.entries.find((e) => e.role === 'lineup')!;
    // A different worth, within the 4-run cap.
    const changed = entry.points === 4 ? 1 : 4;
    const edited = await api.call('updateTask', { params: { taskId: entry.taskId }, body: { points: changed, name: 'Renamed' } });
    expect(edited).toMatchObject({ points: changed, lockedPoints: entry.points });
    const after = (await api.call('getToday')).games[0]!;
    expect(after.entries.find((e) => e.id === entry.id)).toMatchObject({ points: entry.points, taskName: 'Renamed' });
    expect(after.threshold).toBe(today.threshold);
  });
});

describe('mock backend pinch hitters and one-offs', () => {
  it('adds a regular task to a later day of a locked week (no raise), but never to today', async () => {
    const { api } = setup('midseason');
    const today = (await api.call('getToday')).games[0]!;
    const yoga = await api.call('createTask', { body: { name: 'Yoga', points: 2 } });
    await expectApiError(
      api.call('addPinchHitter', { params: { gameId: today.id }, body: { taskId: yoga.id, required: false } }),
      'NOT_ELIGIBLE',
      'TODAY_MUST_HIT',
    );
    const week = await api.call('getWeek', { params: { startDate: (await api.call('listWeeks')).weeks[0]!.startDate } });
    const later = week.games.find((g) => g.playedDate > today.playedDate && g.status !== 'final')!;
    const after = await api.call('addPinchHitter', { params: { gameId: later.id }, body: { taskId: yoga.id, required: false } });
    // Once the week is locked, only a new must-hit raises runs to win.
    expect(after.threshold).toBe(later.threshold);
    expect(after.entries.find((e) => e.taskId === yoga.id)).toMatchObject({ required: false, role: 'lineup' });
    await expectApiError(
      api.call('addPinchHitter', { params: { gameId: later.id }, body: { taskId: yoga.id, required: false } }),
      'CONFLICT',
      'ALREADY_IN_LINEUP',
    );
  });

  it('raises runs to win by exactly the pinch hitter’s runs, mid-game', async () => {
    const { api } = setup('midseason');
    const game = (await api.call('getToday')).games[0]!;
    expect(game).toMatchObject({ threshold: 8, runs: 3, editPolicy: 'additions_only' });
    expect(scoreline({ result: null, runs: game.runs, threshold: game.threshold }).them).toBe(7);

    const yoga = await api.call('createTask', { body: { name: 'Yoga', points: 2 } });
    const after = await api.call('addPinchHitter', { params: { gameId: game.id }, body: { taskId: yoga.id } });
    expect(after.threshold).toBe(10);
    expect(after.runs).toBe(3);
    const entry = after.entries.find((e) => e.taskId === yoga.id)!;
    expect(entry).toMatchObject({ role: 'lineup', required: true, carriedOver: false, points: 2 });
    expect(entry.pinchHitAt).not.toBeNull();
    expect(entry.position).toBe(after.entries.filter((e) => e.role === 'lineup').length);
    // The opponent answers back with the same number of runs.
    expect(scoreline({ result: null, runs: after.runs, threshold: after.threshold }).them).toBe(9);

    // Promoting a bench task to must-hit is the same rule.
    const spanish = after.entries.find((e) => e.role === 'bench' && e.taskName === 'Practice Spanish')!;
    const promoted = await api.call('addPinchHitter', { params: { gameId: game.id }, body: { taskId: spanish.taskId } });
    expect(promoted.threshold).toBe(11);
    expect(promoted.entries.find((e) => e.id === spanish.id)).toMatchObject({ role: 'lineup', required: true });
    expect(promoted.entries.filter((e) => e.role === 'bench').map((e) => e.position)).toEqual([1]);

    // A lineup task that isn't a must-hit just becomes one: its runs were already
    // available, so runs to win (and the cushion) stay put.
    const inbox = game.entries.find((e) => e.taskName === 'Inbox zero')!;
    expect(inbox).toMatchObject({ role: 'lineup', required: false });
    const required = await api.call('addPinchHitter', { params: { gameId: game.id }, body: { taskId: inbox.taskId } });
    expect(required.threshold).toBe(11);
    expect(required.entries.find((e) => e.id === inbox.id)).toMatchObject({ required: true, pinchHitAt: null });
    await expectApiError(
      api.call('addPinchHitter', { params: { gameId: game.id }, body: { taskId: inbox.taskId } }),
      'CONFLICT',
      'ALREADY_REQUIRED',
    );
    const thursday = (await api.call('getToday')).series!.games.find((g) => g.gameNumber === 4)!;
    await expectApiError(api.call('addPinchHitter', { params: { gameId: thursday.id }, body: { taskId: yoga.id } }), 'GAME_FINAL');
    // Lowering the bar isn't possible once the week is locked.
    await expectApiError(api.call('patchLineup', { params: { gameId: game.id }, body: { entries: [] } }), 'GAME_LOCKED', 'WEEK_LOCKED');
  });

  it('pinch hits on a later day of a locked week and adds to its bench', async () => {
    const { api } = setup('midseason');
    const week = await api.call('getWeek', { params: { startDate: '2026-09-28' } });
    expect(week.locked).toBe(true);
    const sunday = week.games.find((g) => g.playedDate === '2026-10-04')!;
    expect(sunday).toMatchObject({ threshold: 3, editPolicy: 'additions_only' });
    const deep = sunday.entries.find((e) => e.taskName === 'Deep work block');
    expect(deep).toBeUndefined();
    const deepWork = (await api.call('listTasks')).tasks.find((t) => t.name === 'Deep work block')!;
    const after = await api.call('addPinchHitter', { params: { gameId: sunday.id }, body: { taskId: deepWork.id } });
    expect(after.threshold).toBe(6);
    const walk = (await api.call('listTasks')).tasks.find((t) => t.name === '10-minute tidy')!;
    await expectApiError(api.call('addToBench', { params: { gameId: sunday.id }, body: { taskId: walk.id } }), 'CONFLICT', 'ALREADY_IN_GAME');
  });

  it('carries a missed one-off must-hit to the next game as a pinch hitter, until it’s done', async () => {
    const { api, tick } = setup('midseason');
    // Friday goes final without the passport renewed.
    tick(6 * HOUR + 20 * 60 * 1000); // Saturday 01:00
    const today = await api.call('getToday');
    const friday = today.series!.games.find((g) => g.gameNumber === 5)!;
    expect(friday).toMatchObject({ status: 'final', result: 'L', resultDetail: 'no_appeal' });
    const saturday = today.games.find((g) => g.slot === 1)!;
    expect(saturday.threshold).toBe(6); // 4 + Spanish (pinch hit Thursday) + the passport
    const carried = saturday.entries.find((e) => e.taskName === 'Renew passport')!;
    expect(carried).toMatchObject({ role: 'lineup', required: true, carriedOver: true, points: 1 });
    // Not on the makeup game too.
    expect(today.games.find((g) => g.slot === 2)!.entries.some((e) => e.taskName === 'Renew passport')).toBe(false);
    const task = (await api.call('listTasks')).tasks.find((t) => t.name === 'Renew passport')!;
    expect(task).toMatchObject({ status: 'active', kind: 'one_off', carryover: true });
  });

  it('retires a one-off that was done, and doesn’t move a missed one-off that wasn’t a must-hit', async () => {
    const { api, backend, tick } = setup('midseason');
    const game = (await api.call('getToday')).games[0]!;
    const chores = await api.call('createTask', { body: { name: 'Pick up dry cleaning', kind: 'one_off' } });
    expect(chores).toMatchObject({ kind: 'one_off', carryover: false });
    const benched = await api.call('addToBench', { params: { gameId: game.id }, body: { taskId: chores.id } });
    const read = benched.entries.find((e) => e.taskName === 'Read 20 pages')!;
    const sub = benched.entries.find((e) => e.taskId === chores.id)!;
    await api.call('substitute', { params: { gameId: game.id }, body: { outEntryId: read.id, inEntryId: sub.id } });
    const passport = game.entries.find((e) => e.taskName === 'Renew passport')!;
    await api.call('completeEntry', { params: { gameId: game.id, entryId: passport.id }, body: { clientAt: backend.now().toISOString() } });
    tick(6 * HOUR + 20 * 60 * 1000);
    const tasks = (await api.call('listTasks')).tasks;
    expect(tasks.find((t) => t.id === chores.id)).toMatchObject({ status: 'active', carryover: false });
    expect(tasks.find((t) => t.name === 'Renew passport')).toMatchObject({ status: 'retired', carryover: false });
    const saturday = (await api.call('getToday')).games[0]!;
    expect(saturday.entries.some((e) => e.taskId === chores.id)).toBe(false);
  });

  it('the Injured List removes a task from later lineups without lowering runs to win', async () => {
    const { api } = setup('midseason');
    const before = await api.call('getWeek', { params: { startDate: '2026-09-28' } });
    const thresholds = before.games.map((g) => g.threshold);
    const mealPrep = (await api.call('listTasks')).tasks.find((t) => t.name === 'Meal prep')!;
    const sunday = before.games.find((g) => g.playedDate === '2026-10-04')!;
    expect(sunday.entries.find((e) => e.taskId === mealPrep.id)).toMatchObject({ required: true });

    await api.call('placeOnInjuredList', { params: { taskId: mealPrep.id } });
    const after = await api.call('getWeek', { params: { startDate: '2026-09-28' } });
    expect(after.games.map((g) => g.threshold)).toEqual(thresholds);
    for (const g of after.games.filter((g) => g.playedDate > '2026-10-02')) {
      expect(g.entries.some((e) => e.taskId === mealPrep.id)).toBe(false);
    }
  });

  it('before the week locks, the Injured List takes a task off the whole card', async () => {
    const { api } = setup('midseason');
    const next = await api.call('getWeek', { params: { startDate: '2026-10-05' } });
    const workout = (await api.call('listTasks')).tasks.find((t) => t.name === 'Morning workout')!;
    expect(next.games[0]!.entries.some((e) => e.taskId === workout.id)).toBe(true);
    // It's in today's started game: it still plays today and leaves from tomorrow.
    const placed = await api.call('placeOnInjuredList', { params: { taskId: workout.id } });
    expect(placed.task.ilStartedOn).toBe('2026-10-03');
    expect((await api.call('getToday')).games[0]!.entries.some((e) => e.taskId === workout.id)).toBe(true);
    const reading = (await api.call('listTasks')).tasks.find((t) => t.name === 'Meal prep')!;
    await api.call('placeOnInjuredList', { params: { taskId: reading.id } });
    const after = await api.call('getWeek', { params: { startDate: '2026-10-05' } });
    expect(after.games.some((g) => g.entries.some((e) => e.taskId === reading.id))).toBe(false);
    expect(after.games.map((g) => g.threshold)).toEqual(next.games.map((g) => g.threshold));
    // Every day it left is holding its spot, and positions stay 1, 2, 3.
    for (const g of after.games) {
      const had = next.games.find((n) => n.id === g.id)!.entries.find((e) => e.taskId === reading.id);
      expect(g.ilHolds.some((h) => h.taskId === reading.id)).toBe(Boolean(had));
      const order = g.entries.filter((e) => e.role === 'lineup').map((e) => e.position);
      expect(order).toEqual(order.map((_, i) => i + 1));
    }
  });

  it('activation puts the task back in every held spot, runs to win untouched', async () => {
    const { api, tick } = setup('midseason');
    const next = await api.call('getWeek', { params: { startDate: '2026-10-05' } });
    const prep = (await api.call('listTasks')).tasks.find((t) => t.name === 'Meal prep')!;
    const placed = await api.call('placeOnInjuredList', { params: { taskId: prep.id } });
    // Cancelling a stint is allowed only once it hasn't started; this one started today.
    await expectApiError(api.call('activateFromInjuredList', { params: { taskId: prep.id } }), 'IL_MINIMUM');
    while ((await api.call('getMe')).today < placed.task.ilMinUntil!) tick(DAY);
    const today = (await api.call('getMe')).today;
    const justBefore = await api.call('getWeek', { params: { startDate: '2026-10-05' } });
    await api.call('activateFromInjuredList', { params: { taskId: prep.id } });
    const after = await api.call('getWeek', { params: { startDate: '2026-10-05' } });
    for (const g of after.games) {
      const before = justBefore.games.find((n) => n.id === g.id)!;
      const had = next.games.find((n) => n.id === g.id)!.entries.find((e) => e.taskId === prep.id);
      const back = g.entries.find((e) => e.taskId === prep.id);
      if (had && g.playedDate > today && g.status !== 'final') {
        expect(back).toMatchObject({ role: had.role, position: had.position, required: had.required, points: had.points });
      }
      expect(g.threshold).toBe(before.threshold);
      expect(g.ilHolds.filter((h) => h.taskId === prep.id)).toEqual([]);
    }
  });

  it('a day re-planned while the task is out keeps its plan', async () => {
    const { api } = setup('midseason');
    const prep = (await api.call('listTasks')).tasks.find((t) => t.name === 'Meal prep')!;
    await api.call('placeOnInjuredList', { params: { taskId: prep.id } });
    const card = await api.call('getWeek', { params: { startDate: '2026-10-05' } });
    const held = card.games.find((g) => g.ilHolds.length > 0)!;
    const kept = held.entries.filter((e) => e.role !== 'subbed_out');
    const patched = await api.call('patchLineup', {
      params: { gameId: held.id },
      body: { entries: kept.map((e) => ({ taskId: e.taskId, position: e.position, required: e.required, role: e.role === 'bench' ? ('bench' as const) : ('lineup' as const) })) },
    });
    expect(patched.ilHolds).toEqual([]);
  });
});

describe('mock backend suspended games', () => {
  it('suspends today’s game to resume later in the week as a doubleheader, keeping progress', async () => {
    const { api, tick } = setup('midseason');
    const before = await api.call('getMe');
    const game = (await api.call('getToday')).games[0]!;
    const quote = await api.call('getSuspensionQuote', { params: { gameId: game.id } });
    // Saturday already hosts the Wednesday makeup, so Sunday is the only day left.
    expect(quote).toMatchObject({ ok: true, reason: null, resumeDates: ['2026-10-04'], allowancesAvailable: before.allowances.rainouts });
    expect(quote.deadline).toBe('2026-10-03T17:00:00.000Z');

    await expectApiError(api.call('suspendGame', { params: { gameId: game.id }, body: { resumeDate: null } }), 'INVALID_MAKEUP_DATE');
    await expectApiError(
      api.call('suspendGame', { params: { gameId: game.id }, body: { resumeDate: '2026-10-03' } }),
      'INVALID_MAKEUP_DATE',
    );
    const series = await api.call('suspendGame', { params: { gameId: game.id }, body: { resumeDate: '2026-10-04' } });
    expect(series.games.find((g) => g.id === game.id)).toMatchObject({
      suspended: true,
      playedDate: '2026-10-04',
      slot: 2,
      status: 'live',
      runs: 3,
      threshold: 8,
      result: null,
    });
    expect((await api.call('getMe')).allowances.rainouts).toBe(before.allowances.rainouts - 1);
    expect((await api.call('getToday')).games).toHaveLength(0);

    // A game that already moved can't move again: on Sunday it can only end as a no-decision.
    expect(await api.call('getSuspensionQuote', { params: { gameId: game.id } })).toMatchObject({ ok: false, reason: 'FUTURE_GAME' });
    tick(DAY + 15 * HOUR + 20 * 60 * 1000); // Sunday 10:00
    const again = await api.call('getSuspensionQuote', { params: { gameId: game.id } });
    expect(again).toMatchObject({ ok: true, resumeDates: [] });
    const nd = await api.call('suspendGame', { params: { gameId: game.id }, body: { resumeDate: null } });
    expect(nd.games.find((g) => g.id === game.id)).toMatchObject({ status: 'final', result: null, resultDetail: 'suspended', runs: 3 });
    const status = seriesStatus(nd.games.map((g) => ({ ...g, noDecision: g.resultDetail === 'suspended' })));
    // Saturday's doubleheader went final unplayed: two Ls.
    expect(status).toMatchObject({ noDecisions: 1, wins: 2, losses: 3 });
    expect((await api.call('getCurrentSeason'))!.noDecisions).toBe(1);
    expect(await api.call('getSuspensionQuote', { params: { gameId: game.id } })).toMatchObject({ ok: false, reason: 'NO_DECISION' });
    // The missed one-off still carries over from a no-decision.
    expect((await api.call('listTasks')).tasks.find((t) => t.name === 'Renew passport')?.carryover).toBe(true);
  });

  it('called the next morning, it reopens a final L and undoes its effects', async () => {
    const { api, tick } = setup('midseason');
    tick(13 * HOUR + 20 * 60 * 1000); // Saturday 08:00
    let today = await api.call('getToday');
    const friday = today.series!.games.find((g) => g.gameNumber === 5)!;
    expect(friday).toMatchObject({ status: 'final', result: 'L' });
    expect(today.games[0]!.threshold).toBe(6);

    const quote = await api.call('getSuspensionQuote', { params: { gameId: friday.id } });
    expect(quote).toMatchObject({ ok: true, resumeDates: ['2026-10-04'] });
    await api.call('suspendGame', { params: { gameId: friday.id }, body: { resumeDate: '2026-10-04' } });
    const reopened = await api.call('getGame', { params: { gameId: friday.id } });
    expect(reopened).toMatchObject({ status: 'live', result: null, resultDetail: null, playedDate: '2026-10-04', slot: 2, suspended: true, rallyDeadline: null });
    expect(reopened.entries.filter((e) => e.completedAt !== null)).toHaveLength(2);
    // The carried-over one-off left Saturday's game (it's still in Friday's), and the bar went back.
    today = await api.call('getToday');
    expect(today.games[0]!.threshold).toBe(5);
    expect(today.games[0]!.entries.some((e) => e.taskName === 'Renew passport')).toBe(false);
    expect((await api.call('listTasks')).tasks.find((t) => t.name === 'Renew passport')?.carryover).toBe(true);
  });

  it('isn’t offered after a Rally Cap roll, on a W, or after the noon window', async () => {
    const { api } = setup('midseason');
    const games = (await api.call('getCurrentSeries'))!.games;
    const byNumber = (n: number) => games.find((g) => g.gameNumber === n)!;
    expect(await api.call('getSuspensionQuote', { params: { gameId: byNumber(1).id } })).toMatchObject({ ok: false, reason: 'GAME_WON' });
    expect(await api.call('getSuspensionQuote', { params: { gameId: byNumber(2).id } })).toMatchObject({ ok: false, reason: 'WINDOW_CLOSED' });
    expect(await api.call('getSuspensionQuote', { params: { gameId: byNumber(7).id } })).toMatchObject({ ok: false, reason: 'FUTURE_GAME' });

    const rally = setup('rally');
    const thursday = (await rally.api.call('getCurrentSeries'))!.games.find((g) => g.gameNumber === 4)!;
    expect(await rally.api.call('getSuspensionQuote', { params: { gameId: thursday.id } })).toMatchObject({ ok: true });
    const roll = await rally.api.call('rollRally', { params: { gameId: thursday.id }, headers: { 'Idempotency-Key': 'k' } });
    const after = await rally.api.call('getSuspensionQuote', { params: { gameId: thursday.id } });
    expect(after).toMatchObject({ ok: false, reason: roll.roll.hit ? 'GAME_WON' : 'RALLY_ROLLED' });
  });
});

describe('mock backend auth', () => {
  it('signs out, then signs a new user in with a dev magic link', async () => {
    const { api } = setup('midseason');
    await api.call('logout');
    await expectApiError(api.call('getToday'), 'UNAUTHORIZED');
    const link = await api.call('requestMagicLink', { body: { email: 'rookie@example.com' } });
    expect(link.devToken).toBeTruthy();
    const session = await api.call('verifyMagicLink', { body: { token: link.devToken!, timezone: TZ } });
    expect(session).toMatchObject({ isNewUser: true, me: { email: 'rookie@example.com' } });
    expect((await api.call('listTasks')).tasks).toEqual([]);
    const starters = (await api.call('listStarters')).starters;
    expect(starters.every((s) => s.warnings.includes('EMPTY_LINEUP'))).toBe(true);
    await expectApiError(api.call('verifyMagicLink', { body: { token: link.devToken!, timezone: TZ } }), 'UNAUTHORIZED');
  });

  it('validates request bodies with the contract schemas', async () => {
    const { api } = setup('midseason');
    await expectApiError(api.call('createTask', { body: { name: '' } }), 'VALIDATION_FAILED');
    const task = await api.call('createTask', { body: { name: '  Stretch  ' } });
    expect(task).toMatchObject({ name: 'Stretch', points: 1, status: 'active' });
  });
});

describe("mock backend Scorer's review", () => {
  it('offers last night’s unchecked tasks once and works the game out again', async () => {
    const { api } = setup('rally');
    const today = await api.call('getToday');
    const review = today.review!;
    expect(review.date).toBe(addDaysTo(today.date, -1));
    const game = review.games[0]!;
    expect(game.result).toBe('L');
    const open = game.entries.filter((e) => e.role === 'lineup' && e.completedAt === null);
    expect(open.length).toBeGreaterThan(0);

    const after = await api.call('submitReview', { body: { date: review.date, entryIds: open.map((e) => e.id) } });
    expect(after.review).toBeNull();
    const final = await api.call('getGame', { params: { gameId: game.id } });
    expect(final).toMatchObject({ status: 'final', result: 'W' });
    expect(final.entries.filter((e) => e.checkedInReview).map((e) => e.id).sort()).toEqual(open.map((e) => e.id).sort());

    await expectApiError(api.call('submitReview', { body: { date: review.date, entryIds: [] } }), 'NOT_ELIGIBLE');
  });
});

describe('mock backend 2.0 playoffs', () => {
  it('plays the demo as a 2.0 season: week 10 is a seeded Conference Semifinal', async () => {
    const { api } = setup('midseason');
    const series = (await api.call('getCurrentSeries'))!;
    expect(series).toMatchObject({ number: 10, kind: 'playoff', round: 'semifinal' });
    expect(series.yourSeed! + series.opponentSeed!).toBe(5);
    const season = (await api.call('getCurrentSeason'))!;
    expect(season.format).toBe('playoffs');
    expect(season.playoffs).toMatchObject({ qualified: true, seed: series.yourSeed, outIn: null });
    expect(season.titles).not.toBeNull();
    const standings = await api.call('getStandings', { params: { seasonId: season.id } });
    expect(standings).toMatchObject({ format: 'playoffs', complete: true });
    expect(standings.league.find((r) => r.you)?.mark).toMatch(/[xyz]/);
    const bracket = await api.call('getBracket', { params: { seasonId: season.id } });
    expect(bracket.status).toBe('playoffs');
    expect(bracket.semifinals.filter((x) => x.yours)).toHaveLength(1);
    expect(bracket.player).toMatchObject({ qualified: true, alive: true });
    const career = await api.call('getCareer');
    expect(career.playoffTrips).toBe(1);
  });

  it('reads To Be Determined until last week is final for good, then follows the bracket', async () => {
    const { api, tick } = setup('midseason');
    const week10 = (await api.call('getCurrentSeries'))!;
    // Friday 18:40 → Monday 08:00 of week 11; week 10's last games go final unplayed.
    tick(2 * DAY + 13 * 3_600_000 + 20 * 60_000);
    const monday = (await api.call('getCurrentSeries'))!;
    expect(monday).toMatchObject({ number: 11, kind: 'undecided', round: 'conferenceFinal', opponent: { name: 'To Be Determined' } });
    // Sunday's Scorer's review, answered with nothing: still open until noon (Rally Cap).
    const review = (await api.call('getToday')).review;
    if (review) await api.call('submitReview', { body: { date: review.date, entryIds: [] } });
    expect((await api.call('getCurrentSeries'))!.kind).toBe('undecided');
    // Noon: the Rally Cap window on Sunday's game closes, and week 11 is drawn.
    tick(4 * 3_600_000 + 60_000);
    const noon = (await api.call('getCurrentSeries'))!;
    const won = (await api.call('getSeries', { params: { seriesId: week10.id } })).result === 'won';
    expect(noon.kind).toBe(won ? 'playoff' : 'exhibition');
    expect(noon.opponent.name).not.toBe('To Be Determined');
  });
});

function addDaysTo(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

describe('mock backend off day', () => {
  it('takes the off day from next week on, and gives the day back when it moves', async () => {
    const { api } = setup('midseason');
    const current = await api.call('getWeek', { params: { startDate: '2026-09-28' } });
    const before = await api.call('getWeek', { params: { startDate: '2026-10-05' } });

    const me = await api.call('updateMe', { body: { offDay: 3 } });
    expect(me.offDay).toBe(3);

    // This week has started, so it keeps all seven games.
    const thisWeek = await api.call('getWeek', { params: { startDate: '2026-09-28' } });
    expect(thisWeek.games.map((g) => [g.status, g.resultDetail])).toEqual(current.games.map((g) => [g.status, g.resultDetail]));

    const next = await api.call('getWeek', { params: { startDate: '2026-10-05' } });
    const wednesday = next.games.find((g) => g.playedDate === '2026-10-07')!;
    expect(wednesday).toMatchObject({ status: 'final', result: null, resultDetail: 'off', editPolicy: 'closed', entries: [] });
    expect(next.games.filter((g) => g.resultDetail === 'off')).toHaveLength(1);

    // Moving it to Friday gives Wednesday its planned lineup back.
    await api.call('updateMe', { body: { offDay: 5 } });
    const moved = await api.call('getWeek', { params: { startDate: '2026-10-05' } });
    const wed = moved.games.find((g) => g.playedDate === '2026-10-07')!;
    expect(wed.status).toBe('scheduled');
    expect(wed.entries.map((e) => e.taskId)).toEqual(before.games.find((g) => g.playedDate === '2026-10-07')!.entries.map((e) => e.taskId));
    expect(moved.games.find((g) => g.playedDate === '2026-10-09')!.resultDetail).toBe('off');

    await api.call('updateMe', { body: { offDay: null } });
    const none = await api.call('getWeek', { params: { startDate: '2026-10-05' } });
    expect(none.games.some((g) => g.resultDetail === 'off')).toBe(false);
  });

  it('plays the off day once a task is added (a must-hit), and an emptied planned off day rests again', async () => {
    const { api } = setup('midseason');
    await api.call('updateMe', { body: { offDay: 3 } });
    const week = await api.call('getWeek', { params: { startDate: '2026-10-05' } });
    const wed = week.games.find((g) => g.playedDate === '2026-10-07')!;
    const task = week.games[0]!.entries.find((e) => e.role === 'lineup')!;

    const played = await api.call('addPinchHitter', { params: { gameId: wed.id }, body: { taskId: task.taskId, required: false } });
    expect(played).toMatchObject({ status: 'scheduled', resultDetail: null, threshold: task.points, editPolicy: 'free' });
    expect(played.starterName).toMatch(/ \(Off Day\)$/);
    expect(played.starterName).not.toBe('Off day (Off Day)');
    expect(played.entries.map((e) => [e.taskId, e.required, e.role])).toEqual([[task.taskId, true, 'lineup']]);

    const rested = await api.call('patchLineup', { params: { gameId: wed.id }, body: { entries: [] } });
    expect(rested).toMatchObject({ status: 'final', resultDetail: 'off', entries: [] });
  });
});
