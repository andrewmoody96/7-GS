// The admin Query page (read-only SQL, pages of 50, sorted by any column, CSV) and the
// sign-in log it can read.

import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import { configureAdmins } from '../src/services/users';
import { CHICAGO, rowsOf, TestApp, useTestDb } from './helpers';

const env = useTestDb();
const adminConfig = { cookieSecure: false, validateResponses: true, adminEmails: ['boss@example.com'] };
afterAll(() => configureAdmins([]));

async function unlockedBoss(t: TestApp): Promise<string> {
  const boss = await t.signIn('boss@example.com', CHICAGO);
  await t.ok('setPassword', { token: boss.token, body: { password: 'correct horse battery' } });
  await t.ok('unlockAdmin', { token: boss.token, body: { password: 'correct horse battery' } });
  return boss.token;
}

const SERIES = 'SELECT n, (n % 7) AS mod, CASE WHEN n % 10 = 0 THEN NULL ELSE n::text END AS label FROM generate_series(1, 120) AS n';

describe('admin: query', () => {
  it('pages a result 50 rows at a time, with the total', async () => {
    const t = new TestApp(env.db, '2026-10-02T15:00:00Z', { config: adminConfig });
    const token = await unlockedBoss(t);
    const first = await t.ok('adminQuery', { token, body: { sql: `${SERIES} ORDER BY n;` } });
    expect(first).toMatchObject({ columns: ['n', 'mod', 'label'], total: 120, page: 1, pageSize: 50 });
    expect(first.rows).toHaveLength(50);
    expect(first.rows[0]).toEqual(['1', '1', '1']);
    expect(first.rows[9]).toEqual(['10', '3', null]);
    const last = await t.ok('adminQuery', { token, body: { sql: `${SERIES} ORDER BY n`, page: 3 } });
    expect(last.rows.map((r) => r[0])).toEqual(Array.from({ length: 20 }, (_, i) => String(101 + i)));
    const past = await t.ok('adminQuery', { token, body: { sql: SERIES, page: 9 } });
    expect(past).toMatchObject({ rows: [], total: 120 });
  });

  it('sorts the whole result by any column, by its real type, nulls last', async () => {
    const t = new TestApp(env.db, '2026-10-02T15:00:00Z', { config: adminConfig });
    const token = await unlockedBoss(t);
    const desc = await t.ok('adminQuery', { token, body: { sql: SERIES, sort: { column: 1, dir: 'desc' } } });
    expect(desc.rows.slice(0, 3).map((r) => r[0])).toEqual(['120', '119', '118']); // numbers, not text
    const byLabel = await t.ok('adminQuery', { token, body: { sql: SERIES, page: 3, sort: { column: 3, dir: 'desc' } } });
    expect(byLabel.rows.at(-1)).toEqual([expect.any(String), expect.any(String), null]);
    const error = await t.fails('adminQuery', { token, body: { sql: SERIES, sort: { column: 4, dir: 'asc' } } }, 400);
    expect(error.message).toMatch(/no column 4/);
  });

  it('keeps repeated column names apart and cuts long values short', async () => {
    const t = new TestApp(env.db, '2026-10-02T15:00:00Z', { config: adminConfig });
    const token = await unlockedBoss(t);
    const r = await t.ok('adminQuery', {
      token,
      body: { sql: `SELECT 1 AS id, 2 AS id, repeat('x', 1000) AS long, now() AS at, '{"a":1}'::jsonb AS doc -- trailing comment` },
    });
    expect(r.columns).toEqual(['id', 'id', 'long', 'at', 'doc']);
    expect(r.rows[0]!.slice(0, 2)).toEqual(['1', '2']);
    expect(r.rows[0]![2]).toBe(`${'x'.repeat(300)}…`);
    expect(r.rows[0]![4]).toBe('{"a": 1}');
  });

  it('reads every table, and never changes anything', async () => {
    const t = new TestApp(env.db, '2026-10-02T15:00:00Z', { config: adminConfig });
    const token = await unlockedBoss(t);
    await t.signIn('pat@example.com', CHICAGO);
    const users = await t.ok('adminQuery', { token, body: { sql: 'select email from users', sort: { column: 1, dir: 'asc' } } });
    expect(users.rows).toEqual([['boss@example.com'], ['pat@example.com']]);

    for (const sql of [
      "UPDATE users SET display_name = 'x'",
      "WITH gone AS (DELETE FROM users RETURNING *) SELECT * FROM gone",
      "SELECT 1; DELETE FROM users",
      "SELECT 1) AS q; DELETE FROM users; SELECT (1",
    ]) {
      await t.fails('adminQuery', { token, body: { sql } }, 400);
      await t.fails('adminQueryCsv', { token, body: { sql } }, 400);
    }
    const still = await t.ok('adminQuery', { token, body: { sql: 'select count(*) from users' } });
    expect(still.rows).toEqual([['2']]);
    const bad = await t.fails('adminQuery', { token, body: { sql: 'select * from no_such_table' } }, 400);
    expect(bad.message).toMatch(/no_such_table/);
  });

  it('downloads the whole result as CSV, sorted, values in full', async () => {
    const t = new TestApp(env.db, '2026-10-02T15:00:00Z', { config: adminConfig });
    const token = await unlockedBoss(t);
    const { csv, rows, clipped } = await t.ok('adminQueryCsv', { token, body: { sql: SERIES, sort: { column: 1, dir: 'desc' } } });
    expect({ rows, clipped }).toEqual({ rows: 120, clipped: false });
    const lines = csv.trimEnd().split('\r\n');
    expect(lines).toHaveLength(121);
    expect(lines.slice(0, 3)).toEqual(['n,mod,label', '120,1,', '119,0,119']);
    const quoted = await t.ok('adminQueryCsv', { token, body: { sql: `SELECT 'a, "b"' AS v, repeat('y', 1000) AS long` } });
    expect(quoted.csv).toBe(`v,long\r\n"a, ""b""",${'y'.repeat(1000)}\r\n`);
  });

  it('lists every table and its columns for autocomplete', async () => {
    const t = new TestApp(env.db, '2026-10-02T15:00:00Z', { config: adminConfig });
    const token = await unlockedBoss(t);
    const { tables } = await t.ok('adminSchema', { token });
    const users = tables.find((x) => x.name === 'users')!;
    expect(users.columns.slice(0, 2)).toEqual([
      { name: 'id', type: 'uuid' },
      { name: 'email', type: 'text' },
    ]);
    expect(tables.map((x) => x.name)).toContain('sign_in_requests');
    expect(tables.some((x) => x.name.startsWith('__'))).toBe(false);
  });

  it('needs the admin unlock, and is a plain 404 for everyone else', async () => {
    const t = new TestApp(env.db, '2026-10-02T15:00:00Z', { config: adminConfig });
    const boss = await t.signIn('boss@example.com', CHICAGO);
    await t.ok('setPassword', { token: boss.token, body: { password: 'correct horse battery' } });
    expect(await t.fails('adminQuery', { token: boss.token, body: { sql: 'select 1' } }, 409)).toMatchObject({ reason: 'ADMIN_LOCKED' });
    const nosy = await t.signIn('nosy@example.com', CHICAGO);
    expect((await t.fails('adminQuery', { token: nosy.token, body: { sql: 'select 1' } }, 404)).code).toBe('NOT_FOUND');
    expect((await t.fails('adminQueryCsv', { token: nosy.token, body: { sql: 'select 1' } }, 404)).code).toBe('NOT_FOUND');
    expect((await t.fails('adminSchema', { token: nosy.token }, 404)).code).toBe('NOT_FOUND');
  });
});

describe('sign-in log', () => {
  it('records every request for a sign-in email, refused ones too, for 90 days', async () => {
    const t = new TestApp(env.db, '2026-10-02T15:00:00Z', { config: { ...adminConfig, allowedEmails: ['boss@example.com', 'pat@example.com'] } });
    const token = await unlockedBoss(t);
    await t.fails('requestMagicLink', { body: { email: 'Stranger@Example.com' } }, 403);
    await t.ok('requestMagicLink', { body: { email: 'pat@example.com' } });
    const log = await t.ok('adminQuery', { token, body: { sql: 'select email, outcome, requested_at from sign_in_requests order by email' } });
    expect(log.rows.map((r) => r.slice(0, 2))).toEqual([
      ['boss@example.com', 'no_email'],
      ['pat@example.com', 'no_email'],
      ['stranger@example.com', 'not_invited'],
    ]);

    const count = async () => rowsOf<{ n: number | string }>(await t.db.execute(sql`SELECT count(*) AS n FROM sign_in_requests`))[0]!.n;
    t.clock.set('2026-12-31T14:59:00Z'); // 89 days, 23:59 later
    await t.finalize();
    expect(Number(await count())).toBe(3);
    t.clock.set('2026-12-31T15:01:00Z');
    await t.finalize();
    expect(Number(await count())).toBe(0);
  });
});
