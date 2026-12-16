import type { GameDto, GameSummaryDto, SeriesDto, TodayDto } from '@7gs/contracts';
import { addDays, diffDays, startOfWeek, weekday, type CalendarPosition, type GameEvaluation, type LocalDate } from '@7gs/rules';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useApi } from '../app/context';
import { useTasksModal } from '../app/tasksModal';
import { isLeaving } from '../lib/tasks';
import { deviceTimeZone, onceKey, useNow } from '../app/hooks';
import {
  useCurrentSeasonQuery,
  useEntryAction,
  useLockGame,
  useMeQuery,
  useStartHeadStart,
  useStartNextSeason,
  usePatchLineup,
  useRallyQuoteQuery,
  useSuspensionQuoteQuery,
  useTasksQuery,
  useTodayQuery,
} from '../app/queries';
import { Bench, SubsLog } from '../components/Bench';
import { Chyron } from '../components/Chyron';
import { IconCap, IconChevronRight, IconTrophy, IconEdit, IconLock, IconPause, IconPlus, IconRain, IconStar } from '../components/icons';
import { Jumbotron } from '../components/Jumbotron';
import { Lineup } from '../components/Lineup';
import { LineupEditor, type EditorState } from '../components/LineupEditor';
import { HelpButton } from '../components/Help';
import { PinchHitSheet } from '../components/PinchHitSheet';
import { RainoutSheet } from '../components/RainoutSheet';
import { RallySheet } from '../components/RallySheet';
import { Scoreboard, type BoardStatus } from '../components/Scoreboard';
import { Sheet } from '../components/Sheet';
import { SuspendSheet } from '../components/SuspendSheet';
import { FitLine } from '../components/FitLine';
import { EmptyState, ErrorPanel, Loading } from '../components/States';
import { Tile } from '../components/Tile';
import { formatDateLong, formatDeadline, formatTime, formatTimeOfDay, gameScore, weekdayLong, weekdayShort } from '../lib/format';
import {
  evaluate,
  gamesOn,
  isLocked,
  isNoDecision,
  isOffDay,
  lineScore,
  pinchHitRaise,
  projectionText,
  situationKeys,
  statusOfSeries,
} from '../lib/game';
import { buzz } from '../lib/motion';
import { isPostseason, isUndecided, seedsLine, weekName } from '../lib/playoffs';
import { vocab } from '../vocab';
import { IlHolds } from '../components/IlHolds';

export function TodayScreen() {
  const today = useTodayQuery();
  const me = useMeQuery();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (today.isPending) return <Loading label="Loading today’s game" />;
  if (today.isError) return <ErrorPanel error={today.error} onRetry={() => void today.refetch()} />;

  const data = today.data;
  const timeZone = me.data?.timezone ?? deviceTimeZone();
  const teamName = me.data?.displayName ?? vocab.terms.you;

  if (data.position.phase === 'preseason') return <SpringTraining position={data.position} />;
  if (data.position.phase === 'offseason') return <ReviewWeek position={data.position} today={data.date} />;

  const games = data.games;
  const game = games.find((g) => g.id === selectedId) ?? games[0];
  const off = games.length === 1 && game !== undefined && isOffDay(game) ? game : null;

  // The banner, headline and last night sit with the scoreboard: above the lineup on a
  // phone, beside it on a wide screen.
  const top = (
    <>
      <TodayChyron data={data} />
      <PostseasonLine series={data.series} />
      <LastNight series={data.series} date={data.date} timeZone={timeZone} />
      {games.length > 1 ? (
        <div className="dh-tabs" role="tablist" aria-label={vocab.term.doubleheader}>
          {games.map((g, i) => {
            const line = lineScore(g);
            const selected = g.id === game?.id;
            return (
              <button
                key={g.id}
                type="button"
                role="tab"
                id={`tab-${g.id}`}
                aria-selected={selected}
                aria-controls={`panel-${g.id}`}
                className={`dh-tab${selected ? ' is-selected' : ''}`}
                onClick={() => setSelectedId(g.id)}
              >
                <span className="dh-tab__kicker">
                  {vocab.term.game} {i + 1}
                  {g.postponed ? ` · ${vocab.terms.makeup}` : g.suspended ? ` · ${vocab.terms.suspended}` : ''}
                </span>
                <span className="dh-tab__name">{g.starterName}</span>
                <span className="dh-tab__score">{gameScore(g.status === 'final' ? g : { id: g.id, runs: line.runs, threshold: g.threshold, result: null, entries: g.entries })}</span>
              </button>
            );
          })}
        </div>
      ) : null}
    </>
  );

  return (
    <div className={`screen screen--today${game && !off ? ' screen--wide' : ''}`}>
      <h1 className="sr-only">{vocab.tabs.today}</h1>
      {off ? (
        <>
          {top}
          <OffDayCard game={off} series={data.series} today={data.date} />
        </>
      ) : game ? (
        <GameCard
          key={game.id}
          game={game}
          series={data.series}
          teamName={teamName}
          timeZone={timeZone}
          doubleheader={games.length > 1}
          top={top}
        />
      ) : (
        <>
          {top}
          <EmptyState title={vocab.emptyStates.noGamesToday} />
        </>
      )}
    </div>
  );
}

function TodayChyron({ data }: { data: TodayDto }) {
  if (!data.series) return null;
  const status = statusOfSeries(data.series);
  const first = data.games[0];
  const tail =
    first && isOffDay(first)
      ? vocab.terms.offDay
      : data.games.length > 1
      ? vocab.chyron.doubleheaderToday
      : first
        ? vocab.chyron.tonight(first.gameNumber)
        : vocab.chyron.everyGameCounts;
  return (
    <Chyron
      tags={situationKeys(status)}
      headline={`${vocab.seriesLabel(status)} · ${tail}`}
      live={data.games.some((g) => g.status === 'live')}
    />
  );
}

/** Weeks 10–12 of a 2.0 season: the round and seeds, opening the bracket. */
function PostseasonLine({ series }: { series: SeriesDto | null }) {
  if (!series || !isPostseason(series)) return null;
  // Until last week's result is in for good (noon at the latest), the round isn't known either.
  const undecided = isUndecided(series);
  const detail = undecided ? 'To Be Determined' : seedsLine(series);
  return (
    <Link to="/team/playoffs" className={`postline postline--${series.kind}`}>
      <IconTrophy aria-hidden="true" />
      <span className="postline__title">{undecided ? 'Next opponent' : weekName(series)}</span>
      {detail ? <span className="postline__seeds">{detail}</span> : null}
      <span className="postline__go">
        Bracket <IconChevronRight width={16} height={16} aria-hidden="true" />
      </span>
    </Link>
  );
}

/** Today is the week's off day: no lineup, so just what's next. */
function OffDayCard({ game, series, today }: { game: GameDto; series: SeriesDto | null; today: LocalDate }) {
  const [adding, setAdding] = useState(false);
  const next = series?.games
    .filter((g) => g.playedDate > today && !isOffDay(g))
    .sort((a, b) => (a.playedDate === b.playedDate ? a.slot - b.slot : a.playedDate < b.playedDate ? -1 : 1))[0];
  const when = next ? (next.playedDate === addDays(today, 1) ? 'Tomorrow' : weekdayLong(next.playedDate)) : null;
  return (
    <section className="offday" aria-labelledby="offday-title">
      <p className="offday__kicker">
        {vocab.gameLabel(game.gameNumber)} · {formatDateLong(game.playedDate)}
      </p>
      <h2 id="offday-title" className="offday__title">
        {vocab.terms.offDay}
      </h2>
      <p className="offday__line">{vocab.rest.todayLine}</p>
      <p className="offday__next">
        {next && when ? (
          <>
            <span className="offday__nextlabel">{when}</span> {vocab.gameLabel(next.gameNumber)} · {next.starterName}
          </>
        ) : (
          vocab.chyron.seriesStarts
        )}
      </p>
      <p className="fine">{vocab.rest.blurb}</p>
      <button type="button" className="btn btn--small offday__play" onClick={() => setAdding(true)}>
        <IconPlus width={16} height={16} /> {vocab.rest.playAction}
      </button>
      <PinchHitSheet game={game} open={adding} onClose={() => setAdding(false)} />
    </section>
  );
}

// ── Last night ───────────────────────────────────────────────────────────────

function LastNight({ series, date, timeZone }: { series: SeriesDto | null; date: string; timeZone: string }) {
  const finals = gamesOn(series, addDays(date, -1)).filter((g) => g.status === 'final' && !isOffDay(g));
  if (finals.length === 0) return null;
  return (
    <section className="lastnight" aria-label="Last night">
      {finals.map((g) => (
        <LastNightGame
          key={g.id}
          game={g}
          named={finals.length > 1}
          opponent={series?.opponent.name ?? vocab.term.opponent}
          timeZone={timeZone}
        />
      ))}
    </section>
  );
}

function LastNightGame({
  game,
  named,
  opponent,
  timeZone,
}: {
  game: GameSummaryDto;
  /** A doubleheader: say which game. */
  named: boolean;
  opponent: string;
  timeZone: string;
}) {
  const win = game.result === 'W';
  const nd = isNoDecision(game);
  const maybeRally = game.result === 'L' && game.missedRequired <= 1;
  const quote = useRallyQuoteQuery(game.id, maybeRally);
  // An emergency the night before can still be called a Suspended game until noon.
  const suspension = useSuspensionQuoteQuery(game.id, game.result === 'L');
  const [rallyOpen, setRallyOpen] = useState(false);
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [celebrate, setCelebrate] = useState(false);

  // A W gets its jumbotron moment the first time you see it go final.
  useEffect(() => {
    if (!win) return;
    const once = onceKey(`final-w:${game.id}`);
    if (!once.seen) {
      once.mark();
      setCelebrate(true);
    }
  }, [win, game.id]);

  const rally = game.resultDetail === 'rally';
  const eligible = quote.data?.eligible === true;
  const canSuspend = suspension.data?.ok === true;
  const score = nd ? null : gameScore(game);
  // The stamp already says W or L; the kicker adds only what it can't (a Rally W, no decision).
  const detail = nd ? vocab.terms.noDecision : rally ? vocab.resultDetail.rally : null;
  const kicker = ['Last night', named ? vocab.gameLabel(game.gameNumber) : null, detail].filter((x): x is string => !!x);
  const until = (deadline: string | null | undefined) =>
    deadline ? <span className="recap__until">until {formatDeadline(deadline, timeZone)}</span> : null;
  return (
    <div className={`recap recap--${win ? 'win' : nd ? 'nd' : 'loss'}`}>
      {/* One line: result stamp, who and how, the score, Replay. */}
      <div className="recap__main">
        <div className="recap__stamp" aria-hidden="true">
          <span className="recap__result">{nd ? vocab.terms.noDecisionShort : game.result}</span>
        </div>
        <div className="recap__body">
          <p className="recap__kicker">{kicker.join(' · ')}</p>
          <p className="recap__line">
            <span className="sr-only">
              {vocab.term.final}: {win ? 'Win' : nd ? vocab.terms.noDecision : 'Loss'}, {score ?? ''} against{' '}
            </span>
            <FitLine max={17} min={13}>
              {opponent}
            </FitLine>
          </p>
        </div>
        {score ? (
          <p className="recap__score" aria-hidden="true">
            {score}
          </p>
        ) : null}
        {win ? (
          <button type="button" className="btn btn--quiet btn--small recap__replay" onClick={() => setCelebrate(true)}>
            Replay
          </button>
        ) : null}
      </div>
      {eligible || canSuspend ? (
        <div className="recap__actions">
          {eligible ? (
            <button type="button" className="btn btn--gold recap__cta" onClick={() => setRallyOpen(true)}>
              <span className="recap__label">
                <IconCap /> {vocab.term.comebackToken}
              </span>
              {until(quote.data?.deadline)}
            </button>
          ) : null}
          {canSuspend ? (
            <button type="button" className="btn recap__cta" onClick={() => setSuspendOpen(true)}>
              <span className="recap__label">
                <IconPause width={16} height={16} /> {vocab.suspension.action}
              </span>
              {until(suspension.data?.deadline)}
            </button>
          ) : null}
        </div>
      ) : null}
      <RallySheet game={game} open={rallyOpen} onClose={() => setRallyOpen(false)} timeZone={timeZone} />
      {canSuspend ? <SuspendSheet game={game} open={suspendOpen} onClose={() => setSuspendOpen(false)} timeZone={timeZone} /> : null}
      <Jumbotron
        open={celebrate}
        headline={rally ? vocab.jumbotron.walkOff : vocab.jumbotron.win}
        detail={`${vocab.term.final} · ${vocab.gameLabel(game.gameNumber)} · ${gameScore(game)}${rally ? ` · ${vocab.resultDetail.rally}` : ''}`}
        onClose={() => setCelebrate(false)}
      />
    </div>
  );
}

// ── One game ─────────────────────────────────────────────────────────────────

interface GameCardProps {
  game: GameDto;
  series: SeriesDto | null;
  teamName: string;
  timeZone: string;
  doubleheader: boolean;
  /** What sits above the scoreboard: the banner, headline, last night and doubleheader tabs. */
  top: ReactNode;
}

/**
 * Today's game. On a phone it's one column: the scoreboard, then the lineup. On a wide
 * screen (iPad landscape, a computer) the lineup takes the left column, in the middle of
 * the screen and in easy reach however the iPad is held, with the scoreboard beside it.
 */
function GameCard({ game, series, teamName, timeZone, doubleheader, top }: GameCardProps) {
  const api = useApi();
  const now = useNow();
  const final = game.status === 'final';
  const locked = isLocked(game, now, timeZone);
  const ev = evaluate(game);
  const entryAction = useEntryAction();
  const lockGame = useLockGame();
  const patchLineup = usePatchLineup();
  const [editing, setEditing] = useState(false);
  const tasks = useTasksQuery();
  const [rainoutOpen, setRainoutOpen] = useState(false);
  const [pinchOpen, setPinchOpen] = useState(false);
  const [suspendOpen, setSuspendOpen] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const raise = pinchHitRaise(game);
  const oneOffIds = new Set((tasks.data ?? []).filter((t) => t.kind === 'one_off').map((t) => t.id));
  const leavingIds = new Set((tasks.data ?? []).filter(isLeaving).map((t) => t.id));
  const tasksModal = useTasksModal();
  const additionsOnly = game.editPolicy === 'additions_only';

  // Celebrate the moment the projection flips to W from your own check-off.
  const previous = useRef(ev.result);
  useEffect(() => {
    if (previous.current === 'L' && ev.result === 'W' && !final) setCelebrate(true);
    previous.current = ev.result;
  }, [ev.result, final]);

  useEffect(() => {
    if (locked) setEditing(false);
  }, [locked]);

  const status: BoardStatus = final ? 'final' : locked ? 'live' : 'pregame';
  const note = game.postponed
    ? `${vocab.term.doubleheader} · ${vocab.terms.makeup} of ${weekdayLong(game.scheduledDate)}`
    : game.suspended
      ? `${vocab.term.doubleheader} · ${vocab.suspension.resumedFrom(weekdayShort(game.scheduledDate))}`
      : doubleheader
      ? `${vocab.term.doubleheader} · ${vocab.term.game} 1`
      : undefined;

  const save = (state: EditorState) => {
    patchLineup.mutate(
      {
        gameId: game.id,
        patch: {
          entries: [
            ...state.lineup.map((s, i) => ({ taskId: s.taskId, position: i + 1, required: s.required, role: 'lineup' as const })),
            ...state.bench.map((s, i) => ({ taskId: s.taskId, position: i + 1, required: false, role: 'bench' as const })),
          ],
        },
      },
      { onSuccess: () => setEditing(false) },
    );
  };

  return (
    <div className="split split--today">
      <div className="split__b">
        {top}
        <Scoreboard
          game={game}
          opponent={series?.opponent ?? null}
          teamName={teamName}
          status={status}
          ev={ev}
          note={note}
          seeds={series?.kind === 'playoff' && series.yourSeed !== null && series.opponentSeed !== null ? { you: series.yourSeed, opponent: series.opponentSeed } : null}
          projection={<ProjectionLine ev={ev} game={game} />}
        />
        {isNoDecision(game) ? <p className="projection projection--nd">{vocab.suspension.noDecisionBlurb}</p> : null}
      </div>
      <article
        className="game split__a"
        aria-label={`${vocab.gameLabel(game.gameNumber)}: ${game.starterName}`}
        {...(doubleheader ? { role: 'tabpanel', id: `panel-${game.id}`, 'aria-labelledby': `tab-${game.id}` } : {})}
      >

        {!final && !locked && !editing ? (
          <section className="callout callout--pregame" aria-label={vocab.lock.pregame}>
            <p className="callout__title">
              <span className="tag tag--pregame">{vocab.lock.pregame}</span>
              <span className="callout__text">
                {(game.lockTime ? vocab.lock.firstPitchAt(formatTimeOfDay(game.lockTime)) : vocab.lock.firstPitchOnCheckoff).replace(/-/g, '\u2011')}
              </span>
              <HelpButton title={vocab.lock.pregame}>
                <p>{vocab.lock.firstCheckoffLocks}</p>
                {game.lockTime ? <p>It also locks by itself at {formatTimeOfDay(game.lockTime)}.</p> : null}
                <p>
                  Until then, today’s lineup is still yours to change
                  {additionsOnly ? ', within the week’s rule: the week has started, so you can add tasks, not remove them.' : '.'}
                </p>
                <p>
                  <strong>{vocab.lock.lockNow}</strong> locks it now. Once it’s locked, {vocab.term.bench.toLowerCase()} tasks can sub in.
                </p>
              </HelpButton>
            </p>
            <div className="callout__actions">
              {game.editPolicy === 'free' ? (
                <button type="button" className="btn" onClick={() => setEditing(true)}>
                  <IconEdit /> Edit lineup
                </button>
              ) : null}
              {!game.postponed && !game.suspended ? (
                <button type="button" className="btn" onClick={() => setRainoutOpen(true)}>
                  <IconRain /> {vocab.term.postponed}
                </button>
              ) : null}
              <button type="button" className="btn btn--primary" onClick={() => lockGame.mutate(game.id)} disabled={lockGame.isPending}>
                {vocab.lock.lockNow}
              </button>
            </div>
          </section>
        ) : null}

        {/* The lock line and the day's actions share one row, to keep the lineup in view. */}
        {!final && (locked || !editing) ? (
          <div className="gamebar">
            {locked ? (
              <p className="lockbar">
                <IconLock width={16} height={16} aria-hidden="true" />
                <span className="lockbar__text">
                  <span className="sr-only">{vocab.lock.locked} · </span>
                  {vocab.term.lockedAt}{' '}
                  {game.lockedAt ? formatTime(game.lockedAt, timeZone) : game.lockTime ? formatTimeOfDay(game.lockTime) : ''}
                </span>
              </p>
            ) : null}
            {!editing ? (
              <>
                {additionsOnly ? (
                  <button type="button" className="btn btn--small" onClick={() => setPinchOpen(true)} aria-label={vocab.pinchHit.action}>
                    <IconPlus width={16} height={16} aria-hidden="true" /> Add
                  </button>
                ) : null}
                <button type="button" className="btn btn--quiet btn--small" onClick={() => setSuspendOpen(true)} aria-label={vocab.suspension.action}>
                  <IconPause width={16} height={16} aria-hidden="true" /> Suspend
                </button>
              </>
            ) : null}
          </div>
        ) : null}

        {editing ? (
          <LineupEditor
            game={game}
            tasks={tasks.data ?? []}
            saving={patchLineup.isPending}
            onSave={save}
            onCancel={() => setEditing(false)}
          />
        ) : (
          <section className="card" aria-labelledby={`lineup-${game.id}`}>
            <header className="card__head">
              <h2 id={`lineup-${game.id}`} className="card__title">
                {vocab.terms.lineup}
                <HelpButton title={`The ${vocab.terms.lineup.toLowerCase()}`}>
                  <p>
                    Today’s tasks. Check one off to score its {vocab.term.points.toLowerCase()}. You win the day when you reach{' '}
                    <strong>{vocab.terms.threshold.toLowerCase()}</strong> and finish every{' '}
                    <strong>{vocab.term.required.toLowerCase()}</strong>. The day ends at midnight.
                  </p>
                  <p>
                    {vocab.terms.threshold} is every {vocab.term.required.toLowerCase()}’s {vocab.term.points.toLowerCase()} plus half of
                    everything else, rounded up. You never have to do it all.
                  </p>
                </HelpButton>
              </h2>
              {final ? <p className="card__sub">{vocab.term.final}</p> : null}
              {raise > 0 ? (
                <p className="raiseline">
                  <IconStar width={14} height={14} />
                  {vocab.pinchHit.thresholdLine(game.threshold, raise)}
                </p>
              ) : null}
            </header>
            <Lineup
              game={game}
              final={final}
              oneOffIds={oneOffIds}
              leavingIds={leavingIds}
              onEditTask={tasksModal.edit}
              onToggle={(entry, done) => {
                buzz();
                entryAction.mutate({
                  kind: done ? 'complete' : 'uncomplete',
                  gameId: game.id,
                  entryId: entry.id,
                  clientAt: api.now().toISOString(),
                });
              }}
              onPartial={(entry, partial) =>
                entryAction.mutate({ kind: 'partial', gameId: game.id, entryId: entry.id, clientAt: api.now().toISOString(), partial })
              }
            />
            <IlHolds holds={game.ilHolds} />
          </section>
        )}

        {!editing ? <Bench game={game} locked={locked} final={final} /> : null}
        <SubsLog game={game} timeZone={timeZone} />

        <RainoutSheet game={game} open={rainoutOpen} onClose={() => setRainoutOpen(false)} />
        {additionsOnly ? <PinchHitSheet game={game} open={pinchOpen} onClose={() => setPinchOpen(false)} /> : null}
        {!final ? <SuspendSheet game={game} open={suspendOpen} onClose={() => setSuspendOpen(false)} timeZone={timeZone} /> : null}
        <Jumbotron
          open={celebrate}
          headline={vocab.jumbotron.inHand}
          detail={`${gameScore({ id: game.id, runs: ev.runs, threshold: game.threshold, result: null, entries: game.entries })} · ${vocab.jumbotron.finalAtMidnight}`}
          onClose={() => setCelebrate(false)}
        />
      </article>
    </div>
  );
}

/** The scoreboard's bottom row: what it takes to win, or how it was won. */
function ProjectionLine({ ev, game }: { ev: GameEvaluation; game: GameDto }) {
  if (isNoDecision(game)) return null;
  if (game.status === 'final') {
    return game.resultDetail ? <p className="board__proj">{vocab.resultDetail[game.resultDetail]}</p> : null;
  }
  return (
    <p className={`board__proj board__proj--${ev.result === 'W' ? 'win' : 'need'}`} aria-live="polite">
      <span className="sr-only">Projected: </span>
      {/* A non-breaking hyphen: "must-hits" never splits across the two lines. */}
      {(ev.result === 'W' ? `${vocab.jumbotron.inHand} · ${vocab.jumbotron.finalAtMidnight}` : projectionText(ev, vocab)).replace(/-/g, '\u2011')}
    </p>
  );
}

// ── Off days ─────────────────────────────────────────────────────────────────

/** Spring Training's choice: play from today, or wait for Opening Day (the default). */
function StartChoice({ position }: { position: Extract<CalendarPosition, { phase: 'preseason' }> }) {
  const start = useStartHeadStart();
  const [confirming, setConfirming] = useState(false);
  const days = position.daysUntilOpeningDay;
  const openingDay = formatDateLong(position.openingDay);
  return (
    <section className="card startchoice" aria-labelledby="startchoice-title">
      <h2 id="startchoice-title" className="card__title">
        {vocab.headStart.offerTitle}
      </h2>
      <p>{vocab.headStart.offerBody(days, openingDay)}</p>
      <div className="startchoice__actions">
        <button type="button" className="btn btn--primary" onClick={() => setConfirming(true)}>
          {vocab.headStart.action}
        </button>
      </div>
      <p className="fine">{vocab.headStart.waitNote(openingDay)}</p>
      <Sheet
        open={confirming}
        onClose={() => setConfirming(false)}
        kicker={vocab.headStart.name}
        title={vocab.headStart.confirmTitle}
        footer={
          <div className="actions">
            <button type="button" className="btn btn--quiet" onClick={() => setConfirming(false)}>
              Wait for Opening Day
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={start.isPending}
              onClick={() => start.mutate(undefined, { onSuccess: () => setConfirming(false) })}
            >
              {start.isPending ? 'Starting…' : vocab.headStart.action}
            </button>
          </div>
        }
      >
        <p className="lede">{vocab.headStart.confirmBody(days, openingDay)}</p>
        <p>
          Today’s game uses today’s {vocab.term.dayTemplate.toLowerCase()} from your Default Lineups. If it’s empty, add tasks to today from
          This Week once you’ve started.
        </p>
      </Sheet>
    </section>
  );
}

function SpringTraining({ position }: { position: Extract<CalendarPosition, { phase: 'preseason' }> }) {
  const tasksModal = useTasksModal();
  return (
    <div className="screen screen--offday">
      <h1 className="sr-only">{vocab.tabs.today}</h1>
      <section className="board board--offday" aria-label={vocab.emptyStates.preseasonTitle}>
        <p className="board__eyebrow">{vocab.emptyStates.preseasonTitle}</p>
        <p className="board__big">Opening Day</p>
        <p className="board__date">{formatDateLong(position.openingDay)}</p>
        <div className="countdown">
          <Tile value={position.daysUntilOpeningDay} size="l" />
          <span className="countdown__label">{position.daysUntilOpeningDay === 1 ? 'day to go' : 'days to go'}</span>
        </div>
      </section>
      <p className="lede">{vocab.emptyStates.preseasonBody(formatDateLong(position.openingDay), position.daysUntilOpeningDay)}</p>
      <StartChoice position={position} />
      <nav className="todo" aria-label="Get ready">
        <button type="button" className="todo__item" onClick={tasksModal.open}>
          <span>
            <strong>Add your {vocab.terms.roster.toLowerCase()}</strong>
            <small>The habits and to-dos you want to get done. Tap + Add task any time.</small>
          </span>
          <IconChevronRight />
        </button>
        <Link to="/team/rotation" className="todo__item">
          <span>
            <strong>Build the {vocab.flavor.rotation.toLowerCase()}</strong>
            <small>One {vocab.term.dayTemplate.toLowerCase()} per weekday: lineup, {vocab.term.required.toLowerCase()}s, {vocab.terms.threshold.toLowerCase()}.</small>
          </span>
          <IconChevronRight />
        </Link>
        <Link to="/team" className="todo__item">
          <span>
            <strong>Set a {vocab.terms.winGoal.toLowerCase()}</strong>
            <small>How many of the season’s games you aim to win. Set it before Series 1 starts.</small>
          </span>
          <IconChevronRight />
        </Link>
      </nav>
    </div>
  );
}

type Offseason = Extract<CalendarPosition, { phase: 'offseason' }>;

/**
 * Starting the next season (GAME_DESIGN §5): it never starts on its own. In Review Week,
 * one tap sets Opening Day for the Monday after it. Once Review Week is over: start today
 * (a Head Start, or the season itself on a Monday) or the coming Monday. A season set for
 * Monday can still take a Head Start before then.
 */
function NextSeason({ position, today }: { position: Offseason; today: LocalDate }) {
  const start = useStartNextSeason();
  const [confirming, setConfirming] = useState(false);
  const name = `${vocab.term.season} ${position.seasonNumber + 1}`;
  const monday = weekday(today) === 1 && !position.reviewWeek ? today : addDays(startOfWeek(today), 7);
  const openingDay = position.nextSeasonStart ?? monday;
  const days = diffDays(openingDay, today);
  const canHeadStart = !position.reviewWeek && days > 0;
  if (position.nextSeasonStart && !canHeadStart) return null;

  const headStartSheet = (
    <Sheet
      open={confirming}
      onClose={() => setConfirming(false)}
      kicker={vocab.headStart.name}
      title={`Start ${name} today?`}
      footer={
        <div className="actions">
          <button type="button" className="btn btn--quiet" onClick={() => setConfirming(false)}>
            Not yet
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={start.isPending}
            onClick={() => start.mutate(true, { onSuccess: () => setConfirming(false) })}
          >
            {start.isPending ? 'Starting…' : vocab.headStart.action}
          </button>
        </div>
      }
    >
      <p className="lede">{vocab.headStart.confirmBody(days, formatDateLong(openingDay))}</p>
    </Sheet>
  );

  if (position.nextSeasonStart) {
    // Set for Monday: play from today instead, if they like.
    return (
      <section className="card startchoice" aria-labelledby="nextseason-title">
        <h2 id="nextseason-title" className="card__title">
          {vocab.headStart.offerTitle}
        </h2>
        <p>{vocab.headStart.offerBody(days, formatDateLong(openingDay))}</p>
        <div className="startchoice__actions">
          <button type="button" className="btn btn--primary" onClick={() => setConfirming(true)}>
            {vocab.headStart.action}
          </button>
        </div>
        <p className="fine">Or wait: {name} starts {formatDateLong(openingDay)}. Until then, nothing counts.</p>
        {headStartSheet}
      </section>
    );
  }

  return (
    <section className="card startchoice" aria-labelledby="nextseason-title">
      <h2 id="nextseason-title" className="card__title">
        Ready for {name}?
      </h2>
      <p>
        {position.reviewWeek
          ? `It starts ${formatDateLong(openingDay)}, once you say so.`
          : days === 0
            ? 'Start today and Series 1 begins now.'
            : `Start today with a ${vocab.headStart.name}, or on ${formatDateLong(openingDay)}.`}{' '}
        Seasons don’t start on their own, so a break never costs you games.
      </p>
      <div className="startchoice__actions">
        {canHeadStart ? (
          <>
            <button type="button" className="btn btn--primary" onClick={() => setConfirming(true)}>
              {vocab.headStart.action}
            </button>
            <button type="button" className="btn btn--quiet" disabled={start.isPending} onClick={() => start.mutate(false)}>
              Start Monday
            </button>
          </>
        ) : (
          <button type="button" className="btn btn--primary" disabled={start.isPending} onClick={() => start.mutate(false)}>
            {start.isPending ? 'Starting…' : days === 0 ? `Start ${name} today` : `Start ${name}`}
          </button>
        )}
      </div>
      {canHeadStart ? headStartSheet : null}
    </section>
  );
}

function ReviewWeek({ position, today }: { position: Offseason; today: LocalDate }) {
  const season = useCurrentSeasonQuery();
  const s = season.data;
  const next = position.nextSeasonStart ? formatDateLong(position.nextSeasonStart) : null;
  return (
    <div className="screen screen--offday">
      <h1 className="sr-only">{vocab.tabs.today}</h1>
      <section className="board board--offday" aria-label={position.reviewWeek ? vocab.emptyStates.offseasonTitle : 'Offseason'}>
        <p className="board__eyebrow">{position.reviewWeek ? vocab.emptyStates.offseasonTitle : 'Offseason'}</p>
        <p className="board__big">
          {vocab.term.season} {position.seasonNumber} {vocab.term.final.toLowerCase()}
        </p>
        {s ? (
          <div className="countdown">
            <Tile value={s.wins} size="l" />
            <span className="countdown__dash">–</span>
            <Tile value={s.losses} size="l" />
          </div>
        ) : null}
        <p className="board__date">
          {next ? `${vocab.term.season} ${position.seasonNumber + 1} starts ${next}` : `${vocab.term.season} ${position.seasonNumber + 1}: when you’re ready`}
        </p>
      </section>
      <p className="lede">
        {position.reviewWeek
          ? vocab.emptyStates.offseasonBody(next)
          : next
            ? `Nothing counts until ${vocab.term.season} ${position.seasonNumber + 1} starts ${next}.`
            : 'Take as long as you need: no games, no losses, and your streaks wait for you.'}
      </p>
      <NextSeason position={position} today={today} />
      <nav className="todo" aria-label="Review Week">
        <Link to="/team" className="todo__item">
          <span>
            <strong>Season review</strong>
            <small>Final record, streaks and pace against your goal.</small>
          </span>
          <IconChevronRight />
        </Link>
        <Link to="/team/rotation" className="todo__item">
          <span>
            <strong>Reset the {vocab.flavor.rotation.toLowerCase()}</strong>
            <small>Rebuild your weekday {vocab.terms.starters.toLowerCase()} for next season.</small>
          </span>
          <IconChevronRight />
        </Link>
      </nav>
    </div>
  );
}
