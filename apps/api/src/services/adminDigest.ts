// The weekly admin email: every Monday from 8 a.m. (in the admin's own time zone), last
// week (Monday to Sunday) at a glance to each ADMIN_EMAILS address. The finalizer loop
// calls runAdminDigest every few minutes; app_settings remembers the week each address was
// sent, so it goes once a week, and a server asleep on Monday sends it when it wakes up.

import { addDays, localDateOf, localTimeOf, startOfLocalDay, weekday, type LocalDate } from '@7gs/rules';
import { and, asc, count, eq, gte, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Db } from '../db/client';
import { appSettings, games, signInRequests, users } from '../db/schema';
import type { Deps, EmailMessage } from '../deps';
import { describeError } from '../logger';

export const DIGEST_FROM = '08:00';
const settingKey = (email: string) => `admin_digest:${email}`;

export interface WeeklyReport {
  /** Monday and Sunday of the week covered. */
  from: LocalDate;
  to: LocalDate;
  timeZone: string;
  accounts: number;
  newAccounts: { email: string; displayName: string; createdAt: Date }[];
  /** Used the app since the week began. */
  active: number;
  /** Not seen since before the week began (or never). */
  quiet: { email: string; lastSeenAt: Date | null; createdAt: Date }[];
  games: { decided: number; won: number };
  signIns: {
    total: number;
    /** Refused: not on ALLOWED_EMAILS. */
    refused: { email: string; times: number; last: Date }[];
    /** Asked for a sign-in email but have no account: never used the code or link. */
    neverSignedIn: string[];
    emailFailed: number;
  };
}

/** Last week's numbers: the week before `monday`, in `timeZone`. */
export async function weeklyReport(db: Db, monday: LocalDate, timeZone: string): Promise<WeeklyReport> {
  const from = addDays(monday, -7);
  const start = startOfLocalDay(from, timeZone);
  const end = startOfLocalDay(monday, timeZone);
  const [total] = await db.select({ n: count() }).from(users);
  const fresh = await db
    .select({ email: users.email, displayName: users.displayName, createdAt: users.createdAt })
    .from(users)
    .where(and(gte(users.createdAt, start), lt(users.createdAt, end)))
    .orderBy(asc(users.createdAt));
  const [active] = await db.select({ n: count() }).from(users).where(gte(users.lastSeenAt, start));
  const quiet = await db
    .select({ email: users.email, lastSeenAt: users.lastSeenAt, createdAt: users.createdAt })
    .from(users)
    .where(and(lt(users.createdAt, start), or(isNull(users.lastSeenAt), lt(users.lastSeenAt, start))))
    .orderBy(sql`${users.lastSeenAt} DESC NULLS LAST`);
  const [played] = await db
    .select({ decided: count(), won: sql<number>`count(*) FILTER (WHERE ${games.result} = 'W')` })
    .from(games)
    .where(and(gte(games.playedDate, from), lt(games.playedDate, monday), inArray(games.result, ['W', 'L'])));
  const requests = await db
    .select()
    .from(signInRequests)
    .where(and(gte(signInRequests.requestedAt, start), lt(signInRequests.requestedAt, end)))
    .orderBy(asc(signInRequests.requestedAt));
  const refused = new Map<string, { email: string; times: number; last: Date }>();
  for (const r of requests.filter((r) => r.outcome === 'not_invited')) {
    const had = refused.get(r.email);
    refused.set(r.email, { email: r.email, times: (had?.times ?? 0) + 1, last: r.requestedAt });
  }
  const asked = [...new Set(requests.filter((r) => r.outcome !== 'not_invited').map((r) => r.email))];
  const known = asked.length
    ? new Set((await db.select({ email: users.email }).from(users).where(inArray(users.email, asked))).map((u) => u.email))
    : new Set<string>();
  return {
    from,
    to: addDays(monday, -1),
    timeZone,
    accounts: total?.n ?? 0,
    newAccounts: fresh,
    active: active?.n ?? 0,
    quiet,
    games: { decided: Number(played?.decided ?? 0), won: Number(played?.won ?? 0) },
    signIns: {
      total: requests.length,
      refused: [...refused.values()],
      neverSignedIn: asked.filter((e) => !known.has(e)),
      emailFailed: requests.filter((r) => r.outcome === 'email_failed').length,
    },
  };
}

const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function dayLabel(date: LocalDate): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function whenLabel(at: Date, timeZone: string): string {
  return at.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone });
}

export function adminDigestEmail(r: WeeklyReport, appUrl: string | null | undefined): EmailMessage {
  const week = `${dayLabel(r.from)} – ${dayLabel(r.to)}`;
  const subject = `7-Game Series weekly: ${plural(r.newAccounts.length, 'new account')}, ${r.active} active`;
  const winPct = r.games.decided ? ` (${Math.round((100 * r.games.won) / r.games.decided)}% won)` : '';
  const stats: [string, string][] = [
    ['Accounts', r.accounts.toLocaleString('en-US')],
    ['New this week', r.newAccounts.length.toLocaleString('en-US')],
    ['Active this week', r.active.toLocaleString('en-US')],
    ['Games decided', `${r.games.decided.toLocaleString('en-US')}${winPct}`],
    ['Sign-in requests', r.signIns.total.toLocaleString('en-US')],
  ];
  const sections: { title: string; lines: string[]; empty: string }[] = [
    {
      title: 'New accounts',
      lines: r.newAccounts.map((a) => `${a.email} · ${a.displayName} · ${whenLabel(a.createdAt, r.timeZone)}`),
      empty: 'None this week.',
    },
    {
      title: 'Refused sign-ins (not on the invite list)',
      lines: r.signIns.refused.map((x) => `${x.email} · ${plural(x.times, 'time')}, last ${whenLabel(x.last, r.timeZone)}`),
      empty: 'None.',
    },
    {
      title: 'Asked for a sign-in email but never signed in',
      lines: r.signIns.neverSignedIn,
      empty: 'None.',
    },
    {
      title: 'Quiet (not seen this week)',
      lines: r.quiet.map(
        (q) => `${q.email} · ${q.lastSeenAt ? `last seen ${whenLabel(q.lastSeenAt, r.timeZone)}` : `signed up ${whenLabel(q.createdAt, r.timeZone)}, not seen since`}`,
      ),
      empty: 'Everyone was in this week.',
    },
  ];
  if (r.signIns.emailFailed > 0) {
    sections.push({ title: 'Sign-in emails that failed to send', lines: [plural(r.signIns.emailFailed, 'email')], empty: '' });
  }
  const query = appUrl ? `${appUrl.replace(/\/$/, '')}/team/admin/query` : null;

  const text = [
    `7-Game Series · week of ${week}`,
    '',
    ...stats.map(([k, v]) => `${k}: ${v}`),
    ...sections.flatMap((s) => ['', `${s.title}:`, ...(s.lines.length ? s.lines.map((l) => `- ${l}`) : [s.empty])]),
    '',
    `Sent every Monday to ADMIN_EMAILS.${query ? ` More in Query: ${query}` : ''}`,
  ].join('\n');

  const label = 'margin:0 0 6px;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#c9c3b2';
  const statRows = stats
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 0;border-bottom:1px solid #1f5a3e;color:#c9c3b2">${esc(k)}</td><td align="right" style="padding:6px 0;border-bottom:1px solid #1f5a3e;font-weight:700;color:#f4efe1">${esc(v)}</td></tr>`,
    )
    .join('');
  const sectionHtml = sections
    .map(
      (s) =>
        `<p style="${label};margin-top:22px">${esc(s.title)}</p>` +
        (s.lines.length
          ? `<ul style="margin:0;padding:0 0 0 18px;line-height:1.55">${s.lines.map((l) => `<li style="margin:0 0 4px;word-break:break-word">${esc(l)}</li>`).join('')}</ul>`
          : `<p style="margin:0;color:#c9c3b2">${esc(s.empty)}</p>`),
    )
    .join('');
  const html = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body style="margin:0;padding:24px;background:#0c1f16;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#f4efe1">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center">
<table role="presentation" width="100%" style="max-width:480px;background:#123d2a;border-radius:12px;padding:28px" cellspacing="0" cellpadding="0"><tr><td>
<p style="margin:0 0 4px;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#f2c14e">7-Game Series · Admin</p>
<h1 style="margin:0 0 4px;font-size:22px;color:#f4efe1">Your week</h1>
<p style="margin:0 0 18px;color:#c9c3b2">${esc(week)}</p>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:15px">${statRows}</table>
${sectionHtml}
${query ? `<p style="margin:26px 0 0"><a href="${esc(query)}" style="display:inline-block;padding:12px 20px;border-radius:999px;background:#f2c14e;color:#0c1f16;font-weight:700;text-decoration:none">Open Query</a></p>` : ''}
<p style="margin:22px 0 0;font-size:13px;line-height:1.5;color:#c9c3b2">Sent every Monday to the ADMIN_EMAILS addresses.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

/** Sends the weekly email to each admin whose Monday 8 a.m. has passed and who hasn't had this week's. */
export async function runAdminDigest(deps: Deps, now: Date): Promise<{ sent: number }> {
  const admins = deps.config.adminEmails ?? [];
  if (!deps.mailer || admins.length === 0) return { sent: 0 };
  let sent = 0;
  for (const email of admins) {
    const [account] = await deps.db.select({ timeZone: users.timezone }).from(users).where(eq(users.email, email));
    const timeZone = account?.timeZone ?? 'UTC';
    const today = localDateOf(now, timeZone);
    const monday = addDays(today, 1 - weekday(today));
    if (today === monday && localTimeOf(now, timeZone) < DIGEST_FROM) continue;
    const key = settingKey(email);
    const [before] = await deps.db.select().from(appSettings).where(eq(appSettings.key, key));
    if (before && before.value >= monday) continue;
    // Claim the week first, so two overlapping runs can't both send it.
    const claimed = await deps.db
      .insert(appSettings)
      .values({ key, value: monday })
      .onConflictDoUpdate({ target: appSettings.key, set: { value: monday }, setWhere: lt(appSettings.value, monday) })
      .returning();
    if (claimed.length === 0) continue;
    try {
      await deps.mailer.sendMessage(email, adminDigestEmail(await weeklyReport(deps.db, monday, timeZone), deps.config.appUrl));
      sent++;
    } catch (error) {
      deps.log.error('Weekly admin email failed', { email, error: describeError(error) });
      // Try again on the next run.
      if (before) await deps.db.update(appSettings).set({ value: before.value }).where(eq(appSettings.key, key));
      else await deps.db.delete(appSettings).where(eq(appSettings.key, key));
    }
  }
  return { sent };
}
