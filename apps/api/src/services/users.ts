import type { CalendarDto, MeDto, MePatchDto } from '@7gs/contracts';
import { addDays, calendarPosition, isTheme, localDateOf, nextSeasonStartFor, seasonWindow, type Theme } from '@7gs/rules';
import { and, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { seasons, userAvatars, users, type UserRow } from '../db/schema';
import { conflict, validationFailed } from '../errors';
import { uuidv7 } from '../ids';
import { allowancesView } from './allowances';
import { ensureSeason, seasonStatusOn, syncSeasons } from './calendar';
import { ensureStarters } from './starters';
import { setOffDay } from './offDays';
import { hashPassword, verifyPassword } from './passwords';

const DISPLAY_NAME_MAX = 40;

/** The account's sport theme (baseball for anything unknown). */
export function themeOf(user: Pick<UserRow, 'theme'>): Theme {
  return isTheme(user.theme) ? user.theme : 'baseball';
}

export function displayNameFromEmail(email: string): string {
  const local = email.split('@')[0]?.trim() ?? '';
  return local.slice(0, DISPLAY_NAME_MAX) || 'Home Team';
}

/**
 * First sign-in: `start_date` is the local date in the device's zone, which anchors the
 * season calendar. Also creates the 7 empty starters and the Season 1 row.
 */
export async function findOrCreateUser(
  tx: Db,
  email: string,
  timezone: string,
  now: Date,
): Promise<{ user: UserRow; created: boolean }> {
  const startDate = localDateOf(now, timezone);
  const [created] = await tx
    .insert(users)
    .values({
      id: uuidv7(),
      email,
      displayName: displayNameFromEmail(email),
      timezone,
      startDate,
      defaultLockTime: null,
      finalizedThrough: addDays(startDate, -1),
      createdAt: now,
    })
    .onConflictDoNothing({ target: users.email })
    .returning();
  if (!created) {
    const [existing] = await tx.select().from(users).where(eq(users.email, email));
    if (!existing) throw new Error(`User ${email} vanished during sign-in`);
    return { user: existing, created: false };
  }
  await ensureStarters(tx, created, now);
  await syncSeasons(tx, created, startDate, now);
  return { user: created, created: true };
}

/** ADMIN_EMAILS, set once when the app is created (app.ts). */
let adminEmails: readonly string[] = [];

export function configureAdmins(emails: readonly string[]): void {
  adminEmails = emails.map((e) => e.trim().toLowerCase());
}

/** On the ADMIN_EMAILS list: may open the admin pages. */
export function isAdmin(email: string): boolean {
  return adminEmails.includes(email.trim().toLowerCase());
}

export async function meView(tx: Db, user: UserRow, now: Date): Promise<MeDto> {
  const today = localDateOf(now, user.timezone);
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    timezone: user.timezone,
    timezoneAuto: user.timezoneAuto,
    startDate: user.startDate,
    headStartFrom: user.headStartFrom,
    seasonStarts: user.seasonStarts,
    defaultLockTime: user.defaultLockTime,
    offDay: user.offDay,
    theme: themeOf(user),
    avatar: (await tx.select({ image: userAvatars.image }).from(userAvatars).where(eq(userAvatars.userId, user.id)))[0]?.image ?? null,
    seenRelease: user.seenRelease,
    isAdmin: isAdmin(user.email),
    hasPassword: user.passwordHash !== null,
    setupDone: user.setupDoneAt !== null,
    today,
    position: calendarPosition(user, today),
    allowances: await allowancesView(tx, user.id, today),
  };
}

/**
 * Profile edits. A new time zone applies from the next game: games already built keep
 * the zone they started in (GAME_DESIGN §10). A new default lock time applies to games
 * not built yet, like starter edits.
 */
export async function updateMe(tx: Db, user: UserRow, patch: MePatchDto, now: Date): Promise<UserRow> {
  const set: Partial<typeof users.$inferInsert> = {};
  if (patch.displayName !== undefined) set.displayName = patch.displayName;
  if (patch.timezone !== undefined) set.timezone = patch.timezone;
  if (patch.timezoneAuto !== undefined) set.timezoneAuto = patch.timezoneAuto;
  if (patch.defaultLockTime !== undefined) set.defaultLockTime = patch.defaultLockTime;
  if (patch.theme !== undefined) set.theme = patch.theme;
  if (patch.seenRelease !== undefined) set.seenRelease = patch.seenRelease;
  if (patch.setupDone === true && user.setupDoneAt === null) set.setupDoneAt = now;
  let saved = user;
  if (Object.keys(set).length > 0) {
    const [row] = await tx.update(users).set(set).where(eq(users.id, user.id)).returning();
    saved = row ?? user;
  }
  // 2.0: the off day moves from next week on (services/offDays).
  if (patch.offDay !== undefined && patch.offDay !== saved.offDay) saved = await setOffDay(tx, saved, patch.offDay, now);
  return saved;
}

/** Replace the team photo (validated by contracts AvatarUpload). */
export async function setAvatar(tx: Db, user: UserRow, image: string, now: Date): Promise<void> {
  await tx
    .insert(userAvatars)
    .values({ userId: user.id, image, updatedAt: now })
    .onConflictDoUpdate({ target: userAvatars.userId, set: { image, updatedAt: now } });
}

/** Back to the initials badge. */
export async function clearAvatar(tx: Db, user: UserRow): Promise<void> {
  await tx.delete(userAvatars).where(eq(userAvatars.userId, user.id));
}

/**
 * Start playing today instead of waiting for Opening Day (GAME_DESIGN §5). Only during
 * Spring Training. From today through Sunday the user plays real games that count toward
 * Season 1's record; that partial week isn't scored as a series. One-way: once games
 * exist they aren't taken back.
 */
export async function startHeadStart(tx: Db, user: UserRow, now: Date): Promise<UserRow> {
  const today = localDateOf(now, user.timezone);
  if (calendarPosition(user, today).phase !== 'preseason') {
    throw conflict('NOT_ELIGIBLE', 'You can only start early during Spring Training, before Opening Day.', 'NOT_PRESEASON');
  }
  const [row] = await tx.update(users).set({ headStartFrom: today }).where(eq(users.id, user.id)).returning();
  const started = row ?? { ...user, headStartFrom: today };
  // Season 1 now begins today.
  const window = seasonWindow(started, 1);
  await tx
    .update(seasons)
    .set({ startDate: window.start, status: 'active' })
    .where(and(eq(seasons.userId, user.id), eq(seasons.number, 1)));
  return started;
}

/**
 * Start the next season (GAME_DESIGN §5). Seasons never start on their own: during or after
 * Review Week the player picks Opening Day (the first Monday after Review Week, or the
 * coming Monday if that's passed), or once Review Week is over, a Head Start from today. A
 * season already scheduled can still add a Head Start before its Opening Day.
 */
export async function startNextSeason(tx: Db, user: UserRow, headStart: boolean, now: Date): Promise<UserRow> {
  const today = localDateOf(now, user.timezone);
  const pos = calendarPosition(user, today);
  const next = nextSeasonStartFor(user, today, headStart);
  if (!next) {
    if (pos.phase !== 'offseason') {
      throw conflict('NOT_ELIGIBLE', 'You can start the next season once this one is over.', 'SEASON_IN_PROGRESS');
    }
    if (headStart) {
      throw conflict('NOT_ELIGIBLE', 'A Head Start can begin once Review Week is over, before Opening Day.', 'REVIEW_WEEK');
    }
    throw conflict('NOT_ELIGIBLE', 'The next season is already set to start.', 'ALREADY_SCHEDULED');
  }
  const seasonStarts = [...user.seasonStarts.slice(0, next.seasonNumber - 2), next.start];
  const [row] = await tx.update(users).set({ seasonStarts }).where(eq(users.id, user.id)).returning();
  const started = row ?? { ...user, seasonStarts };
  // The upcoming season's row (made during Review Week for its goal) moves to the chosen dates.
  const season = await ensureSeason(tx, started, next.seasonNumber, today, now);
  const window = seasonWindow(started, next.seasonNumber);
  await tx
    .update(seasons)
    .set({ startDate: window.start, playEndDate: window.playEnd, offseasonEndDate: window.offseasonEnd, status: seasonStatusOn(window, today) })
    .where(eq(seasons.id, season.id));
  return started;
}

export function calendarView(user: UserRow, now: Date): CalendarDto {
  const today = localDateOf(now, user.timezone);
  const position = calendarPosition(user, today);
  return {
    signupDate: user.startDate,
    today,
    position,
    seasons: [seasonWindow(user, position.seasonNumber), seasonWindow(user, position.seasonNumber + 1)],
  };
}

/** Set or change the password (hashed with scrypt). Changing needs the current one. */
export async function setPassword(tx: Db, user: UserRow, current: string | undefined, password: string): Promise<UserRow> {
  await assertCurrentPassword(user, current);
  const [row] = await tx.update(users).set({ passwordHash: await hashPassword(password) }).where(eq(users.id, user.id)).returning();
  return row ?? user;
}

/** Back to email-only sign-in. Needs the current password. */
export async function removePassword(tx: Db, user: UserRow, current: string): Promise<UserRow> {
  await assertCurrentPassword(user, current);
  const [row] = await tx.update(users).set({ passwordHash: null }).where(eq(users.id, user.id)).returning();
  return row ?? user;
}

async function assertCurrentPassword(user: UserRow, current: string | undefined): Promise<void> {
  if (user.passwordHash === null) return;
  if (!current || !(await verifyPassword(current, user.passwordHash))) {
    throw validationFailed([{ path: 'current', message: 'That isn’t your current password.' }], 'That isn’t your current password.');
  }
}
