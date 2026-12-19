// The weekly lineup card (GAME_DESIGN §4a): all seven days of a series. Free planning
// until the week's first pitch; after it, lineups only grow (pinch hitters, bench adds).
//
// Layout: a day picker and the picked day's lineup. On wider screens the days are a list
// down the left with the day beside it; on phones they're a strip across the top. While
// the week is being planned the picked day is edited in place, one change at a time.

import type {
  GameDto,
  GameSummaryDto,
  LineupEntryDto,
  LineupPatchDto,
  TaskDto,
  WeekDto,
  WeekSummaryDto,
} from "@7gs/contracts";
import {
  localDateOf,
  starterWarnings,
  weekday,
  weekDates,
  type LocalDate,
} from "@7gs/rules";
import { useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useNow, useTimeZone } from "../app/hooks";
import {
  usePatchLineup,
  useTasksQuery,
  useWeekQuery,
  useWeeksQuery,
} from "../app/queries";
import { EntryPills } from "../components/EntryPills";
import { HelpButton } from "../components/Help";
import {
  IconCheck,
  IconDown,
  IconEdit,
  IconLock,
  IconMoreHorizontal,
  IconPlus,
  IconStar,
  IconUp,
  IconX,
} from "../components/icons";
import { AddFromRoster, Warnings } from "../components/LineupEditor";
import { PinchHitSheet } from "../components/PinchHitSheet";
import { Sheet } from "../components/Sheet";
import { EmptyState, ErrorPanel, Loading } from "../components/States";
import {
  formatDayTime,
  formatMonthDay,
  formatRange,
  formatTimeOfDay,
  gameScore,
  weekdayShort,
} from "../lib/format";
import {
  benchOf,
  isNoDecision,
  isOffDay,
  lineupOf,
  lineupRunsOf,
  pinchHitRaise,
} from "../lib/game";
import { isPostseason, weekName } from "../lib/playoffs";
import { vocab } from "../vocab";
import { useTasksModal } from "../app/tasksModal";
import { isLeaving } from "../lib/tasks";
import { IlHolds } from "../components/IlHolds";

export function WeekCardView() {
  const weeks = useWeeksQuery();
  const [params, setParams] = useSearchParams();
  const now = useNow();
  const timeZone = useTimeZone();
  if (weeks.isPending) return <Loading label="Loading the lineup card" />;
  if (weeks.isError)
    return (
      <ErrorPanel error={weeks.error} onRetry={() => void weeks.refetch()} />
    );
  const list = weeks.data;
  if (list.length === 0) {
    return (
      <EmptyState title={vocab.term.offseason}>
        <p>No series to plan this week. {vocab.week.nextOpensFriday}</p>
      </EmptyState>
    );
  }
  const requested = params.get("week");
  const selected =
    list.find((w) => w.startDate === requested) ??
    list.find((w) => w.label === "current") ??
    list[0]!;
  const today = localDateOf(now, timeZone);

  const switcher =
    list.length > 1 ? (
      <div
        className="segmented segmented--small"
        role="tablist"
        aria-label="Week"
      >
        {list.map((w) => (
          <WeekTab
            key={w.startDate}
            week={w}
            selected={w.startDate === selected.startDate}
            onSelect={() =>
              setParams({ tab: "week", week: w.startDate }, { replace: true })
            }
          />
        ))}
      </div>
    ) : selected.label === "opening" ? (
      <p className="fine weekcard__opens">{vocab.week.openingBlurb}</p>
    ) : weekday(today) < 5 && selected.label === "current" ? (
      <p className="fine weekcard__opens">{vocab.week.nextOpensFriday}</p>
    ) : null;

  return (
    <section aria-label={vocab.week.title} className="weekcard">
      <WeekView
        key={selected.startDate}
        startDate={selected.startDate}
        today={today}
        timeZone={timeZone}
        switcher={switcher}
      />
    </section>
  );
}

function WeekTab({
  week,
  selected,
  onSelect,
}: {
  week: WeekSummaryDto;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      className="segmented__item"
      onClick={onSelect}
    >
      {week.label === "current"
        ? vocab.week.thisWeek
        : week.label === "opening"
          ? vocab.week.openingWeek
          : vocab.week.nextWeek}
      {week.locked ? (
        <IconLock width={14} height={14} title={vocab.terms.weekLocked} />
      ) : null}
    </button>
  );
}

/** "Mon 9:00 AM": the week's first scheduled first pitch, for the planning banner. */
function firstPitchLine(week: WeekDto): string | null {
  const first = [...week.games]
    .sort((a, b) =>
      a.playedDate < b.playedDate
        ? -1
        : a.playedDate > b.playedDate
          ? 1
          : a.slot - b.slot,
    )
    .find((g) => g.status !== "final");
  if (!first) return null;
  return first.lockTime
    ? `${weekdayShort(first.playedDate)} ${formatTimeOfDay(first.lockTime)}`
    : `${weekdayShort(first.playedDate)}’s first check-off`;
}

interface DayInfo {
  date: LocalDate;
  games: GameDto[];
  /** Games scheduled for this day that were moved (rained out or suspended) to another. */
  moved: GameSummaryDto[];
}

/** The day to show first: today when it's in this week, else the first day still to play. */
function initialDay(days: readonly DayInfo[], today: LocalDate): LocalDate {
  if (days.some((d) => d.date === today)) return today;
  return (
    days.find((d) => d.games.some((g) => g.status !== "final")) ?? days[0]!
  ).date;
}

function WeekView({
  startDate,
  today,
  timeZone,
  switcher,
}: {
  startDate: LocalDate;
  today: LocalDate;
  timeZone: string;
  /** This week / Next week (or a note): above the banner on phones, beside it on wider screens. */
  switcher: ReactNode;
}) {
  const week = useWeekQuery(startDate);
  const tasks = useTasksQuery();
  const [picked, setPicked] = useState<LocalDate | null>(null);
  if (week.isPending) {
    return (
      <>
        {switcher}
        <Loading label="Building the week’s lineups" />
      </>
    );
  }
  if (week.isError) {
    return (
      <>
        {switcher}
        <ErrorPanel error={week.error} onRetry={() => void week.refetch()} />
      </>
    );
  }
  const w = week.data;
  const roster = tasks.data ?? [];
  const days: DayInfo[] = weekDates(w.startDate).map((date) => ({
    date,
    games: w.games
      .filter((g) => g.playedDate === date)
      .sort((a, b) => a.slot - b.slot),
    moved: w.series.games.filter(
      (g) =>
        (g.postponed || g.suspended) &&
        g.scheduledDate === date &&
        g.playedDate !== date,
    ),
  }));
  const current =
    days.find((d) => d.date === picked) ??
    days.find((d) => d.date === initialDay(days, today))!;
  const panelId = `wkpanel-${w.startDate}`;

  return (
    <>
      <div className="weekhead">
        {switcher ? <div className="weekhead__switch">{switcher}</div> : null}
        <div
          className={`weekbanner weekbanner--${w.locked ? "locked" : "open"}`}
          role="status"
        >
          <span className="weekbanner__icon" aria-hidden="true">
            {w.locked ? <IconLock /> : <IconEdit />}
          </span>
          <div>
            <p className="weekbanner__title">
              <span>
                {w.locked ? vocab.week.lockedTitle : vocab.week.planningTitle}
                <HelpButton
                  title={
                    w.locked ? vocab.week.lockedTitle : vocab.week.planningTitle
                  }
                >
                  <p>
                    {w.locked
                      ? vocab.week.lockedBlurb
                      : vocab.week.planningBlurb(firstPitchLine(w))}
                  </p>
                  <p>
                    Changes here are for these days only and don’t repeat. Next
                    week’s days open here on Friday. For a task you want every
                    week, add it to{" "}
                    <Link to="/team/rotation">Default Lineups</Link>.
                  </p>
                </HelpButton>
              </span>
              <span className="weekbanner__range">
                {isPostseason(w.series)
                  ? weekName(w.series)
                  : vocab.seriesName(w.series.number)}
                {isPostseason(w.series)
                  ? ` · vs ${w.series.opponent.name}`
                  : ""}{" "}
                ·{" "}
                {formatRange(w.games[0]?.playedDate ?? w.startDate, w.endDate)}
              </span>
            </p>
            {w.locked && w.lockedAt ? (
              <p className="weekbanner__fine">
                {vocab.term.lockedAt} {formatDayTime(w.lockedAt, timeZone)}
              </p>
            ) : null}
          </div>
        </div>
      </div>
      <div className="wk">
        <div className="wk__days" role="tablist" aria-label="Days">
          {days.map((d) => (
            <DayTab
              key={d.date}
              day={d}
              today={today}
              selected={d.date === current.date}
              panelId={panelId}
              onSelect={() => setPicked(d.date)}
            />
          ))}
        </div>
        <div
          className="wk__panel"
          role="tabpanel"
          id={panelId}
          aria-label={`${weekdayShort(current.date)} ${formatMonthDay(current.date)}`}
        >
          <DayPanel
            key={current.date}
            day={current}
            today={today}
            roster={roster}
          />
        </div>
      </div>
    </>
  );
}

/** The badge on a day in the picker: its result once played, or what it takes to win. */
function DayBadge({ day, today }: { day: DayInfo; today: LocalDate }) {
  const { games, moved } = day;
  if (games.length === 0) {
    if (moved.length > 0)
      return (
        <span className="wkbadge wkbadge--quiet">
          {moved[0]!.postponed ? "PPD" : "Moved"}
        </span>
      );
    return <span className="wkbadge wkbadge--quiet">—</span>;
  }
  if (games.length > 1 && games.every((g) => g.status === "final")) {
    const wins = games.filter((g) => g.result === "W").length;
    return (
      <span className="wkbadge wkbadge--quiet">
        <b>
          {wins}–{games.filter((g) => g.result === "L").length}
        </b>
        <span className="wkbadge__more"> {vocab.term.doubleheader}</span>
      </span>
    );
  }
  const game =
    games.find((g) => g.status !== "final") ?? games[games.length - 1]!;
  if (isOffDay(game))
    return (
      <span className="wkbadge wkbadge--quiet">{vocab.terms.offDayShort}</span>
    );
  if (game.status === "final") {
    if (isNoDecision(game))
      return (
        <span className="wkbadge wkbadge--quiet">
          {vocab.terms.noDecisionShort}
        </span>
      );
    const win = game.result === "W";
    return (
      <span className={`wkbadge wkbadge--${win ? "win" : "loss"}`}>
        <b>{game.result}</b>
        <span className="wkbadge__more"> {gameScore(game)}</span>
      </span>
    );
  }
  if (game.status === "live" || day.date === today) {
    return (
      <span className="wkbadge wkbadge--live">
        <b>{game.status === "live" ? vocab.gameStatus.live : "Today"}</b>
      </span>
    );
  }
  return (
    <span className="wkbadge">
      <b>{game.threshold}</b>
      <span className="wkbadge__more"> to win</span>
      {games.length > 1 ? <span className="wkbadge__more"> · DH</span> : null}
    </span>
  );
}

function DayTab({
  day,
  today,
  selected,
  panelId,
  onSelect,
}: {
  day: DayInfo;
  today: LocalDate;
  selected: boolean;
  panelId: string;
  onSelect: () => void;
}) {
  const { date, games, moved } = day;
  const first = games[0];
  const title = first
    ? isOffDay(first)
      ? vocab.terms.offDay
      : first.starterName
    : moved[0]
      ? `${vocab.gameLabel(moved[0].gameNumber)} → ${weekdayShort(moved[0].playedDate)}`
      : "No game";
  let sub = "";
  if (first) {
    const lineup = games.flatMap(lineupOf);
    const must = lineup.filter((e) => e.required).length;
    sub = isOffDay(first)
      ? vocab.terms.noDecision
      : first.editPolicy === "free"
        ? `${lineup.length} ${lineup.length === 1 ? "task" : "tasks"} · ${must} ${vocab.term.required.toLowerCase()}${must === 1 ? "" : "s"}`
        : games.map((g) => vocab.gameLabel(g.gameNumber)).join(" & ");
  }
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      aria-controls={panelId}
      aria-label={`${weekdayShort(date)} ${formatMonthDay(date)}${date === today ? ", today" : ""}`}
      className={`wkday${selected ? " is-selected" : ""}${date === today ? " is-today" : ""}`}
      onClick={onSelect}
    >
      <span className="wkday__when">
        <span className="wkday__dow">{weekdayShort(date)}</span>
        <span className="wkday__num">{Number(date.slice(8))}</span>
      </span>
      <span className="wkday__what">
        <span className="wkday__title">{title}</span>
        {sub ? <span className="wkday__sub">{sub}</span> : null}
      </span>
      <DayBadge day={day} today={today} />
    </button>
  );
}

function DayPanel({
  day,
  today,
  roster,
}: {
  day: DayInfo;
  today: LocalDate;
  roster: TaskDto[];
}) {
  const { date, games, moved } = day;
  return (
    <div className="wkpanel">
      {moved.map((g) => (
        <p key={g.id} className="wkpanel__moved">
          {vocab.gameLabel(g.gameNumber)} ·{" "}
          {g.postponed
            ? `${vocab.term.postponed} → ${weekdayShort(g.playedDate)}`
            : vocab.suspension.movedTo(weekdayShort(g.playedDate))}
        </p>
      ))}
      {games.length === 0 ? (
        <div className="wkpanel__empty">
          <p className="wkpanel__kicker">
            {weekdayShort(date)} · {formatMonthDay(date)}
          </p>
          <p className="empty-line">No game.</p>
        </div>
      ) : null}
      {games.map((g) => (
        <DayGame
          key={g.id}
          game={g}
          isToday={date === today}
          canPlayOff={date >= today}
          roster={roster}
        />
      ))}
    </div>
  );
}

type Slot = { taskId: string; required: boolean };

/** The whole lineup and bench as a patch (the server replaces a day's lineup in one go). */
function patchOf(
  lineup: readonly Slot[],
  bench: readonly Slot[],
): LineupPatchDto {
  return {
    entries: [
      ...lineup.map((s, i) => ({
        taskId: s.taskId,
        position: i + 1,
        required: s.required,
        role: "lineup" as const,
      })),
      ...bench.map((s, i) => ({
        taskId: s.taskId,
        position: i + 1,
        required: false,
        role: "bench" as const,
      })),
    ],
  };
}

function swap<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (to < 0 || to >= next.length) return next;
  [next[from], next[to]] = [next[to]!, next[from]!];
  return next;
}

function DayGame({
  game,
  isToday,
  canPlayOff,
  roster,
}: {
  game: GameDto;
  isToday: boolean;
  canPlayOff: boolean;
  roster: TaskDto[];
}) {
  if (isOffDay(game))
    return <OffDayGame game={game} isToday={isToday} canPlay={canPlayOff} />;
  return <PlayedDayGame game={game} isToday={isToday} roster={roster} />;
}

/** The week's off day: nothing to plan, unless you decide to play it after all. */
function OffDayGame({
  game,
  isToday,
  canPlay,
}: {
  game: GameDto;
  isToday: boolean;
  canPlay: boolean;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <article
      className="wkg wkg--off"
      aria-label={`${vocab.gameLabel(game.gameNumber)}: ${vocab.terms.offDay}`}
    >
      <header className="wkg__head">
        <div className="wkg__who">
          <p className="wkg__kicker">
            {weekdayShort(game.playedDate)} · {formatMonthDay(game.playedDate)}{" "}
            · {vocab.gameLabel(game.gameNumber)}
            {isToday ? <span className="tag tag--today">Today</span> : null}
          </p>
          <h2 className="wkg__title">{vocab.terms.offDay}</h2>
          <GameStatusLine game={game} />
        </div>
      </header>
      <p className="fine">{vocab.rest.blurb}</p>
      {canPlay ? (
        <div className="wkg__actions">
          <button
            type="button"
            className="btn btn--small"
            onClick={() => setAdding(true)}
          >
            <IconPlus width={16} height={16} /> {vocab.rest.playAction}
          </button>
          <PinchHitSheet
            game={game}
            open={adding}
            onClose={() => setAdding(false)}
          />
        </div>
      ) : null}
    </article>
  );
}

function PlayedDayGame({
  game,
  isToday,
  roster,
}: {
  game: GameDto;
  isToday: boolean;
  roster: TaskDto[];
}) {
  const [pinch, setPinch] = useState<{ taskId: string | null } | null>(null);
  const [benchOpen, setBenchOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const [menu, setMenu] = useState<LineupEntryDto | null>(null);
  const patchLineup = usePatchLineup();
  const tasksModal = useTasksModal();
  const policy = game.editPolicy;
  const planning = policy === "free";
  const final = game.status === "final";
  const raise = pinchHitRaise(game);
  const oneOffs = new Set(
    roster.filter((t) => t.kind === "one_off").map((t) => t.id),
  );
  const leaving = new Set(roster.filter(isLeaving).map((t) => t.id));
  const lineup = lineupOf(game);
  const bench = benchOf(game);
  const total = lineupRunsOf(game);
  const dow = weekdayShort(game.playedDate);
  const busy = patchLineup.isPending;

  const slots = (list: readonly LineupEntryDto[]): Slot[] =>
    list.map((e) => ({ taskId: e.taskId, required: e.required }));
  const commit = (nextLineup: Slot[], nextBench: Slot[], after?: () => void) =>
    patchLineup.mutate(
      { gameId: game.id, patch: patchOf(nextLineup, nextBench) },
      { onSuccess: () => after?.() },
    );

  const act = {
    toggleMust: (i: number) =>
      commit(
        slots(lineup).map((s, j) =>
          j === i ? { ...s, required: !s.required } : s,
        ),
        slots(bench),
      ),
    move: (i: number, by: -1 | 1) =>
      commit(swap(slots(lineup), i, i + by), slots(bench)),
    toBench: (i: number) =>
      commit(
        slots(lineup).filter((_, j) => j !== i),
        [...slots(bench), { taskId: lineup[i]!.taskId, required: false }],
      ),
    remove: (i: number) =>
      commit(
        slots(lineup).filter((_, j) => j !== i),
        slots(bench),
      ),
    toLineup: (i: number) =>
      commit(
        [...slots(lineup), { taskId: bench[i]!.taskId, required: false }],
        slots(bench).filter((_, j) => j !== i),
      ),
    removeBench: (i: number) =>
      commit(
        slots(lineup),
        slots(bench).filter((_, j) => j !== i),
      ),
    add: (task: TaskDto, role: "lineup" | "bench") =>
      role === "lineup"
        ? commit(
            [...slots(lineup), { taskId: task.id, required: false }],
            slots(bench),
            () => setAdding(false),
          )
        : commit(
            slots(lineup),
            [...slots(bench), { taskId: task.id, required: false }],
            () => setAdding(false),
          ),
  };

  const warnings = planning
    ? starterWarnings(
        [
          ...lineup.map((e) => ({
            taskId: e.taskId,
            points: e.points,
            role: "lineup" as const,
          })),
          ...bench.map((e) => ({
            taskId: e.taskId,
            points: e.points,
            role: "bench" as const,
          })),
        ],
        game.threshold,
        null,
      )
    : [];

  const meta: string[] = [
    `${dow} · ${formatMonthDay(game.playedDate)}`,
    vocab.gameLabel(game.gameNumber),
  ];
  if (game.slot === 2)
    meta.push(`${vocab.term.doubleheader} ${vocab.flavor.secondGame}`);
  if (game.postponed)
    meta.push(`${vocab.terms.makeup} of ${weekdayShort(game.scheduledDate)}`);
  if (game.suspended)
    meta.push(vocab.suspension.resumedFrom(weekdayShort(game.scheduledDate)));

  const name = (e: LineupEntryDto) => (
    <button
      type="button"
      className="taskname"
      onClick={() => tasksModal.edit(e.taskId)}
      aria-label={`Edit ${e.taskName}`}
    >
      {e.taskName}
    </button>
  );
  const pills = (e: LineupEntryDto, showMust: boolean) => {
    const show =
      (showMust && e.required) ||
      e.pinchHitAt ||
      e.carriedOver ||
      oneOffs.has(e.taskId) ||
      leaving.has(e.taskId);
    return show ? (
      <span className="wkrow__pills">
        <EntryPills
          entry={showMust ? e : { ...e, required: false }}
          oneOff={oneOffs.has(e.taskId)}
          leaving={leaving.has(e.taskId)}
        />
      </span>
    ) : null;
  };

  return (
    <article
      className={`wkg wkg--${policy}`}
      aria-label={`${vocab.gameLabel(game.gameNumber)}: ${game.starterName}`}
    >
      <header className="wkg__head">
        <div className="wkg__who">
          <p className="wkg__kicker">
            {meta.join(" · ")}
            {isToday ? <span className="tag tag--today">Today</span> : null}
          </p>
          <h2 className="wkg__title">{game.starterName}</h2>
          <GameStatusLine game={game} />
        </div>
        <div
          className="wkg__rtw"
          aria-label={vocab.pinchHit.thresholdLine(game.threshold, raise)}
        >
          <span className="wkg__rtwlabel">{vocab.terms.threshold}</span>
          <span className="wkg__rtwline">
            <span className="wkg__rtwnum">{game.threshold}</span> of {total}
          </span>
          {raise > 0 ? (
            <span className="wkg__raise">{vocab.pinchHit.raise(raise)}</span>
          ) : null}
        </div>
      </header>

      <Warnings warnings={warnings} />

      <section className="wkg__sect" aria-label={vocab.terms.lineup}>
        <h3 className="wkg__h">
          {vocab.terms.lineup}{" "}
          <span className="wkg__count">{lineup.length}</span>
          {planning && lineup.length > 0 ? (
            <span className="wkg__legend" aria-hidden="true">
              <IconStar width={12} height={12} /> ={" "}
              {vocab.term.required.toLowerCase()}
            </span>
          ) : null}
        </h3>
        {lineup.length === 0 ? (
          <p className="empty-line">Empty lineup.</p>
        ) : null}
        <ol className="wkrows">
          {lineup.map((e, i) =>
            planning ? (
              <li key={e.id} className="wkrow wkrow--edit">
                <span className="wkrow__pos" aria-hidden="true">
                  {i + 1}
                </span>
                <span className="wkrow__name">
                  {name(e)}
                  <span className="wkrow__sub">{vocab.runs(e.points)}</span>
                  {pills(e, false)}
                </span>
                <span className="pill pill--runs wkrow__runs">
                  {vocab.runs(e.points)}
                </span>
                <button
                  type="button"
                  className={`mustchip${e.required ? " is-on" : ""}`}
                  aria-pressed={e.required}
                  aria-label={`${vocab.term.required}: ${e.taskName}`}
                  disabled={busy}
                  onClick={() => act.toggleMust(i)}
                >
                  <IconStar width={16} height={16} aria-hidden="true" />
                  <span className="mustchip__label">{vocab.term.required}</span>
                </button>
                <span className="wkrow__tools">
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy || i === 0}
                    onClick={() => act.move(i, -1)}
                    aria-label={`Move ${e.taskName} up`}
                  >
                    <IconUp />
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    disabled={busy || i === lineup.length - 1}
                    onClick={() => act.move(i, 1)}
                    aria-label={`Move ${e.taskName} down`}
                  >
                    <IconDown />
                  </button>
                  <button
                    type="button"
                    className="btn btn--small btn--quiet"
                    disabled={busy}
                    onClick={() => act.toBench(i)}
                  >
                    To {vocab.term.bench.toLowerCase()}
                  </button>
                  <button
                    type="button"
                    className="icon-btn icon-btn--danger"
                    disabled={busy}
                    onClick={() => act.remove(i)}
                    aria-label={`Remove ${e.taskName}`}
                  >
                    <IconX />
                  </button>
                </span>
                <button
                  type="button"
                  className="wkrow__more"
                  onClick={() => setMenu(e)}
                  aria-label={`More for ${e.taskName}`}
                >
                  <IconMoreHorizontal />
                </button>
              </li>
            ) : (
              <li
                key={e.id}
                className={`wkrow wkrow--view${e.completedAt ? " is-done" : ""}`}
              >
                <span className="wkrow__pos" aria-hidden="true">
                  {e.completedAt ? (
                    <IconCheck width={14} height={14} />
                  ) : (
                    e.position
                  )}
                </span>
                <span className="wkrow__name">
                  {name(e)}
                  <span className="sr-only">
                    {e.completedAt ? ", done" : ""}
                  </span>
                  <span className="wkrow__sub">{vocab.runs(e.points)}</span>
                  {pills(e, true)}
                </span>
                <span className="pill pill--runs wkrow__runs">
                  {vocab.runs(e.points)}
                </span>
              </li>
            ),
          )}
        </ol>
        {planning ? (
          <button
            type="button"
            className="wkg__add"
            onClick={() => setAdding(true)}
          >
            <IconPlus width={16} height={16} /> Add a task to {dow}
          </button>
        ) : policy === "additions_only" && !final ? (
          <div className="wkg__actions">
            <button
              type="button"
              className="btn btn--small btn--primary"
              onClick={() => setPinch({ taskId: null })}
            >
              <IconPlus width={16} height={16} /> {vocab.pinchHit.action}
            </button>
            <button
              type="button"
              className="btn btn--small"
              onClick={() => setBenchOpen(true)}
            >
              <IconPlus width={16} height={16} /> {vocab.week.addToBench}
            </button>
          </div>
        ) : null}
      </section>

      {bench.length > 0 ? (
        <section className="wkg__sect" aria-label={vocab.term.bench}>
          <h3 className="wkg__h">
            {vocab.term.bench}{" "}
            <span className="wkg__count">{bench.length}</span>
          </h3>
          <ul className="wkrows">
            {bench.map((e, i) => (
              <li
                key={e.id}
                className={`wkrow wkrow--bench${planning ? " wkrow--edit" : ""}`}
              >
                <span className="wkrow__pos" aria-hidden="true">
                  ·
                </span>
                <span className="wkrow__name">
                  {name(e)}
                  <span className="wkrow__sub">{vocab.runs(e.points)}</span>
                  {oneOffs.has(e.taskId) ? (
                    <span className="wkrow__pills">
                      <span className="pill pill--oneoff">
                        {vocab.taskKind.one_off}
                      </span>
                    </span>
                  ) : null}
                </span>
                <span className="pill pill--runs wkrow__runs">
                  {vocab.runs(e.points)}
                </span>
                {planning ? (
                  <>
                    <span className="wkrow__tools">
                      <button
                        type="button"
                        className="btn btn--small btn--quiet"
                        disabled={busy}
                        onClick={() => act.toLineup(i)}
                      >
                        To {vocab.terms.lineup.toLowerCase()}
                      </button>
                      <button
                        type="button"
                        className="icon-btn icon-btn--danger"
                        disabled={busy}
                        onClick={() => act.removeBench(i)}
                        aria-label={`Remove ${e.taskName}`}
                      >
                        <IconX />
                      </button>
                    </span>
                    <button
                      type="button"
                      className="wkrow__more"
                      onClick={() => setMenu(e)}
                      aria-label={`More for ${e.taskName}`}
                    >
                      <IconMoreHorizontal />
                    </button>
                  </>
                ) : policy === "additions_only" ? (
                  <button
                    type="button"
                    className="btn btn--small wkrow__promote"
                    onClick={() => setPinch({ taskId: e.taskId })}
                  >
                    <IconStar width={16} height={16} />{" "}
                    {vocab.pinchHit.makeMustHit}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <IlHolds holds={game.ilHolds} />

      {planning ? (
        <>
          <RowMenu
            entry={menu}
            dow={dow}
            lineup={lineup}
            bench={bench}
            busy={busy}
            onClose={() => setMenu(null)}
            act={act}
          />
          <Sheet
            open={adding}
            onClose={() => setAdding(false)}
            kicker={`${dow} · ${game.starterName}`}
            title={`Add a task to ${dow}`}
          >
            {oneOffs.size > 0 ? (
              <p className="fine">{vocab.week.oneOffHint}</p>
            ) : null}
            <AddFromRoster
              tasks={roster}
              used={new Set(game.entries.map((e) => e.taskId))}
              onAdd={(task, role) => {
                if (!busy) act.add(task, role);
              }}
            />
          </Sheet>
        </>
      ) : null}
      {policy === "additions_only" ? (
        <>
          <PinchHitSheet
            game={game}
            open={pinch !== null || benchOpen}
            initialTaskId={pinch?.taskId ?? null}
            initialRole={benchOpen ? "bench" : "lineup"}
            onClose={() => {
              setPinch(null);
              setBenchOpen(false);
            }}
          />
        </>
      ) : null}
    </article>
  );
}

/** Phones: a row's ⋯ opens these (wider screens show them on the row). */
function RowMenu({
  entry,
  dow,
  lineup,
  bench,
  busy,
  onClose,
  act,
}: {
  entry: LineupEntryDto | null;
  dow: string;
  lineup: LineupEntryDto[];
  bench: LineupEntryDto[];
  busy: boolean;
  onClose: () => void;
  act: {
    move: (i: number, by: -1 | 1) => void;
    toBench: (i: number) => void;
    remove: (i: number) => void;
    toLineup: (i: number) => void;
    removeBench: (i: number) => void;
  };
}) {
  const inLineup = entry ? lineup.findIndex((e) => e.id === entry.id) : -1;
  const inBench = entry ? bench.findIndex((e) => e.id === entry.id) : -1;
  const run = (fn: () => void) => {
    fn();
    onClose();
  };
  return (
    <Sheet
      open={entry !== null}
      onClose={onClose}
      kicker={dow}
      title={entry?.taskName ?? ""}
    >
      <div className="rowmenu">
        {inLineup >= 0 ? (
          <>
            <button
              type="button"
              className="rowmenu__item"
              disabled={busy || inLineup === 0}
              onClick={() => run(() => act.move(inLineup, -1))}
            >
              <IconUp width={18} height={18} /> Move up
            </button>
            <button
              type="button"
              className="rowmenu__item"
              disabled={busy || inLineup === lineup.length - 1}
              onClick={() => run(() => act.move(inLineup, 1))}
            >
              <IconDown width={18} height={18} /> Move down
            </button>
            <button
              type="button"
              className="rowmenu__item"
              disabled={busy}
              onClick={() => run(() => act.toBench(inLineup))}
            >
              Move to the {vocab.term.bench.toLowerCase()}
            </button>
            <button
              type="button"
              className="rowmenu__item rowmenu__item--danger"
              disabled={busy}
              onClick={() => run(() => act.remove(inLineup))}
            >
              <IconX width={18} height={18} /> Remove from {dow}
            </button>
          </>
        ) : null}
        {inBench >= 0 ? (
          <>
            <button
              type="button"
              className="rowmenu__item"
              disabled={busy}
              onClick={() => run(() => act.toLineup(inBench))}
            >
              Move to the {vocab.terms.lineup.toLowerCase()}
            </button>
            <button
              type="button"
              className="rowmenu__item rowmenu__item--danger"
              disabled={busy}
              onClick={() => run(() => act.removeBench(inBench))}
            >
              <IconX width={18} height={18} /> Remove from {dow}
            </button>
          </>
        ) : null}
      </div>
    </Sheet>
  );
}

function GameStatusLine({ game }: { game: GameDto }) {
  if (game.status === "final") {
    if (isOffDay(game)) {
      return (
        <p className="wkg__status wkg__status--nd">
          {vocab.terms.offDayShort} · {vocab.terms.noDecision}
        </p>
      );
    }
    if (isNoDecision(game)) {
      return (
        <p className="wkg__status wkg__status--nd">
          {vocab.terms.noDecisionShort} · {vocab.terms.noDecision}
        </p>
      );
    }
    const win = game.result === "W";
    return (
      <p className={`wkg__status wkg__status--${win ? "win" : "loss"}`}>
        {vocab.term.final} · {game.result} {gameScore(game)}
        {game.resultDetail && vocab.resultDetailShort[game.resultDetail]
          ? ` · ${vocab.resultDetailShort[game.resultDetail]}`
          : ""}
      </p>
    );
  }
  if (game.status === "live")
    return (
      <p className="wkg__status wkg__status--live">{vocab.gameStatus.live}</p>
    );
  return null;
}
