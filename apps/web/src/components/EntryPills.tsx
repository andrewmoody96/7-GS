import type { LineupEntryDto } from '@7gs/contracts';
import { vocab } from '../vocab';

interface EntryPillsProps {
  entry: Pick<LineupEntryDto, 'required' | 'pinchHitAt' | 'carriedOver' | 'role'> & { checkedInReview?: boolean };
  /** The roster task is a one-off (entries don't carry the task's kind). */
  oneOff?: boolean;
  /** The task was deleted; it stays in this week's lineups and still counts. */
  leaving?: boolean;
}

/** Must-hit, pinch hitter (PH), added-late, carried-over, Scorer's review and one-off badges for a lineup entry. */
export function EntryPills({ entry, oneOff, leaving }: EntryPillsProps) {
  return (
    <>
      {entry.required && entry.role === 'lineup' ? <span className="pill pill--must">{vocab.term.required}</span> : null}
      {entry.pinchHitAt && !entry.required ? (
        // Added after the week started as a regular task: it raised runs to win, but isn't a pinch hitter.
        <span className="pill pill--ph">{vocab.terms.addedLate}</span>
      ) : entry.pinchHitAt ? (
        <span className="pill pill--ph" title={vocab.terms.pinchHitter}>
          <span aria-hidden="true">{vocab.terms.pinchHitterShort}</span>
          <span className="sr-only">{vocab.terms.pinchHitter}</span>
        </span>
      ) : null}
      {entry.carriedOver ? <span className="pill pill--carried">{vocab.terms.carriedOver}</span> : null}
      {entry.checkedInReview ? (
        <span className="pill pill--soft" title="Checked off the next morning, in the Scorer’s review">
          Scorer’s review
        </span>
      ) : null}
      {oneOff ? <span className="pill pill--oneoff">{vocab.taskKind.one_off}</span> : null}
      {leaving ? <span className="pill pill--leaving" title="Deleted. Still counts this week.">Leaving</span> : null}
    </>
  );
}
