// 2.0 playoff words and labels (GAME_DESIGN §8a): round names per sport, seeds, and what
// a week of the season is called.

import type { SeriesDto, SeriesSummaryDto } from '@7gs/contracts';
import { EXHIBITION, ROUND_NAMES, type PlayoffRound } from '@7gs/rules';
import { activeTheme, vocab } from '../vocab';

type SeriesLike = Pick<SeriesDto, 'number' | 'kind' | 'round' | 'yourSeed' | 'opponentSeed'>;

/** "Conference Semifinals", or the top bar's "Conf. Semifinals". */
export function roundName(round: PlayoffRound, form: 'full' | 'short' = 'full'): string {
  return ROUND_NAMES[activeTheme()][round][form];
}

/** A seed as the bracket prints it: "(1)". */
export function seedTag(seed: number | null): string {
  return seed === null ? '' : `(${seed})`;
}

/** Weeks 10–12 of a 2.0 season: a playoff round, an Exhibition, or not decided yet. */
export function isPostseason(s: Pick<SeriesDto, 'kind'> | null | undefined): boolean {
  return s?.kind === 'playoff' || s?.kind === 'exhibition' || s?.kind === 'undecided';
}

/** An opponent still to be decided ("To Be Determined"). */
export function isUndecided(s: Pick<SeriesDto, 'kind'> | null | undefined): boolean {
  return s?.kind === 'undecided';
}

/** What the week is called: "Series 4", "Conference Semifinals", "Exhibition", "Playoffs". */
export function weekName(s: SeriesLike, form: 'full' | 'short' = 'full'): string {
  if (s.kind === 'playoff' && s.round) return roundName(s.round, form);
  if (s.kind === 'exhibition') return EXHIBITION;
  if (s.kind === 'undecided') return 'Postseason';
  return vocab.seriesName(s.number);
}

/** "(1) vs (4)": your seed first. Empty outside a playoff series. */
export function seedsLine(s: SeriesLike): string {
  return s.kind === 'playoff' && s.yourSeed !== null && s.opponentSeed !== null ? `${seedTag(s.yourSeed)} vs ${seedTag(s.opponentSeed)}` : '';
}

/** A history row's label: "Series 4", or "Wk 10 · Conference Semifinals". */
export function historyWeekName(s: SeriesSummaryDto): string {
  return s.kind === 'regular' ? vocab.seriesName(s.number) : `${vocab.seriesName(s.number)} · ${weekName(s)}`;
}
