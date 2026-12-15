import { render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import type { StandingsDto, StandingsRowDto } from '@7gs/contracts';
import { createMockApi } from '../api/mock';
import { CheckoffQueue } from '../api/offlineQueue';
import { createQueryClient } from '../app/queries';
import { AppProviders } from '../app/routes';
import { scoutOpponent, SeriesScreen } from './Series';

function row(name: string, you = false): StandingsRowDto {
  return { you, name, colors: you ? null : ['#000000', '#ffffff'], wins: 10, losses: 5, winPct: 0.667, gamesBack: 1.5, divWins: 4, divLosses: 2, conferenceWins: 7, conferenceLosses: 3, runDiff: 3, mark: null };
}

const standings = {
  seasonId: 's',
  seasonNumber: 1,
  complete: false,
  format: 'classic',
  titles: null,
  league: [],
  conferences: [
    { name: 'North', abbreviation: 'NOC', yours: true, rows: [], divisions: [{ name: 'Central', yours: true, rows: [row('A A'), row('You', true), row('B B')] }, { name: 'East', yours: false, rows: [row('C C'), row('D D')] }] },
    { name: 'East', abbreviation: 'EBC', yours: false, rows: [], divisions: [{ name: 'West', yours: false, rows: [row('E E'), row('F F')] }] },
  ],
} as StandingsDto;

describe('Scouting report', () => {
  it('finds the other team and says which of your records the series counts toward', () => {
    expect(scoutOpponent(standings, 'B B')).toMatchObject({ place: 3, where: 'NOC Central', rival: 'division' });
    expect(scoutOpponent(standings, 'D D')).toMatchObject({ place: 2, where: 'NOC East', rival: 'conference' });
    expect(scoutOpponent(standings, 'E E')).toMatchObject({ place: 1, where: 'EBC West', rival: 'other' });
    expect(scoutOpponent(standings, 'Nobody')).toBeNull();
  });

  it('shows the opponent’s season on the Series page', async () => {
    const { api } = createMockApi({ storage: null, realNow: () => Date.parse('2026-10-02T17:00:00Z'), scenario: 'midseason', fresh: true });
    render(
      <AppProviders api={api} queue={new CheckoffQueue()} queryClient={createQueryClient()}>
        <MemoryRouter initialEntries={['/series']}>
          <Routes>
            <Route path="/series" element={<SeriesScreen />} />
          </Routes>
        </MemoryRouter>
      </AppProviders>,
    );
    const card = (await screen.findByText('Scouting report', {}, { timeout: 3000 })).closest('section')!;
    const series = await api.call('getCurrentSeries');
    expect(within(card).getByRole('heading', { level: 2 })).toHaveTextContent(series!.opponent.name);
    for (const label of ['Their record', 'Their place', 'Their division', 'Their conference']) expect(within(card).getByText(label)).toBeInTheDocument();
    // The demo's week 10 is a playoff series: it counts toward the season record only.
    expect(series!.kind).toBe('playoff');
    expect(within(card).getByText(/^They play in the /)).toHaveTextContent(/count toward your season record, not the standings/);
  });
});
