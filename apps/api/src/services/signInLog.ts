// The sign-in log (sign_in_requests): every request for a sign-in email, kept 90 days, for
// the admin pages and the weekly admin email.

import { lt } from 'drizzle-orm';
import type { Db } from '../db/client';
import { signInRequests } from '../db/schema';
import { uuidv7 } from '../ids';
import type { Logger } from '../logger';
import { describeError } from '../logger';

/** sent: emailed · not_invited: refused, not on ALLOWED_EMAILS · email_failed · no_email: no provider (dev sign-in only). */
export type SignInOutcome = 'sent' | 'not_invited' | 'email_failed' | 'no_email';

export const SIGN_IN_LOG_DAYS = 90;

/** Records one request. Never fails the sign-in: a logging problem is only logged. */
export async function recordSignInRequest(deps: { db: Db; log: Logger }, email: string, outcome: SignInOutcome, now: Date): Promise<void> {
  try {
    await deps.db.insert(signInRequests).values({ id: uuidv7(), email, requestedAt: now, outcome });
  } catch (error) {
    deps.log.error('Sign-in log write failed', { email, outcome, error: describeError(error) });
  }
}

/** Drops requests older than 90 days (the finalizer calls this). */
export async function pruneSignInLog(db: Db, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - SIGN_IN_LOG_DAYS * 24 * 60 * 60 * 1000);
  const gone = await db.delete(signInRequests).where(lt(signInRequests.requestedAt, cutoff)).returning({ id: signInRequests.id });
  return gone.length;
}
