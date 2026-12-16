import { PASSWORD_MIN, type MeDto, type SeasonDto } from '@7gs/contracts';
import { gamesInSeason, GAMES_PER_SEASON, HEAD_START_SERIES, seasonPace, THEME_TERMS } from '@7gs/rules';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useApi, useCheckoffQueue } from '../app/context';
import { deviceTimeZone } from '../app/hooks';
import {
  forgetCachedMe,
  useClearAvatar,
  useRemovePassword,
  useSetAvatar,
  useSetPassword,
  useUpdateMe,
  useUpdateSeasonGoal,
} from '../app/queries';
import { errorMessage } from '../app/errors';
import { getThemePref, setThemePref, type ThemePref } from '../app/theme';
import { useNotify } from '../app/toast';
import { Stepper, Switch } from '../components/Controls';
import { IconChevronRight } from '../components/icons';
import { PhotoCropSheet } from '../components/PhotoCropSheet';
import { Sheet } from '../components/Sheet';
import { Tile } from '../components/Tile';
import { formatTimeOfDay, formatWinPct, signed } from '../lib/format';
import { AVAILABLE_THEMES, vocab } from '../vocab';
import { checkForUpdate, useUpdateAvailable } from '../app/update';
import { TeamBadge } from '../components/Badges';
import { APP_VERSION, versionLabel } from '../releaseNotes';

// A function, not a constant: the labels follow the account's theme.
const statusLabel = (): Record<SeasonDto['status'], string> => ({
  upcoming: vocab.term.preseason,
  active: 'In progress',
  offseason: vocab.term.offseason,
  complete: 'Complete',
});

export const seasonStatusLabel = (status: SeasonDto['status']) => statusLabel()[status];

/** The season's game count (more in Season 1 after a Head Start) and whether a Head Start is on. */
export function seasonTotals(me: MeDto | undefined, season: SeasonDto): { total: number; headStart: boolean } {
  const pos = me?.position;
  return {
    total: me ? gamesInSeason(me, season.number) : GAMES_PER_SEASON,
    headStart: pos?.phase === 'season' && pos.seriesNumber === HEAD_START_SERIES,
  };
}

/** A stat tile; with `to` the whole tile opens that page. */
export interface StatItem {
  label: string;
  value: string;
  /** A small second line under the value: "Best 6". */
  note?: string;
  to?: string;
}

/** The season's stat tiles: run differential, Rally wins, series record, streak, games left, then `extra`. */
export function seasonStatItems(s: SeasonDto, total: number, extra: StatItem[] = []): StatItem[] {
  const stats: StatItem[] = [
    { label: vocab.terms.runDifferential, value: signed(s.displayDifferential) },
    { label: vocab.terms.rallyWins, value: String(s.rallyWins) },
    { label: vocab.terms.seriesRecord, value: `${s.seriesWon}–${s.seriesLost}` },
    // The streak now, and the season's best under it.
    { label: vocab.terms.winStreak, value: String(s.currentWinStreak), note: `Best ${s.longestWinStreak}` },
    { label: 'Games left', value: String(seasonPace(s.wins, s.losses, 0, s.noDecisions, total).remaining) },
  ];
  // Suspended games that ended with no decision: neither a W nor an L.
  if (s.noDecisions > 0) stats.splice(2, 0, { label: vocab.terms.noDecisions, value: String(s.noDecisions) });
  return [...stats, ...extra];
}

/** Stat tiles, three across; a tile with `to` opens that page. */
export function StatGrid({ items }: { items: StatItem[] }) {
  return (
    <dl className="statgrid">
      {items.map(({ label, value, note, to }) => (
        <div key={label} className={`stat${to ? ' stat--link' : ''}`}>
          <dt>
            {to ? (
              <Link to={to} className="stat__link">
                {label}
              </Link>
            ) : (
              label
            )}
          </dt>
          <dd>
            {value}
            {note ? <small className="stat__note">{note}</small> : null}
            {to ? <IconChevronRight className="stat__chevron" aria-hidden="true" /> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function Standings({
  season: s,
  total,
  extra = [],
  afterBoard,
  showStats = true,
}: {
  season: SeasonDto;
  total: number;
  extra?: StatItem[];
  /** Shown right under the record board (Team: your division). */
  afterBoard?: ReactNode;
  /** false: the caller shows the stat tiles itself (Team, which places them on a wide screen). */
  showStats?: boolean;
}) {
  const played = s.wins + s.losses;
  const winPct = played === 0 ? null : Math.round((s.wins / played) * 1000) / 1000;
  return (
    <>
      <section className="board board--record" aria-label={`${vocab.term.season} ${vocab.terms.record.toLowerCase()}`}>
        <p className="board__eyebrow">
          {vocab.term.season} {vocab.terms.record.toLowerCase()}
        </p>
        <div className="record">
          <div className="record__side">
            <Tile value={s.wins} size="l" />
            <span className="record__label">{vocab.terms.win}</span>
          </div>
          <span className="record__dash" aria-hidden="true">
            –
          </span>
          <div className="record__side">
            <Tile value={s.losses} size="l" />
            <span className="record__label">{vocab.terms.loss}</span>
          </div>
          <div className="record__pct">
            <span className="record__pctnum">{formatWinPct(winPct)}</span>
            <span className="record__label">{vocab.terms.winPct}</span>
          </div>
        </div>
      </section>
      {afterBoard}
      {showStats ? <StatGrid items={seasonStatItems(s, total, extra)} /> : null}
    </>
  );
}

export function Pace({ season: s, total }: { season: SeasonDto; total: number }) {
  if (s.winGoal === null) {
    return (
      <section className="card pace">
        <h2 className="card__title">{vocab.terms.winGoal}</h2>
        <p className="muted">No goal set. A goal turns every game into a pace race, even after a series is decided.</p>
      </section>
    );
  }
  const pace = seasonPace(s.wins, s.losses, s.winGoal, s.noDecisions, total);
  const pct = (n: number) => `${Math.min(100, (n / s.winGoal!) * 100)}%`;
  const gb = Math.abs(pace.gamesBehind).toFixed(1);
  const verdict = !pace.goalStillPossible
    ? 'Out of reach this season'
    : pace.gamesBehind === 0
      ? 'Right on pace'
      : pace.onPace
        ? `${gb} games ahead of pace`
        : `${gb} ${vocab.terms.gamesBehind}`;
  return (
    <section className="card pace" aria-labelledby="pace-title">
      <header className="card__head">
        <h2 id="pace-title" className="card__title">
          Pace · goal {s.winGoal} wins
        </h2>
        <p className={`pace__verdict pace__verdict--${pace.onPace ? 'ahead' : 'behind'}`}>{verdict}</p>
      </header>
      <div
        className="pacebar"
        role="meter"
        aria-label="Wins toward goal"
        aria-valuemin={0}
        aria-valuemax={s.winGoal}
        aria-valuenow={s.wins}
        aria-valuetext={`${s.wins} of ${s.winGoal} wins; goal pace is ${pace.expectedWins}`}
      >
        <span className="pacebar__fill" style={{ width: pct(s.wins) }} />
        <span className="pacebar__mark" style={{ left: pct(pace.expectedWins) }} title={`Goal pace: ${pace.expectedWins}`} />
      </div>
      <dl className="pace__facts">
        <div>
          <dt>Wins</dt>
          <dd>{s.wins}</dd>
        </div>
        <div>
          <dt>Goal pace</dt>
          <dd>{pace.expectedWins}</dd>
        </div>
        <div>
          <dt>Projected</dt>
          <dd>{pace.projectedWins ?? '—'}</dd>
        </div>
        <div>
          <dt>Still needed</dt>
          <dd>
            {pace.winsNeeded} <small>in {pace.remaining}</small>
          </dd>
        </div>
      </dl>
    </section>
  );
}

export function GoalCard({
  season: s,
  total,
  phase,
  headStart,
}: {
  season: SeasonDto;
  total: number;
  phase: MeDto['position']['phase'];
  headStart: boolean;
}) {
  const update = useUpdateSeasonGoal();
  // A reasonable default: a bit better than winning 4 of every 7.
  const suggested = Math.round(total * 0.6);
  const [goal, setGoal] = useState(s.winGoal ?? suggested);
  useEffect(() => setGoal(s.winGoal ?? suggested), [s.winGoal, suggested]);
  // During a Head Start the goal stays open until Opening Day.
  const open = headStart || (s.status === 'upcoming' && phase !== 'season');
  return (
    <section className="card goal" aria-labelledby="goal-title">
      <header className="card__head">
        <h2 id="goal-title" className="card__title">
          Set the {vocab.terms.winGoal.toLowerCase()}
        </h2>
        <p className="card__sub">
          {open
            ? headStart
              ? `Out of ${total} games, Head Start included. Locks on Opening Day.`
              : `Out of ${total} games. Locked once the season starts.`
            : phase === 'offseason'
              ? `Next season’s goal can’t be set from here yet.`
              : `Goals are set in ${vocab.term.preseason} or ${vocab.term.offseason}.`}
        </p>
      </header>
      {open ? (
        <div className="goal__row">
          <Stepper label={`${vocab.terms.winGoal} (wins)`} value={goal} min={1} max={total} onChange={setGoal} />
          <button
            type="button"
            className="btn btn--primary"
            disabled={update.isPending || goal === s.winGoal}
            onClick={() => update.mutate({ seasonId: s.id, winGoal: goal })}
          >
            Save goal
          </button>
        </div>
      ) : (
        <p className="goal__locked">
          {s.winGoal !== null ? `${s.winGoal} wins` : 'No goal'} · <span className="muted">locked</span>
        </p>
      )}
    </section>
  );
}

export function Clubhouse({ me }: { me: MeDto }) {
  const api = useApi();
  const queue = useCheckoffQueue();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const updateMe = useUpdateMe();
  const [name, setName] = useState(me.displayName);
  const [theme, setTheme] = useState<ThemePref>(getThemePref);
  const nameId = useId();
  const themeId = useId();
  const sportId = useId();
  const [deleting, setDeleting] = useState(false);
  // Signing out and deleting both leave nothing of this account on the device.
  const leave = async () => {
    queue.clear();
    forgetCachedMe();
    qc.clear();
    try {
      // Don't leave this account's cached API responses on the device.
      if (typeof caches !== 'undefined') await caches.delete('7gs-api');
    } catch {
      // Cache Storage unavailable (insecure context or tests).
    }
    navigate('/sign-in', { replace: true });
  };
  const logout = useMutation({ mutationFn: () => api.call('logout'), onSettled: leave });

  return (
    <section className="card clubhouse" aria-labelledby="clubhouse-title">
      <header className="card__head">
        <h2 id="clubhouse-title" className="card__title">
          Team & account
        </h2>
        <p className="card__sub">{me.email}</p>
      </header>
      <form
        className="field clubhouse__name"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim() && name.trim() !== me.displayName) updateMe.mutate({ displayName: name.trim() });
        }}
      >
        <label className="field__label" htmlFor={nameId}>
          Team name
        </label>
        <div className="addtask__row">
          <input id={nameId} className="input" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          <button type="submit" className="btn" disabled={!name.trim() || name.trim() === me.displayName || updateMe.isPending}>
            Save
          </button>
        </div>
      </form>
      <TeamPhoto me={me} />
      <PasswordSettings me={me} />
      <TimeZoneSettings me={me} />
      <OffDaySettings me={me} />
      <dl className="facts">
        <div>
          <dt>Default {vocab.term.lockedAt.toLowerCase()}</dt>
          <dd>{me.defaultLockTime ? formatTimeOfDay(me.defaultLockTime) : 'First check-off'}</dd>
        </div>
      </dl>
      <div className="field">
        <span className="field__label" id={sportId}>
          Sport
        </span>
        <div className="segmented" role="radiogroup" aria-labelledby={sportId}>
          {AVAILABLE_THEMES.map((sport) => (
            <label key={sport} className={`segmented__item${me.theme === sport ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name="sport"
                className="sr-only"
                checked={me.theme === sport}
                disabled={updateMe.isPending}
                onChange={() => updateMe.mutate({ theme: sport })}
              />
              {THEME_TERMS[sport].name}
            </label>
          ))}
        </div>
        <p className="field__hint">Changes the words and the look, never the rules or your record.</p>
      </div>
      <div className="field">
        <span className="field__label" id={themeId}>
          Look
        </span>
        <div className="segmented" role="radiogroup" aria-labelledby={themeId}>
          {(['system', 'light', 'dark'] as const).map((pref) => (
            <label key={pref} className={`segmented__item${theme === pref ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name="theme"
                className="sr-only"
                checked={theme === pref}
                onChange={() => {
                  setTheme(pref);
                  setThemePref(pref);
                }}
              />
              {pref === 'system' ? 'Auto' : pref === 'light' ? vocab.flavor.light : vocab.flavor.dark}
            </label>
          ))}
        </div>
      </div>
      <AppUpdateCheck />
      <div className="clubhouse__exit">
        <button type="button" className="btn btn--quiet btn--danger-text" onClick={() => logout.mutate()} disabled={logout.isPending}>
          Sign out
        </button>
        <button type="button" className="clubhouse__delete" onClick={() => setDeleting(true)}>
          Delete account
        </button>
      </div>
      <DeleteAccountSheet open={deleting} email={me.email} onClose={() => setDeleting(false)} onDeleted={leave} />
    </section>
  );
}

/**
 * Settings → Password (optional). With one, sign-in takes the email code or link plus the
 * password, so the email alone isn't enough. Admin pages need one.
 */
/** Every zone the browser knows, for a fixed time zone; just the current one if it can't list them. */
function timeZones(current: string): string[] {
  try {
    const all = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
    return all.includes(current) ? all : [current, ...all];
  } catch {
    return [current];
  }
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] as const;

/** One standing off day a week (1 = Monday … 7 = Sunday), from the next week that hasn't started. */
function OffDaySettings({ me }: { me: MeDto }) {
  const updateMe = useUpdateMe();
  const notify = useNotify();
  const selectId = useId();
  const hintId = useId();
  return (
    <div className="field">
      <label className="field__label" htmlFor={selectId}>
        {vocab.rest.settingsLegend}
      </label>
      <select
        id={selectId}
        className="input"
        aria-describedby={hintId}
        value={me.offDay ?? ''}
        disabled={updateMe.isPending}
        onChange={(e) => {
          const offDay = e.target.value === '' ? null : Number(e.target.value);
          updateMe.mutate(
            { offDay },
            { onSuccess: () => notify(vocab.rest.saved(offDay === null ? null : WEEKDAYS[offDay - 1]!), 'success') },
          );
        }}
      >
        <option value="">{vocab.rest.none}</option>
        {WEEKDAYS.map((day, i) => (
          <option key={day} value={i + 1}>
            {day}
          </option>
        ))}
      </select>
      <p className="fine" id={hintId}>
        {vocab.rest.settingsHint}
      </p>
    </div>
  );
}

/** Follow the phone's time zone (the default), or keep a fixed one, e.g. home time while travelling. */
function TimeZoneSettings({ me }: { me: MeDto }) {
  const updateMe = useUpdateMe();
  const selectId = useId();
  const device = deviceTimeZone();
  return (
    <div className="field">
      <span className="field__label">Time zone</span>
      <Switch
        label="Use my phone’s time zone"
        checked={me.timezoneAuto}
        disabled={updateMe.isPending}
        onChange={(on) => updateMe.mutate(on ? { timezoneAuto: true, timezone: device } : { timezoneAuto: false })}
      />
      {me.timezoneAuto ? (
        <p className="fine">Now {me.timezone.replace(/_/g, ' ')}. When your phone’s changes, your next game uses it.</p>
      ) : (
        <>
          <label className="sr-only" htmlFor={selectId}>
            Fixed time zone
          </label>
          <select
            id={selectId}
            className="input"
            value={me.timezone}
            disabled={updateMe.isPending}
            onChange={(e) => updateMe.mutate({ timezone: e.target.value })}
          >
            {timeZones(me.timezone).map((zone) => (
              <option key={zone} value={zone}>
                {zone.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
          <p className="fine">Your days stay on this zone wherever your phone is. A change starts with your next game.</p>
        </>
      )}
    </div>
  );
}

function PasswordSettings({ me }: { me: MeDto }) {
  const setPassword = useSetPassword();
  const removePassword = useRemovePassword();
  const notify = useNotify();
  const [mode, setMode] = useState<'idle' | 'set' | 'remove'>('idle');
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const currentId = useId();
  const nextId = useId();
  const confirmId = useId();
  const reset = () => {
    setMode('idle');
    setCurrent('');
    setNext('');
    setConfirm('');
    setPassword.reset();
    removePassword.reset();
  };
  const mismatch = confirm.length > 0 && confirm !== next;
  const tooShort = next.length > 0 && next.length < PASSWORD_MIN;
  const error = setPassword.error ?? removePassword.error;
  const busy = setPassword.isPending || removePassword.isPending;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (mode === 'set') {
      if (tooShort || mismatch || !next) return;
      setPassword.mutate(
        { current: me.hasPassword ? current : undefined, password: next },
        {
          onSuccess: () => {
            notify(me.hasPassword ? 'Password changed.' : 'Password set. Signing in now asks for it after the email code.', 'success');
            reset();
          },
        },
      );
    } else if (mode === 'remove' && current) {
      removePassword.mutate(current, {
        onSuccess: () => {
          notify('Password removed. Signing in takes just the email code again.', 'success');
          reset();
        },
      });
    }
  };
  return (
    <div className="field password">
      <span className="field__label">Password</span>
      {mode === 'idle' ? (
        <>
          <p className="field__hint">
            {me.hasPassword
              ? 'On. Signing in takes your email code (or link) plus your password.'
              : 'Optional. Add one and signing in takes your email code plus the password, so your email alone isn’t enough.'}
          </p>
          <div className="teamphoto__actions">
            <button type="button" className="btn" onClick={() => setMode('set')}>
              {me.hasPassword ? 'Change password' : 'Add a password'}
            </button>
            {me.hasPassword ? (
              <button type="button" className="btn btn--quiet" onClick={() => setMode('remove')}>
                Remove
              </button>
            ) : null}
          </div>
        </>
      ) : (
        <form className="password__form" onSubmit={submit}>
          {me.hasPassword ? (
            <>
              <label className="field__label" htmlFor={currentId}>
                Current password
              </label>
              <input
                id={currentId}
                className="input"
                type="password"
                autoComplete="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
              />
            </>
          ) : null}
          {mode === 'set' ? (
            <>
              <label className="field__label" htmlFor={nextId}>
                New password
              </label>
              <input
                id={nextId}
                className={`input${tooShort ? ' is-invalid' : ''}`}
                type="password"
                autoComplete="new-password"
                value={next}
                onChange={(e) => setNext(e.target.value)}
              />
              <label className="field__label" htmlFor={confirmId}>
                Type it again
              </label>
              <input
                id={confirmId}
                className={`input${mismatch ? ' is-invalid' : ''}`}
                type="password"
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
              <p className="field__hint">
                {tooShort ? `Use at least ${PASSWORD_MIN} characters.` : mismatch ? 'Those don’t match.' : `At least ${PASSWORD_MIN} characters.`}
              </p>
            </>
          ) : null}
          {error ? (
            <p className="notice notice--error" role="alert">
              {errorMessage(error)}
            </p>
          ) : null}
          <div className="teamphoto__actions">
            <button
              type="submit"
              className={`btn ${mode === 'remove' ? 'btn--danger' : 'btn--primary'}`}
              disabled={busy || (mode === 'set' ? !next || tooShort || mismatch || (me.hasPassword && !current) : !current)}
            >
              {busy ? 'Saving…' : mode === 'remove' ? 'Remove password' : 'Save password'}
            </button>
            <button type="button" className="btn btn--quiet" onClick={reset}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

/** Settings → Team photo: replaces the initials badge everywhere your team appears. */
function TeamPhoto({ me }: { me: MeDto }) {
  const setAvatar = useSetAvatar();
  const clearAvatar = useClearAvatar();
  const notify = useNotify();
  const inputId = useId();
  // The chosen file goes through the crop step before it's uploaded.
  const [cropping, setCropping] = useState<File | null>(null);
  const busy = setAvatar.isPending || clearAvatar.isPending;
  const choose = (file: File | undefined) => {
    if (file) setCropping(file);
  };
  return (
    <div className="field teamphoto">
      <span className="field__label">Team photo</span>
      <div className="teamphoto__row">
        <TeamBadge name={me.displayName} size={64} />
        <div className="teamphoto__actions">
          <label htmlFor={inputId} className={`btn${busy ? ' is-disabled' : ''}`} aria-disabled={busy}>
            {setAvatar.isPending ? 'Saving…' : me.avatar ? 'Change photo' : 'Choose photo'}
          </label>
          <input
            id={inputId}
            type="file"
            accept="image/*"
            className="sr-only"
            disabled={busy}
            onChange={(e) => {
              choose(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          {me.avatar ? (
            <button type="button" className="btn btn--quiet" disabled={busy} onClick={() => clearAvatar.mutate()}>
              Remove
            </button>
          ) : null}
        </div>
      </div>
      <p className="field__hint">Shows in your team badge on the scoreboard and series, with your initials over it. You can crop it after choosing.</p>
      <PhotoCropSheet
        file={cropping}
        onCancel={() => setCropping(null)}
        onDone={(image) => {
          setCropping(null);
          setAvatar.mutate(image, { onError: (error) => notify(errorMessage(error), 'error') });
        }}
      />
    </div>
  );
}

/** Settings → App version: look for a new version now (it also checks on the first open each day). */
function AppUpdateCheck() {
  const notify = useNotify();
  const waiting = useUpdateAvailable();
  const [checking, setChecking] = useState(false);
  const check = async () => {
    setChecking(true);
    const outcome = await checkForUpdate();
    setChecking(false);
    if (outcome === 'current') notify('You’re on the latest version.', 'success');
    else if (outcome === 'unsupported') notify('Updates aren’t checked in this browser.', 'error');
  };
  return (
    <div className="field">
      <span className="field__label">App version</span>
      <p className="appversion">
        {versionLabel(APP_VERSION)} · <Link to="/team/settings/changes">What’s changed</Link>
      </p>
      {waiting ? (
        <button type="button" className="btn btn--primary" onClick={waiting}>
          Reload to update
        </button>
      ) : (
        <button type="button" className="btn btn--quiet" onClick={() => void check()} disabled={checking}>
          {checking ? 'Checking…' : 'Check for updates'}
        </button>
      )}
      <p className="field__hint">The app also checks the first time you open it each day.</p>
    </div>
  );
}

function DeleteAccountSheet({
  open,
  email,
  onClose,
  onDeleted,
}: {
  open: boolean;
  email: string;
  onClose: () => void;
  onDeleted: () => Promise<void>;
}) {
  const api = useApi();
  const notify = useNotify();
  const [typed, setTyped] = useState('');
  const confirmId = useId();
  const matches = typed.trim().toLowerCase() === email;
  const remove = useMutation({
    mutationFn: () => api.call('deleteMe', { body: { confirmEmail: typed.trim() } }),
    onSuccess: async () => {
      await onDeleted();
      notify('Your account and all its data were deleted.', 'success');
    },
  });
  const close = () => {
    if (remove.isPending) return;
    setTyped('');
    remove.reset();
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={close}
      kicker="Settings"
      title="Delete your account?"
      footer={
        <div className="actions">
          <button type="button" className="btn btn--quiet" onClick={close} disabled={remove.isPending}>
            Keep my account
          </button>
          <button
            type="button"
            className="btn btn--danger"
            onClick={() => remove.mutate()}
            disabled={!matches || remove.isPending}
          >
            {remove.isPending ? 'Deleting…' : 'Delete forever'}
          </button>
        </div>
      }
    >
      <p>
        This permanently deletes every season, series and game, your tasks and {vocab.flavor.rotation.toLowerCase()}, and your {vocab.terms.comebackTokens} and
        Rainouts. It signs you out on every device. <strong>It can’t be undone.</strong>
      </p>
      <p className="fine">You can sign up again later with the same email, but you’ll start from scratch.</p>
      <form
        className="field"
        onSubmit={(e) => {
          e.preventDefault();
          if (matches && !remove.isPending) remove.mutate();
        }}
      >
        <label className="field__label" htmlFor={confirmId}>
          Type <span className="deleteacct__email">{email}</span> to confirm
        </label>
        <input
          id={confirmId}
          className="input"
          type="email"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
        />
      </form>
      {remove.isError ? <p className="notice notice--error">{errorMessage(remove.error)}</p> : null}
    </Sheet>
  );
}
