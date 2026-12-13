import type { GameDto } from '@7gs/contracts';
import { describe, expect, it } from 'vitest';
import { CHICAGO, createTasks, TestApp, useTestDb } from './helpers';

const env = useTestDb();

// Sign-up Friday 2026-10-02 (Chicago); Monday 2026-10-05 is Game 1. Runs to win is 3:
// Gym (2, a must-hit) plus half of Read and Dishes (1 each), rounded up.
async function setup() {
  const t = new TestApp(env.db, '2026-10-02T15:00:00Z');
  const { token } = await t.signIn('review@example.com', CHICAGO);
  const ids = await createTasks(t, token, [{ name: 'Gym', points: 2 }, { name: 'Read' }, { name: 'Dishes' }]);
  await t.ok('putStarter', {
    token,
    params: { weekday: 1 },
    body: {
      name: 'Gym Day',
      threshold: 3,
      minTasks: null,
      lockTime: null,
      lineup: [
        { taskId: ids.Gym!, position: 1, required: true },
        { taskId: ids.Read!, position: 2, required: false },
        { taskId: ids.Dishes!, position: 3, required: false },
      ],
      bench: [],
    },
  });
  // Monday: only Gym gets checked off on the day. 2 of 3 runs: an L.
  t.at('2026-10-05', '20:00', CHICAGO);
  const game = (await t.ok('getToday', { token })).games[0]!;
  await t.ok('completeEntry', { token, params: { gameId: game.id, entryId: entry(game, 'Gym').id }, body: { clientAt: t.clock.now().toISOString() } });
  return { t, token, game };
}

function entry(game: GameDto, name: string) {
  const found = game.entries.find((e) => e.taskName === name);
  if (!found) throw new Error(`no entry ${name}`);
  return found;
}

describe("Scorer's review", () => {
  it('offers last night’s unchecked tasks the next morning and turns the L into a W', async () => {
    const { t, token, game } = await setup();
    // Monday goes final at midnight.
    t.at('2026-10-06', '00:01', CHICAGO);
    const morning = await t.ok('getToday', { token });
    expect(morning.review?.date).toBe('2026-10-05');
    const reviewed = morning.review!.games[0]!;
    expect(reviewed).toMatchObject({ id: game.id, status: 'final', result: 'L', runs: 2 });

    t.at('2026-10-06', '08:00', CHICAGO);
    const after = await t.ok('submitReview', { token, body: { date: '2026-10-05', entryIds: [entry(reviewed, 'Read').id] } });
    expect(after.review).toBeNull();
    const final = await t.ok('getGame', { token, params: { gameId: game.id } });
    expect(final).toMatchObject({ status: 'final', result: 'W', runs: 3, tasksDone: 2, rallyDeadline: null });
    expect(entry(final, 'Read')).toMatchObject({ checkedInReview: true, completedAt: '2026-10-06T04:59:59.000Z' });
    expect(entry(final, 'Gym').checkedInReview).toBe(false);
    expect(entry(final, 'Dishes').completedAt).toBeNull();
    expect(await t.ok('getCurrentSeason', { token })).toMatchObject({ wins: 1, losses: 0 });
    const series = await t.ok('getCurrentSeries', { token });
    expect(series).toMatchObject({ wins: 1, losses: 0 });
    expect(series?.games.find((g) => g.id === game.id)).toMatchObject({ result: 'W', runs: 3 });

    // Once only.
    expect(await t.fails('submitReview', { token, body: { date: '2026-10-05', entryIds: [] } }, 409)).toMatchObject({
      code: 'NOT_ELIGIBLE',
      reason: 'REVIEW_CLOSED',
    });
  });

  it('closes with nothing checked, and the L stands', async () => {
    const { t, token, game } = await setup();
    t.at('2026-10-06', '07:30', CHICAGO);
    expect((await t.ok('getToday', { token })).review).not.toBeNull();
    const after = await t.ok('submitReview', { token, body: { date: '2026-10-05', entryIds: [] } });
    expect(after.review).toBeNull();
    expect(await t.ok('getGame', { token, params: { gameId: game.id } })).toMatchObject({ result: 'L', runs: 2 });
    t.at('2026-10-06', '21:00', CHICAGO);
    expect((await t.ok('getToday', { token })).review).toBeNull();
  });

  it('is gone once the next day is over, answered or not', async () => {
    const { t, token } = await setup();
    t.at('2026-10-06', '23:59', CHICAGO);
    expect((await t.ok('getToday', { token })).review).not.toBeNull();
    t.at('2026-10-07', '00:01', CHICAGO);
    expect((await t.ok('getToday', { token })).review).toBeNull();
    expect(await t.fails('submitReview', { token, body: { date: '2026-10-05', entryIds: [] } }, 409)).toMatchObject({
      reason: 'REVIEW_CLOSED',
    });
  });

  it('only checks off last night’s unchecked lineup tasks', async () => {
    const { t, token, game } = await setup();
    t.at('2026-10-06', '08:00', CHICAGO);
    for (const id of [entry(game, 'Gym').id, game.id]) {
      expect(await t.fails('submitReview', { token, body: { date: '2026-10-05', entryIds: [id] } }, 400)).toMatchObject({
        code: 'VALIDATION_FAILED',
      });
    }
    // A rejected answer doesn't use the review up.
    expect((await t.ok('getToday', { token })).review).not.toBeNull();
  });

  it('skips a game with everything checked off', async () => {
    const { t, token, game } = await setup();
    for (const name of ['Read', 'Dishes']) {
      t.at('2026-10-05', '21:00', CHICAGO);
      await t.ok('completeEntry', { token, params: { gameId: game.id, entryId: entry(game, name).id }, body: { clientAt: t.clock.now().toISOString() } });
    }
    t.at('2026-10-06', '08:00', CHICAGO);
    expect((await t.ok('getToday', { token })).review).toBeNull();
  });
});
