import type { GameDto, LineupEntryDto } from '@7gs/contracts';
import { substitutionThreshold } from '@7gs/rules';
import { useId, useState } from 'react';
import { useAddToBench, useSubstitute, useTasksQuery } from '../app/queries';
import { formatTime } from '../lib/format';
import { benchOf, lineupOf, subbedOutOf } from '../lib/game';
import { vocab } from '../vocab';
import { HelpButton } from './Help';
import { IconArrowRight, IconStar, IconSwap } from './icons';
import { PinchHitSheet } from './PinchHitSheet';
import { Sheet } from './Sheet';

interface BenchProps {
  game: GameDto;
  locked: boolean;
  final: boolean;
}

/**
 * Bench tasks: on standby, they never score on their own. Once the week has started one can
 * sub in for a lineup task that isn't a must-hit or done; it takes that spot and scores its
 * own runs, and runs to win moves by the difference in runs.
 */
export function Bench({ game, locked, final }: BenchProps) {
  const bench = benchOf(game);
  const [subIn, setSubIn] = useState<LineupEntryDto | null>(null);
  const [outId, setOutId] = useState<string | null>(null);
  const substitute = useSubstitute();
  const outs = lineupOf(game).filter((e) => !e.required && e.completedAt === null);
  const outEntry = outs.find((e) => e.id === outId) ?? null;
  // Subs open with the week's first pitch (not only today's): the lineup can't shrink then.
  const canSub = !final && (locked || game.editPolicy === 'additions_only');
  const addToBench = useAddToBench();
  const tasks = useTasksQuery();
  const [addId, setAddId] = useState('');
  const pickerId = useId();
  const inGame = new Set(game.entries.map((e) => e.taskId));
  const addable = (tasks.data ?? []).filter((t) => t.status === 'active' && !inGame.has(t.id));
  const oneOffs = new Set((tasks.data ?? []).filter((t) => t.kind === 'one_off').map((t) => t.id));
  // After the week's first pitch a bench task can be promoted to a must-hit (a pinch hitter).
  const canPromote = game.editPolicy === 'additions_only' && !final;
  const [promote, setPromote] = useState<string | null>(null);

  if (bench.length === 0 && final) return null;
  const must = vocab.term.required.toLowerCase();
  const points = vocab.term.points.toLowerCase();
  const target = vocab.terms.threshold.toLowerCase();

  const close = () => {
    setSubIn(null);
    setOutId(null);
  };

  return (
    <section className="card bench" aria-labelledby={`bench-${game.id}`}>
      <header className="card__head">
        <h2 id={`bench-${game.id}`} className="card__title">
          {vocab.term.bench}
          <HelpButton title={`The ${vocab.term.bench.toLowerCase()}`}>
            <p>
              {vocab.term.bench} tasks are on standby. They don’t score on their own, and they don’t count toward {target}.
            </p>
            <p>
              <strong>Sub one in</strong> once the week has started, for a task in the lineup that isn’t a {must} and isn’t done
              yet. It takes that spot and scores its own {points}, and {target} moves by the difference.
            </p>
            {game.editPolicy === 'free' ? null : (
              <p>
                <strong>{vocab.pinchHit.makeMustHit}</strong> moves it into the lineup as a {must}: {target} goes up by its {points}.
              </p>
            )}
            <p>Not sure you’ll get to something? The {vocab.term.bench.toLowerCase()} is the place for it.</p>
          </HelpButton>
        </h2>
        {final ? <p className="card__sub">Didn’t play.</p> : null}
      </header>
      {bench.length === 0 ? <p className="empty-line">No one on the bench yet.</p> : null}
      <ul className="benchlist">
        {bench.map((entry) => (
          <li key={entry.id} className="benchlist__item">
            <span className="benchlist__name">
              {entry.taskName}
              <span className="pill pill--runs">{vocab.runs(entry.points)}</span>
              {oneOffs.has(entry.taskId) ? <span className="pill pill--oneoff">{vocab.taskKind.one_off}</span> : null}
            </span>
            <span className="benchlist__actions">
            {canPromote ? (
              <button type="button" className="btn btn--small" onClick={() => setPromote(entry.taskId)}>
                <IconStar width={16} height={16} /> {vocab.pinchHit.makeMustHit}
              </button>
            ) : null}
            {canSub ? (
              <button
                type="button"
                className="btn btn--small"
                onClick={() => {
                  setSubIn(entry);
                  setOutId(outs[0]?.id ?? null);
                }}
              >
                <IconSwap width={16} height={16} /> {vocab.terms.substitution} in
              </button>
            ) : null}
            </span>
          </li>
        ))}
      </ul>
      {!final && addable.length > 0 ? (
        <form
          className="field bench__add"
          onSubmit={(e) => {
            e.preventDefault();
            if (addId) addToBench.mutate({ gameId: game.id, taskId: addId }, { onSuccess: () => setAddId('') });
          }}
        >
          <label className="field__label" htmlFor={pickerId}>
            Add to {vocab.term.bench.toLowerCase()} from your {vocab.terms.roster.toLowerCase()}
          </label>
          <div className="addtask__row">
            <select id={pickerId} className="input" value={addId} onChange={(e) => setAddId(e.target.value)}>
              <option value="">Choose a task…</option>
              {addable.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({vocab.runs(t.points)})
                </option>
              ))}
            </select>
            <button type="submit" className="btn" disabled={!addId || addToBench.isPending}>
              Add
            </button>
          </div>
        </form>
      ) : null}

      {canPromote ? (
        <PinchHitSheet game={game} open={promote !== null} initialTaskId={promote} onClose={() => setPromote(null)} />
      ) : null}
      <Sheet
        open={subIn !== null}
        onClose={close}
        kicker={`${vocab.terms.substitution} · ${vocab.gameLabel(game.gameNumber)}`}
        title={subIn ? `${subIn.taskName} comes in for…` : ''}
        footer={
          <div className="actions">
            <button type="button" className="btn btn--quiet" onClick={close}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn--primary"
              disabled={!outId || !subIn || substitute.isPending}
              onClick={() => {
                if (!subIn || !outId) return;
                substitute.mutate({ gameId: game.id, outEntryId: outId, inEntryId: subIn.id }, { onSuccess: close });
              }}
            >
              Make the switch
            </button>
          </div>
        }
      >
        <p className="muted">
          It takes that task’s spot and scores its own {points}, and {target} moves by the difference. The task it replaces is out
          for the day.
        </p>
        {outs.length === 0 ? (
          <p className="empty-line">No eligible spot: {vocab.term.required.toLowerCase()}s and tasks that already scored stay in.</p>
        ) : (
          <fieldset className="radios">
            <legend className="sr-only">Task to sub out</legend>
            {outs.map((entry) => (
              <label key={entry.id} className="radio">
                <input
                  type="radio"
                  name={`sub-out-${game.id}`}
                  value={entry.id}
                  checked={outId === entry.id}
                  onChange={() => setOutId(entry.id)}
                />
                <span className="radio__label">
                  <span className="radio__order">{entry.position}</span> {entry.taskName}
                  <span className="pill pill--runs">{vocab.runs(entry.points)}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        {subIn && outEntry ? <SubMath before={game.threshold} after={substitutionThreshold(game.threshold, outEntry.points, subIn.points)} /> : null}
        <p className="fine">Substitutions are logged in the {vocab.terms.boxScore.toLowerCase()}.</p>
      </Sheet>
    </section>
  );
}

/** "Runs to win 9 → 7": what the switch does to the bar, shown before confirming. */
function SubMath({ before, after }: { before: number; after: number }) {
  const target = vocab.terms.threshold;
  const diff = after - before;
  return (
    <div className="phmath" aria-live="polite">
      <p className="phmath__row">
        <span className="phmath__label">{target}</span>
        <span className="phmath__nums">
          {diff === 0 ? null : (
            <>
              <span className="phmath__from">{before}</span>
              <IconArrowRight width={16} height={16} aria-hidden="true" />
            </>
          )}
          <strong className="phmath__to">{after}</strong>
        </span>
      </p>
      <p className="phmath__note">
        {diff === 0
          ? `Same ${vocab.term.points.toLowerCase()} in as out, so ${target.toLowerCase()} stays ${after}.`
          : `${diff < 0 ? 'Down' : 'Up'} ${vocab.runs(Math.abs(diff)).toLowerCase()}: the difference between the two tasks.`}
      </p>
    </div>
  );
}

/** "Read 20 pages in for Evening walk · 2:14 PM" lines for the box score. */
export function SubsLog({ game, timeZone }: { game: GameDto; timeZone: string }) {
  const outs = subbedOutOf(game);
  const subs = game.entries.filter((e) => e.subbedInAt !== null);
  if (subs.length === 0) return null;
  return (
    <section className="subslog" aria-label={`${vocab.terms.boxScore} notes`}>
      <h3 className="subslog__title">{vocab.terms.boxScore}</h3>
      <ul>
        {subs.map((entry) => {
          const out = outs.find((o) => o.position === entry.position);
          return (
            <li key={entry.id}>
              <IconSwap width={16} height={16} /> <strong>{entry.taskName}</strong> in
              {out ? <> for {out.taskName}</> : null}
              {entry.subbedInAt ? <> · {formatTime(entry.subbedInAt, timeZone)}</> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
