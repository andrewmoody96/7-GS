// The weekly admin email (Mondays from 8 a.m. in the admin's zone, once a week).

import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it } from 'vitest';
import type { EmailMessage, Mailer } from '../src/deps';
import { runAdminDigest } from '../src/services/adminDigest';
import { configureAdmins } from '../src/services/users';
import { CHICAGO, rowsOf, TestApp, useTestDb } from './helpers';

const env = useTestDb();
afterAll(() => configureAdmins([]));

function mailbox() {
  const mailed: { email: string; message: EmailMessage }[] = [];
  const mailer: Mailer = {
    async sendMagicLink() {},
    async sendMessage(email, message) {
      mailed.push({ email, message });
    },
  };
  return { mailed, mailer };
}

const config = {
  cookieSecure: false,
  validateResponses: true,
  adminEmails: ['boss@example.com'],
  allowedEmails: ['boss@example.com', 'pat@example.com', 'sam@example.com', 'lee@example.com'],
  appUrl: 'https://7gs.example.com',
};

describe('weekly admin email', () => {
  it('sends last week at a glance on Monday from 8 a.m., once', async () => {
    // Two accounts before the week, then a week of play (Oct 5–11).
    const t = new TestApp(env.db, '2026-10-01T15:00:00Z', { config });
    await t.signIn('boss@example.com', CHICAGO);
    await t.signIn('lee@example.com', CHICAGO); // never comes back
    t.at('2026-10-06', '09:00', CHICAGO);
    const pat = await t.signIn('pat@example.com', CHICAGO);
    await t.fails('requestMagicLink', { body: { email: 'stranger@example.org' } }, 403);
    await t.fails('requestMagicLink', { body: { email: 'stranger@example.org' } }, 403);
    await t.ok('requestMagicLink', { body: { email: 'sam@example.com' } }); // never uses it
    t.at('2026-10-09', '18:00', CHICAGO);
    await t.ok('getToday', { token: pat.token });
    t.at('2026-10-12', '07:59', CHICAGO);
    await t.finalize();

    const { mailed, mailer } = mailbox();
    const deps = { ...t.deps, mailer };
    expect(await runAdminDigest(deps, t.clock.now())).toEqual({ sent: 0 }); // not 8 yet

    t.at('2026-10-12', '08:05', CHICAGO);
    expect(await runAdminDigest(deps, t.clock.now())).toEqual({ sent: 1 });
    expect(mailed).toHaveLength(1);
    const { email, message } = mailed[0]!;
    expect(email).toBe('boss@example.com');
    expect(message.subject).toBe('7-Game Series weekly: 1 new account, 1 active');
    const decided = rowsOf<{ n: string | number }>(
      await t.db.execute(sql`SELECT count(*) AS n FROM games WHERE played_date BETWEEN '2026-10-05' AND '2026-10-11' AND result IS NOT NULL`),
    )[0]!.n;
    expect(message.text).toContain('7-Game Series · week of Oct 5 – Oct 11');
    expect(message.text).toContain('Accounts: 3');
    expect(message.text).toContain(`Games decided: ${Number(decided)}`);
    expect(message.text).toContain('New accounts:\n- pat@example.com · pat · Oct 6, 9:00 AM');
    expect(message.text).toContain('Refused sign-ins (not on the invite list):\n- stranger@example.org · 2 times, last Oct 6, 9:00 AM');
    expect(message.text).toContain('Asked for a sign-in email but never signed in:\n- sam@example.com');
    expect(message.text).toContain('Quiet (not seen this week):\n- boss@example.com · signed up Oct 1, 10:00 AM, not seen since');
    expect(message.text).toContain('- lee@example.com');
    expect(message.text).toContain('More in Query: https://7gs.example.com/team/admin/query');
    expect(message.html).toContain('stranger@example.org');

    // Once a week: not again on Monday, nor later in the week.
    t.at('2026-10-12', '20:00', CHICAGO);
    expect(await runAdminDigest(deps, t.clock.now())).toEqual({ sent: 0 });
    t.at('2026-10-15', '10:00', CHICAGO);
    expect(await runAdminDigest(deps, t.clock.now())).toEqual({ sent: 0 });
    t.at('2026-10-19', '08:00', CHICAGO);
    expect(await runAdminDigest(deps, t.clock.now())).toEqual({ sent: 1 });
    expect(mailed[1]!.message.text).toContain('week of Oct 12 – Oct 18');
  });

  it('goes out later in the week if the server slept through Monday, and retries a failed send', async () => {
    const t = new TestApp(env.db, '2026-10-01T15:00:00Z', { config });
    await t.signIn('boss@example.com', CHICAGO);
    let fail = true;
    const sent: string[] = [];
    const mailer: Mailer = {
      async sendMagicLink() {},
      async sendMessage(_email, message) {
        if (fail) throw new Error('provider down');
        sent.push(message.subject);
      },
    };
    const deps = { ...t.deps, mailer };
    t.at('2026-10-14', '15:00', CHICAGO); // Wednesday
    expect(await runAdminDigest(deps, t.clock.now())).toEqual({ sent: 0 });
    fail = false;
    expect(await runAdminDigest(deps, t.clock.now())).toEqual({ sent: 1 });
    expect(await runAdminDigest(deps, t.clock.now())).toEqual({ sent: 0 });
    expect(sent).toHaveLength(1);
  });

  it('sends nothing without an email provider or ADMIN_EMAILS', async () => {
    const t = new TestApp(env.db, '2026-10-12T14:00:00Z', { config });
    expect(await runAdminDigest(t.deps, t.clock.now())).toEqual({ sent: 0 });
    const { mailer } = mailbox();
    expect(await runAdminDigest({ ...t.deps, mailer, config: { ...config, adminEmails: [] } }, t.clock.now())).toEqual({ sent: 0 });
  });
});
