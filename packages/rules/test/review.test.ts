import { describe, expect, it } from 'vitest';
import { needsReview, reviewCheckoffAt, reviewableEntries, type ReviewGame } from '../src';

const tz = 'America/Chicago';
const base: ReviewGame = {
  playedDate: '2026-12-09',
  status: 'final',
  result: 'L',
  resultDetail: 'short',
  reviewedAt: null,
  entries: [
    { role: 'lineup', completed: true },
    { role: 'lineup', completed: false },
    { role: 'bench', completed: false },
  ],
};

describe("Scorer's review", () => {
  it('offers last night’s final game with lineup tasks left unchecked', () => {
    expect(needsReview(base, '2026-12-10')).toBe(true);
    expect(reviewableEntries(base.entries)).toHaveLength(1);
    // A W with something left unchecked still asks: the runs and the streaks can change.
    expect(needsReview({ ...base, result: 'W', resultDetail: 'clean' }, '2026-12-10')).toBe(true);
  });

  it('is offered once, only the next day, and only with something to check', () => {
    expect(needsReview({ ...base, reviewedAt: new Date() }, '2026-12-10')).toBe(false);
    expect(needsReview(base, '2026-12-11')).toBe(false);
    expect(needsReview(base, '2026-12-09')).toBe(false);
    expect(needsReview({ ...base, entries: [{ role: 'lineup', completed: true }, { role: 'bench', completed: false }] }, '2026-12-10')).toBe(false);
  });

  it('skips games that aren’t final and no-decisions', () => {
    expect(needsReview({ ...base, status: 'live', result: null, resultDetail: null }, '2026-12-10')).toBe(false);
    expect(needsReview({ ...base, result: null, resultDetail: 'suspended' }, '2026-12-10')).toBe(false);
  });

  it('counts a reviewed check-off at the last second of the game’s day', () => {
    expect(reviewCheckoffAt('2026-12-09', tz).toISOString()).toBe('2026-12-10T05:59:59.000Z');
  });
});
