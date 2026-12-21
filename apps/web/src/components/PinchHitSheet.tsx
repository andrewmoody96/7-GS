import type { GameDto, TaskDto } from '@7gs/contracts';
import { LIMITS } from '@7gs/rules';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useAddPinchHitter, useAddToBench, useCreateTask, useMeQuery, useTasksQuery } from '../app/queries';
import { useNotify } from '../app/toast';
import { weekdayLong } from '../lib/format';
import { addMath, benchOf, isOffDay } from '../lib/game';
import { vocab } from '../vocab';
import { benchHint, LineupOrBench, Stepper, Switch } from './Controls';
import { IconArrowRight, IconPlus } from './icons';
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

/** Make a brand-new task without leaving the sheet; it comes back selected. */
function NewTaskInline({ onCreated }: { onCreated: (taskId: string) => void }) {
  const create = useCreateTask();
  const [name, setName] = useState('');
  const [points, setPoints] = useState(1);
  const [oneOff, setOneOff] = useState(true);
  const nameId = useId();
  const submit = (e: FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!name.trim()) return;
    create.mutate(
      { name: name.trim(), points, kind: oneOff ? 'one_off' : 'recurring' },
      {
        onSuccess: (task) => {
          setName('');
          setPoints(1);
          onCreated(task.id);
        },
      },
    );
  };
  return (
    <details className="disclosure">
      <summary>Or create a new task</summary>
      <form className="newtask" onSubmit={submit}>
        <label htmlFor={nameId} className="field__label">
          New task
        </label>
        <div className="addtask__row">
          <input
            id={nameId}
            className="input"
            value={name}
            maxLength={LIMITS.taskNameMax}
            placeholder="e.g. Call the dentist"
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="btn" disabled={!name.trim() || create.isPending}>
            <IconPlus /> Create
          </button>
        </div>
        <Stepper label="Worth" value={points} min={1} max={LIMITS.taskPointsMax} suffix={vocab.runs(points).replace(/^\d+ /, '')} onChange={setPoints} hint={vocab.taskMaxHint} />
        <label className="radio">
          <input type="checkbox" checked={oneOff} onChange={(e) => setOneOff(e.target.checked)} />
          <span className="radio__label">{vocab.taskKind.one_off}: just this once, not a repeating habit</span>
        </label>
      </form>
    </details>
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

/** Pick a pinch hitter (any active roster task, or promote a bench task) and see the raise first. */
export function PinchHitSheet({ game, open, onClose, initialTaskId = null, initialRole = 'lineup' }: PinchHitSheetProps) {
  const tasks = useTasksQuery();
  const add = useAddPinchHitter();
  const addBench = useAddToBench();
  const notify = useNotify();
  const me = useMeQuery();
  const [taskId, setTaskId] = useState<string | null>(initialTaskId);
  const [mustHit, setMustHit] = useState(true);
  const [role, setRole] = useState<'lineup' | 'bench'>('lineup');

  useEffect(() => {
    if (open) {
      setTaskId(initialTaskId);
      setMustHit(true);
      setRole(initialRole);
    }
  }, [open, initialTaskId, initialRole]);

  const candidates = pinchHitCandidates(game, tasks.data ?? []);
  const selected = candidates.find((c) => c.taskId === taskId) ?? null;
  const bench = candidates.filter((c) => c.onBench);
  const roster = candidates.filter((c) => !c.onBench);
  const promoting = initialTaskId !== null && selected?.onBench === true && selected.taskId === initialTaskId;
  // The off day: anything added plays it after all, as a must-hit.
  const off = isOffDay(game);
  // Onto the bench instead: roster tasks only, and runs to win doesn't move.
  const toBench = !promoting && !off && role === 'bench';
  const pending = add.isPending || addBench.isPending;
  // A task added to today is always a must-hit; for a later day it's the user's choice.
  const laterDay = me.data ? game.playedDate > me.data.today : false;
  const canChoose = laterDay && !promoting && !toBench && !off;
  const required = canChoose ? mustHit : true;

  const group = (title: string, list: Candidate[]) =>
    list.length === 0 ? null : (
      <fieldset className="radios">
        <legend className="field__label">{title}</legend>
        {list.map((c) => (
          <label key={c.taskId} className="radio">
            <input
              type="radio"
              name={`ph-${game.id}`}
              value={c.taskId}
              checked={taskId === c.taskId}
              onChange={() => setTaskId(c.taskId)}
            />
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
          <button
            type="button"
            className="btn btn--primary"
            disabled={!selected || (toBench && selected.onBench) || pending}
            onClick={() => {
              if (!selected) return;
              if (toBench) {
                addBench.mutate(
                  { gameId: game.id, taskId: selected.taskId },
                  {
                    onSuccess: () => {
                      notify(`${selected.name} is on the ${vocab.term.bench.toLowerCase()}.`, 'success');
                      onClose();
                    },
                  },
                );
                return;
              }
              add.mutate(
                { gameId: game.id, taskId: selected.taskId, required },
                {
                  onSuccess: (updated) => {
                    const message = required ? vocab.pinchHit.done : vocab.pinchHit.doneOptional;
                    notify(
                      off ? `${vocab.rest.played} ${vocab.terms.threshold} is ${updated.threshold}.` : message(selected.name, updated.threshold),
                      'success',
                    );
                    onClose();
                  },
                },
              );
            }}
          >
            {promoting ? vocab.pinchHit.makeMustHit : toBench ? vocab.week.addToBench : vocab.pinchHit.confirm}
          </button>
        </div>
      }
    >
      {promoting || off ? null : <LineupOrBench value={role} onChange={setRole} name={`ph-role-${game.id}`} />}
      <p className="lede">
        {off
          ? `${vocab.rest.playLede} Everything you add is a ${vocab.term.required.toLowerCase()}, and ${vocab.terms.threshold.toLowerCase()} is what they add up to.`
          : toBench
            ? `${benchHint()} ${vocab.terms.threshold} stays ${game.threshold}.`
            : canChoose
              ? vocab.pinchHit.explainerLater
              : vocab.pinchHit.explainer}
      </p>
      {canChoose ? (
        <div className="field musthit-choice">
          <Switch label={vocab.pinchHit.mustHitSwitch} checked={mustHit} onChange={setMustHit} />
          <p className="field__hint">{mustHit ? vocab.pinchHit.mustHitOn : vocab.pinchHit.mustHitOff}</p>
        </div>
      ) : null}
      {toBench ? null : selected ? (
        <PinchHitMath game={game} add={{ taskId: selected.taskId, points: selected.points, required }} />
      ) : (
        <p className="phmath phmath--empty">
          {vocab.terms.threshold} {off ? 0 : game.threshold} · pick a {vocab.terms.task.toLowerCase()} to see the raise
        </p>
      )}
      {tasks.isPending ? <p className="loading-line">Loading your tasks…</p> : null}
      {!tasks.isPending && candidates.length === 0 ? <p className="empty-line">{vocab.pinchHit.none}</p> : null}
      {promoting ? null : (
        <>
          {toBench ? null : group(vocab.pinchHit.fromBench, bench)}
          {group(vocab.pinchHit.fromRoster, roster)}
          <NewTaskInline onCreated={setTaskId} />
        </>
      )}
    </Sheet>
  );
}
