import type { TaskDto } from '@7gs/contracts';
import { LIMITS } from '@7gs/rules';
import { useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { useCreateTask } from '../app/queries';
import { vocab } from '../vocab';
import { Stepper } from './Controls';
import { IconPlus } from './icons';
import { AddFromRoster } from './LineupEditor';
import { Sheet } from './Sheet';

type Source = 'new' | 'tasks';

const SOURCES: { id: Source; label: string }[] = [
  { id: 'new', label: 'New' },
  { id: 'tasks', label: 'Tasks' },
];

interface PlanAddSheetProps {
  open: boolean;
  onClose: () => void;
  kicker: ReactNode;
  title: ReactNode;
  /** Your tasks, and the ones already on this day (left out of Tasks). */
  roster: TaskDto[];
  used: Set<string>;
  busy: boolean;
  onAdd: (task: Pick<TaskDto, 'id'>, role: 'lineup' | 'bench') => void;
}

/**
 * Add a task to a day still being planned: a brand-new one (the default tab) or one of your
 * tasks, onto the lineup or the bench. Bench tasks are already on the day, so there's no Bench tab.
 */
export function PlanAddSheet({ open, onClose, kicker, title, roster, used, busy, onAdd }: PlanAddSheetProps) {
  const create = useCreateTask();
  const [source, setSource] = useState<Source>('new');
  const [name, setName] = useState('');
  const [points, setPoints] = useState(1);
  const [oneOff, setOneOff] = useState(true);
  const tabsId = useId();
  const nameId = useId();

  useEffect(() => {
    if (open) {
      setSource('new');
      setName('');
      setPoints(1);
      setOneOff(true);
    }
  }, [open]);

  const pending = busy || create.isPending;
  const ready = name.trim().length > 0 && !pending;
  const createAndAdd = (role: 'lineup' | 'bench') => {
    if (!ready) return;
    create.mutate({ name: name.trim(), points, kind: oneOff ? 'one_off' : 'recurring' }, { onSuccess: (task) => onAdd(task, role) });
  };

  return (
    <Sheet open={open} onClose={onClose} kicker={kicker} title={title}>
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
            onClick={() => setSource(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="addsheet__panel" role="tabpanel" id={`${tabsId}-panel`} aria-labelledby={`${tabsId}-${source}`}>
        {source === 'new' ? (
          <form
            className="newtask"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              createAndAdd('lineup');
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
            {oneOff ? <p className="fine">{vocab.week.oneOffHint}</p> : null}
            <div className="planadd__actions">
              <button type="submit" className="btn" disabled={!ready}>
                <IconPlus width={16} height={16} /> {vocab.terms.lineup}
              </button>
              <button type="button" className="btn btn--quiet" disabled={!ready} onClick={() => createAndAdd('bench')}>
                <IconPlus width={16} height={16} /> {vocab.term.bench}
              </button>
            </div>
          </form>
        ) : (
          <>
            {roster.some((t) => t.kind === 'one_off' && !used.has(t.id)) ? <p className="fine">{vocab.week.oneOffHint}</p> : null}
            <AddFromRoster
              tasks={roster}
              used={used}
              onAdd={(task, role) => {
                if (!pending) onAdd(task, role);
              }}
            />
          </>
        )}
      </div>
    </Sheet>
  );
}
