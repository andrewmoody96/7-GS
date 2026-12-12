import type { GameDto, LineupEntryDto } from '@7gs/contracts';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useSeriesQuery, useSubmitReview, useTodayQuery } from '../app/queries';
import { evaluate, isNoDecision } from '../lib/game';
import { gameScore } from '../lib/format';
import { vocab } from '../vocab';
import { IconCheck } from './icons';

/** Last night's lineup tasks the review offers: in the lineup and not checked off. */
function offered(game: GameDto): LineupEntryDto[] {
  return game.entries.filter((e) => e.role === 'lineup' && e.completedAt === null).sort((a, b) => a.position - b.position);
}

/** The game as it would end with `checked` done too. A Rally Cap win that still needs it stands. */
function projected(game: GameDto, checked: ReadonlySet<string>) {
  const entries = game.entries.map((e) => (checked.has(e.id) ? { ...e, completedAt: game.finalizedAt ?? '' } : e));
  const ev = evaluate({ ...game, entries });
  if (ev.result !== 'W' && game.resultDetail === 'rally') return { result: game.result, score: gameScore(game) };
  return { result: ev.result, score: gameScore({ ...game, result: ev.result, resultDetail: ev.detail, runs: ev.runs }) };
}

function resultLabel(result: string | null, score: string): string {
  return `${result ?? ''} ${score}`.trim();
}

/**
 * Scorer's review: the first time the app is open the day after a game that went final
 * with lineup tasks unchecked, it asks which were done before midnight. Shown once: the
 * answer (even "nothing") closes it, and checked tasks count for last night.
 */
export function ScorersReview({ ready }: { ready: boolean }) {
  const today = useTodayQuery();
  const review = today.data?.review ?? null;
  const submit = useSubmitReview();
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const series = useSeriesQuery(review?.games[0]?.seriesId ?? null);
  const open = ready && review !== null;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    } else if (!open && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close();
      else dialog.removeAttribute('open');
    }
  }, [open]);
  // A new review (the next night) starts with nothing checked.
  useEffect(() => setChecked(new Set()), [review?.date]);

  const games = useMemo(() => review?.games.filter((g) => !isNoDecision(g)) ?? [], [review]);
  const lines = games.map((g) => ({ game: g, now: { result: g.result, score: gameScore(g) }, then: projected(g, checked) }));
  const changed = lines.filter((l) => resultLabel(l.now.result, l.now.score) !== resultLabel(l.then.result, l.then.score));
  const opponent = series.data?.opponent.name;
  const doubleheader = games.length > 1;

  const toggle = (id: string) =>
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const answer = () => {
    if (!review) return;
    submit.mutate({ date: review.date, entryIds: [...checked] });
  };

  const outcome = (l: (typeof lines)[number]) => resultLabel(l.then.result, l.then.score);
  const sub =
    lines.length === 1
      ? checked.size > 0
        ? `Last night ${lines[0]!.then.result === 'W' ? 'becomes' : 'stays'} ${articled(lines[0]!.then.result)}, ${lines[0]!.then.score}`
        : `Last night stays ${articled(lines[0]!.now.result)}, ${lines[0]!.now.score}`
      : lines.map((l) => `${vocab.gameLabel(l.game.gameNumber)}: ${outcome(l)}`).join(' · ');

  return (
    <dialog
      ref={ref}
      className="review"
      aria-labelledby={titleId}
      // It's answered with a button, not dismissed: Escape does nothing.
      onCancel={(event) => event.preventDefault()}
    >
      {open && review ? (
        <div className="review__panel">
          <p className="review__kicker">Good morning · Before first pitch</p>
          {/* Focus starts on the title, so no task looks picked before you pick it. */}
          <h2 id={titleId} className="review__title" tabIndex={-1} autoFocus>
            Scorer’s review
          </h2>
          <p className="review__lede">
            Last night, {doubleheader ? `a ${vocab.term.doubleheader.toLowerCase()}` : vocab.gameLabel(games[0]?.gameNumber ?? 1)}
            {opponent ? ` vs ${opponent}` : ''}. Did you finish any of these before midnight?
          </p>
          {games.map((game) => {
            const line = lines.find((l) => l.game.id === game.id)!;
            const moved = changed.includes(line);
            return (
              <section key={game.id} className="review__game" aria-label={vocab.gameLabel(game.gameNumber)}>
                {doubleheader ? <h3 className="review__gamelabel">{vocab.gameLabel(game.gameNumber)}</h3> : null}
                <p className="review__score" aria-live="polite">
                  <span className={`review__chip review__chip--${line.now.result === 'W' ? 'w' : 'l'}`}>
                    {resultLabel(line.now.result, line.now.score)}
                  </span>
                  {moved ? (
                    <>
                      <span className="review__arrow" aria-label="becomes">
                        →
                      </span>
                      <span className={`review__chip review__chip--${line.then.result === 'W' ? 'w' : 'l'}`}>
                        {resultLabel(line.then.result, line.then.score)}
                      </span>
                    </>
                  ) : null}
                </p>
                <ul className="review__list">
                  {offered(game).map((e) => {
                    const on = checked.has(e.id);
                    return (
                      <li key={e.id}>
                        <button
                          type="button"
                          className={`review__item${on ? ' is-on' : ''}`}
                          aria-pressed={on}
                          onClick={() => toggle(e.id)}
                        >
                          <span className="review__box" aria-hidden="true">
                            <IconCheck width={20} height={20} />
                          </span>
                          <span className="review__name">{e.taskName}</span>
                          <span className="review__meta">
                            {e.required ? <span className="review__must">{vocab.term.required}</span> : null}
                            {vocab.runs(e.points)}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
          <div className="review__foot">
            <button type="button" className="review__cta" onClick={answer} disabled={submit.isPending}>
              {checked.size > 0 ? 'Make it official' : 'Play ball'}
              <small>{sub}</small>
            </button>
            <p className="review__fine">Shown once. Last night’s result is final after this.</p>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

function articled(result: string | null): string {
  return result === 'W' ? 'a W' : result === 'L' ? 'an L' : 'a no-decision';
}
