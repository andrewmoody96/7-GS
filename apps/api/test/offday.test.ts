import type { GameDto } from '@7gs/contracts';
import { addDays } from '@7gs/rules';
import { describe, expect, it } from 'vitest';
import { CHICAGO, createTasks, TestApp, useTestDb } from './helpers';

const env = useTestDb();

/** Chicago user, sign-up Friday 2026-10-02; Series 1 is 2026-10-05 … 10-11. Gym (2) must-hit, Read. */
async function setup(t: TestApp, email: string) {
  t.clock.set('2026-10-02T15:00:00Z');
  const { token } = await t.signIn(email, CHICAGO);
  const ids = await createTasks(t, token, [{ name: 'Gym', points: 2 }, { name: 'Read' }]);
  for (const weekday of [1, 2, 3, 4, 5, 6, 7]) {
    await t.ok('putStarter', {
      token,
      params: { weekday },
      body: {
        name: `Day ${weekday}`,
        lockTime: null,
        lineup: [
          { taskId: ids.Gym!, position: 1, required: true },
          { taskId: ids.Read!, position: 2, required: false },
        ],
        bench: [],
      },
    });
  }
  return { token, ids };
}

/** Win `date` at 8 p.m. (every lineup task), then settle it. A day off has nothing to play. */
async function playDay(t: TestApp, token: string, date: string): Promise<GameDto | undefined> {
  t.at(date, '20:00', CHICAGO);
  const game = (await t.ok('getToday', { token })).games.find((g) => g.slot === 1);
  if (game && game.status !== 'final') {
    for (const e of game.entries.filter((x) => x.role === 'lineup')) {
      await t.ok('completeEntry', { token, params: { gameId: game.id, entryId: e.id }, body: { clientAt: t.clock.now().toISOString() } });
    }
  }
  t.at(addDays(date, 1), '00:30', CHICAGO);
  await t.finalize();
  return game;
}

describe('off day (2.0)', () => {
  it('makes the chosen weekday a no-decision with no lineup, and keeps makeups off it', async () => {
    const t = new TestApp(env.db, '2026-10-02T15:00:00Z');
    const { token } = await setup(t, 'offday@example.com');
    const me = await t.ok('updateMe', { token, body: { offDay: 3 } });
    expect(me.offDay).toBe(3);

    const week = await t.ok('getWeek', { token, params: { startDate: '2026-10-05' } });
    const wed = week.games.find((g) => g.playedDate === '2026-10-07')!;
    expect(wed).toMatchObject({ status: 'final', result: null, resultDetail: 'off', entries: [] });
    expect(week.games.filter((g) => g.resultDetail === null)).toHaveLength(6);

    // No makeup on the off day.
    t.at('2026-10-05', '07:00', CHICAGO);
    const monday = (await t.ok('getToday', { token })).games[0]!;
    const quote = await t.ok('getRainoutQuote', { token, params: { gameId: monday.id } });
    expect(quote.makeupDates).toEqual(['2026-10-06', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11']);

    // Win the other six: 6–0, the series is won, and Iron Man still counts.
    for (const date of ['2026-10-05', '2026-10-06', '2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10', '2026-10-11']) {
      const game = await playDay(t, token, date);
      // Today on the off day: final, nothing to do.
      if (date === '2026-10-07') expect(game).toMatchObject({ resultDetail: 'off', status: 'final', entries: [] });
    }
    const series = await t.ok('getSeries', { token, params: { seriesId: week.series.id } });
    expect(series).toMatchObject({ wins: 6, losses: 0, result: 'won', ironMan: true });
    expect(series.games.find((g) => g.gameNumber === 3)).toMatchObject({ resultDetail: 'off', result: null });
  });

  it('changes apply from next week; the week being played keeps its off day', async () => {
    const t = new TestApp(env.db, '2026-10-02T15:00:00Z');
    const { token } = await setup(t, 'offday-change@example.com');
    await t.ok('updateMe', { token, body: { offDay: 7 } });
    await t.ok('getWeek', { token, params: { startDate: '2026-10-05' } });

    // Mid-week: switch to Friday. This week keeps Sunday.
    t.at('2026-10-06', '09:00', CHICAGO);
    await t.ok('updateMe', { token, body: { offDay: 5 } });
    const thisWeek = await t.ok('getWeek', { token, params: { startDate: '2026-10-05' } });
    expect(thisWeek.games.filter((g) => g.resultDetail === 'off').map((g) => g.playedDate)).toEqual(['2026-10-11']);

    // Next week's card (open from Friday) has Friday off.
    t.at('2026-10-09', '09:00', CHICAGO);
    const next = await t.ok('getWeek', { token, params: { startDate: '2026-10-12' } });
    expect(next.games.filter((g) => g.resultDetail === 'off').map((g) => g.playedDate)).toEqual(['2026-10-16']);

    // Moving it again before next week starts moves it on that card, and the old day is planned again.
    await t.ok('updateMe', { token, body: { offDay: 1 } });
    const moved = await t.ok('getWeek', { token, params: { startDate: '2026-10-12' } });
    expect(moved.games.filter((g) => g.resultDetail === 'off').map((g) => g.playedDate)).toEqual(['2026-10-12']);
    const friday = moved.games.find((g) => g.playedDate === '2026-10-16')!;
    expect(friday).toMatchObject({ status: 'scheduled', resultDetail: null });
    expect(friday.entries.map((e) => e.taskName)).toEqual(['Gym', 'Read']);

    // None: no off day from next week.
    await t.ok('updateMe', { token, body: { offDay: null } });
    const none = await t.ok('getWeek', { token, params: { startDate: '2026-10-12' } });
    expect(none.games.some((g) => g.resultDetail === 'off')).toBe(false);
    expect((await t.ok('getMe', { token })).offDay).toBeNull();
  });
});
