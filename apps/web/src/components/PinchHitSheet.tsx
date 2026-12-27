import type { GameDto, TaskDto } from '@7gs/contracts';
import { LIMITS } from '@7gs/rules';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useAddPinchHitter, useAddToBench, useCreateTask, useMeQuery, useTasksQuery } from '../app/queries';
import { useNotify } from '../app/toast';
import { weekdayLong } from '../lib/format';
import { addMath, benchOf, isOffDay } from '../lib/game';
import { vocab } from '../vocab';
import { benchHint, LineupOrBench, Stepper, Switch } from './Controls';
import { IconArrowRight } from './icons';
import { Sheet } from './Sheet';

interface Candidate {
  taskId: string;
  name: string;
  points: number;
  onBench: boolean;
  oneOff: boolean;
}

/** Bench tasks first (a promotion), then active roster tasks that aren't in this game yet. */
export function pinchHitCandidates(game: GameDto, tasks: readonly TaskDto[]): Candidate[] {
  const kinds = new Map(tasks.map((t) => [t.id, t]));
  const bench = benchOf(game).map((e) => ({
    taskId: e.taskId,
    name: e.taskName,
    points: kinds.get(e.taskId)?.points ?? e.points,
    onBench: true,
    oneOff: kinds.get(e.taskId)?.kind === 'one_off',
  }));
  const inGame = new Set(game.entries.map((e) => e.taskId));
  const roster = tasks
    .filter((t) => t.status === 'active' && !inGame.has(t.id))
    .map((t) => ({ taskId: t.id, name: t.name, points: t.points, onBench: false, oneOff: t.kind === 'one_off' }));
  return [...bench, ...roster];
}

/** "Runs to win 4 → 6": the raise, shown before confirming. */
export function PinchHitMath({ game, add }: { game: GameDto; add: { taskId: string; points: number; required: boolean } }) {
  const math = addMath(game, add);
  return (
    <div className="phmath" aria-live="polite">
      <p className="phmath__row">
        <span className="phmath__label">{vocab.terms.threshold}</span>
        <span className="phmath__nums">
          <span className="phmath__from">{math.before}</span>
          <IconArrowRight width={16} height={16} aria-hidden="true" />
          <strong className="phmath__to">{math.after}</strong>
        </span>
        <span className="sr-only">
          {vocab.terms.threshold} {math.before} → {math.after}
        </span>
      </p>
      <p className="phmath__row phmath__row--opp">
        <span className="phmath__label">{vocab.term.opponent}</span>
        <span className="phmath__nums">
          <span className="phmath__from">{math.opponentBefore}</span>
          <IconArrowRight width={16} height={16} aria-hidden="true" />
          <strong className="phmath__to">{math.opponentAfter}</strong>
        </span>
      </p>
      <p className="phmath__note">
        {math.after > math.before ? vocab.pinchHit.raise(math.after - math.before) : `${vocab.terms.threshold} doesn’t change`}
      </p>
    </div>
  );
}

interface PinchHitSheetProps {
  game: GameDto;
  open: boolean;
  onClose: () => void;
  /** Preselect a task, e.g. a bench task being made a must-hit. */
  initialTaskId?: string | null;
  /** Open on Lineup (the default) or on Bench. */
  initialRole?: 'lineup' | 'bench';
}

type Source = 'new' | 'bench' | 'tasks';

const SOURCES: { id: Source; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'bench', label: 'Bench' },
  { id: 'tasks', label: 'Tasks' },
];

/**
 * Add a task to a day the week has started: a brand-new one (the default tab), one from the
 * bench, or one from your tasks. See the raise before confirming.
 */
export function PinchHitSheet({ game, open, onClose, initialTaskId = null, initialRole = 'lineup' }: PinchHitSheetProps) {
  const tasks = useTasksQuery();
  const add = useAddPinchHitter();
  const addBench = useAddToBench();
  const create = useCreateTask();
  const notify = useNotify();
  const me = useMeQuery();
  const [source, setSource] = useState<Source>('new');
  const [taskId, setTaskId] = useState<string | null>(initialTaskId);
  const [mustHit, setMustHit] = useState(true);
  const [role, setRole] = useState<'lineup' | 'bench'>('lineup');
  const [name, setName] = useState('');
  const [points, setPoints] = useState(1);
  const [oneOff, setOneOff] = useState(true);
  const tabsId = useId();
  const nameId = useId();

  useEffect(() => {
    if (open) {
      setSource('new');
      setTaskId(initialTaskId);
      setMustHit(true);
      setRole(initialRole);
      setName('');
      setPoints(1);
      setOneOff(true);
    }
  }, [open, initialTaskId, initialRole]);

  const candidates = pinchHitCandidates(game, tasks.data ?? []);
  const bench = candidates.filter((c) => c.onBench);
  const roster = candidates.filter((c) => !c.onBench);
  const promoting = initialTaskId !== null && candidates.some((c) => c.taskId === initialTaskId && c.onBench);
  const fromNew = !promoting && source === 'new';
  const list = promoting ? candidates : source === 'bench' ? bench : roster;
  const selected = fromNew ? null : (list.find((c) => c.taskId === taskId) ?? null);
  // The new task, as the math and the button see it.
  const newTask = fromNew && name.trim() ? { taskId: '', name: name.trim(), points } : null;
  const picked = newTask ?? selected;
  // The off day: anything added plays it after all, as a must-hit.
  const off = isOffDay(game);
  // Onto the bench instead (not from the bench itself), and runs to win doesn't move.
  const toBench = !promoting && !off && source !== 'bench' && role === 'bench';
  const pending = add.isPending || addBench.isPending || create.isPending;
  // A task added to today is always a must-hit; for a later day it's the user's choice.
  const laterDay = me.data ? game.playedDate > me.data.today : false;
  const canChoose = laterDay && !promoting && !toBench && !off;
  const required = canChoose ? mustHit : true;

  const place = (target: { taskId: string; name: string }) => {
    if (toBench) {
      addBench.mutate(
        { gameId: game.id, taskId: target.taskId },
        {
          onSuccess: () => {
            notify(`${target.name} is on the ${vocab.term.bench.toLowerCase()}.`, 'success');
            onClose();
          },
        },
      );
      return;
    }
    add.mutate(
      { gameId: game.id, taskId: target.taskId, required },
      {
        onSuccess: (updated) => {
          const message = required ? vocab.pinchHit.done : vocab.pinchHit.doneOptional;
          notify(off ? `${vocab.rest.played} ${vocab.terms.threshold} is ${updated.threshold}.` : message(target.name, updated.threshold), 'success');
          onClose();
        },
      },
    );
  };

  const confirm = () => {
    if (pending) return;
    if (newTask) {
      create.mutate({ name: newTask.name, points: newTask.points, kind: oneOff ? 'one_off' : 'recurring' }, { onSuccess: (task) => place({ taskId: task.id, name: task.name }) });
      return;
    }
    if (selected) place(selected);
  };

  const radios = (items: Candidate[], empty: string) =>
    items.length === 0 ? (
      <p className="empty-line">{tasks.isPending ? 'Loading your tasks…' : empty}</p>
    ) : (
      <fieldset className="radios">
        <legend className="sr-only">{source === 'bench' ? vocab.pinchHit.fromBench : vocab.pinchHit.fromRoster}</legend>
        {items.map((c) => (
          <label key={c.taskId} className="radio">
            <input type="radio" name={`ph-${game.id}`} value={c.taskId} checked={taskId === c.taskId} onChange={() => setTaskId(c.taskId)} />
            <span className="radio__label">
              {c.name}
              <span className="pill pill--runs">{vocab.runs(c.points)}</span>
              {c.oneOff ? <span className="pill pill--oneoff">{vocab.taskKind.one_off}</span> : null}
            </span>
          </label>
        ))}
      </fieldset>
    );

  return (
    <Sheet
      open={open}
      onClose={onClose}
      kicker={`${vocab.gameLabel(game.gameNumber)} · ${weekdayLong(game.playedDate)} · ${game.starterName}`}
      title={promoting && selected ? `${vocab.pinchHit.makeMustHit}: ${selected.name}` : `Add a task to ${weekdayLong(game.playedDate)}`}
      footer={
        <div className="actions">
          <button type="button" className="btn btn--quiet" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn--primary" disabled={!picked || pending} onClick={confirm}>
            {promoting ? vocab.pinchHit.makeMustHit : toBench ? vocab.week.addToBench : vocab.pinchHit.confirm}
          </button>
        </div>
      }
    >
      {promoting ? null : (
        <div className="segmented addsheet__tabs" role="tablist" aria-label="Add from">
          {SOURCES.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              id={`${tabsId}-${t.id}`}
              aria-controls={`${tabsId}-panel`}
              aria-selected={source === t.id}
              className="segmented__item"
              onClick={() => {
                setSource(t.id);
                setTaskId(null);
              }}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      <div className="addsheet__panel" role={promoting ? undefined : 'tabpanel'} id={`${tabsId}-panel`} aria-labelledby={promoting ? undefined : `${tabsId}-${source}`}>
        {fromNew ? (
          <form
            className="newtask"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              confirm();
            }}
          >
            <div className="field">
              <label htmlFor={nameId} className="field__label">
                Task
              </label>
              <input id={nameId} className="input" value={name} maxLength={LIMITS.taskNameMax} placeholder="e.g. Call the dentist" enterKeyHint="done" onChange={(e) => setName(e.target.value)} />
            </div>
            <Stepper label="Worth" value={points} min={1} max={LIMITS.taskPointsMax} suffix={vocab.runs(points).replace(/^\d+ /, '')} onChange={setPoints} hint={vocab.taskMaxHint} />
            <label className="radio">
              <input type="checkbox" checked={oneOff} onChange={(e) => setOneOff(e.target.checked)} />
              <span className="radio__label">{vocab.taskKind.one_off}: just this once, not a repeating habit</span>
            </label>
          </form>
        ) : promoting ? null : source === 'bench' ? (
          radios(bench, `Nothing on the ${vocab.term.bench.toLowerCase()} for ${weekdayLong(game.playedDate)}.`)
        ) : (
          radios(roster, vocab.pinchHit.none)
        )}
      </div>
      {promoting || off || source === 'bench' ? null : <LineupOrBench value={role} onChange={setRole} name={`ph-role-${game.id}`} />}
      {canChoose ? (
        <div className="field musthit-choice">
          <Switch label={vocab.pinchHit.mustHitSwitch} checked={mustHit} onChange={setMustHit} />
          <p className="field__hint">{mustHit ? vocab.pinchHit.mustHitOn : vocab.pinchHit.mustHitOff}</p>
        </div>
      ) : null}
      {toBench ? null : picked ? (
        <PinchHitMath game={game} add={{ taskId: picked.taskId, points: picked.points, required }} />
      ) : (
        <p className="phmath phmath--empty">
          {vocab.terms.threshold} {off ? 0 : game.threshold} · {fromNew ? 'name the task' : `pick a ${vocab.terms.task.toLowerCase()}`} to see the raise
        </p>
      )}
      <p className="fine">
        {off
          ? `${vocab.rest.playLede} Everything you add is a ${vocab.term.required.toLowerCase()}, and ${vocab.terms.threshold.toLowerCase()} is what they add up to.`
          : toBench
            ? `${benchHint()} ${vocab.terms.threshold} stays ${game.threshold}.`
            : canChoose
              ? vocab.pinchHit.explainerLater
              : vocab.pinchHit.explainer}
      </p>
    </Sheet>
  );
}
