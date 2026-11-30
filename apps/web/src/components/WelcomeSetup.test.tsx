import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { createMockApi } from '../api/mock';
import { CheckoffQueue } from '../api/offlineQueue';
import { createQueryClient } from '../app/queries';
import { AppProviders, AppRoutes } from '../app/routes';
import { getThemePref, setThemePref } from '../app/theme';

function renderApp(path: string) {
  window.localStorage.clear();
  setThemePref('system');
  const { api } = createMockApi({ storage: null, realNow: () => Date.parse('2026-10-02T17:00:00Z'), scenario: 'preseason', fresh: true });
  render(
    <AppProviders api={api} queue={new CheckoffQueue()} queryClient={createQueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </AppProviders>,
  );
}

describe('welcome setup on first sign-in', () => {
  it('asks for the sport, then the look in that sport’s words, then opens the How it works guide', async () => {
    const user = userEvent.setup();
    renderApp('/?welcome=start');
    const sport = await screen.findByRole('dialog', { name: 'Pick your sport' });
    await user.click(within(sport).getByRole('button', { name: 'Basketball' }));

    // Picking a sport redraws the app in its words; the setup carries on to the look.
    const look = await screen.findByRole('dialog', { name: 'Pick your look' });
    await user.click(within(look).getByRole('radio', { name: /Primetime/ }));
    expect(getThemePref()).toBe('dark');
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.dataset.sport).toBe('basketball');
    await user.click(within(look).getByRole('button', { name: 'Done' }));

    // Then the guided setup: team, tasks, week, start.
    expect(await screen.findByRole('heading', { name: 'Your team' })).toBeInTheDocument();
    const name = screen.getByLabelText('Team name');
    await user.clear(name);
    await user.type(name, 'Cornland Cornbears');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    expect(await screen.findByRole('heading', { name: 'Your tasks' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: '+ Meditate' }));
    expect(await screen.findByText('Meditate')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Next: plan the week/ }));

    expect(await screen.findByRole('heading', { name: 'Your week' })).toBeInTheDocument();
    // A new task starts on every day. A tap makes Sunday a must-hit, another takes it off.
    const sunday = () => screen.getByRole('button', { name: /^Meditate on Sun:/ });
    expect(sunday()).toHaveAccessibleName('Meditate on Sun: in the lineup');
    await user.click(sunday());
    expect(sunday()).toHaveAccessibleName('Meditate on Sun: must-make');
    await user.click(sunday());
    expect(sunday()).toHaveAccessibleName('Meditate on Sun: off');
    await user.click(screen.getByRole('button', { name: 'Save my week' }));

    // Before the season starts, the win goal is open: the suggestion is ready to take.
    expect(await screen.findByRole('heading', { name: /^Your .*goal$/i })).toBeInTheDocument();
    await user.click(await screen.findByRole('button', { name: 'Set my goal' }));

    expect(await screen.findByRole('heading', { name: 'When to start' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Let’s play' }));

    expect(await screen.findByRole('dialog', { name: 'How it works' })).toBeInTheDocument();
    expect(screen.getByText(/A task list you play like a basketball season/)).toBeInTheDocument();
  });

  it('stays out of the way for a returning account', async () => {
    renderApp('/');
    expect(await screen.findByRole('dialog', { name: 'How it works' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Pick your look' })).toBeNull();
  });

  it('shows the guided setup once to an account that hasn’t had it, then never again', async () => {
    window.localStorage.clear();
    const user = userEvent.setup();
    const { api } = createMockApi({ storage: null, realNow: () => Date.parse('2026-10-02T17:00:00Z'), scenario: 'preseason', fresh: true });
    // A fresh account (as everyone is when this version first loads).
    const link = await api.call('requestMagicLink', { body: { email: 'returning@example.com' } });
    await api.call('verifyMagicLink', { body: { token: link.devToken!, timezone: 'America/Chicago' } });
    expect((await api.call('getMe')).setupDone).toBe(false);

    const show = () =>
      render(
        <AppProviders api={api} queue={new CheckoffQueue()} queryClient={createQueryClient()}>
          <MemoryRouter initialEntries={['/']}>
            <AppRoutes />
          </MemoryRouter>
        </AppProviders>,
      );
    const first = show();
    expect(await screen.findByRole('heading', { name: 'Your team' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'I’ll finish this later' }));
    expect(await screen.findByRole('dialog', { name: 'How it works' })).toBeInTheDocument();
    expect((await api.call('getMe')).setupDone).toBe(true);
    first.unmount();

    show();
    expect(await screen.findByRole('dialog', { name: 'How it works' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Your team' })).toBeNull();
  });

  it('goes home after the last step, even before the server has answered (no second run-through)', async () => {
    window.localStorage.clear();
    const user = userEvent.setup();
    // A real network: every call takes a moment.
    const { api } = createMockApi({ storage: null, realNow: () => Date.parse('2026-10-02T17:00:00Z'), scenario: 'preseason', fresh: true, latencyMs: 150 });
    const link = await api.call('requestMagicLink', { body: { email: 'slow@example.com' } });
    await api.call('verifyMagicLink', { body: { token: link.devToken!, timezone: 'America/Chicago' } });
    render(
      <AppProviders api={api} queue={new CheckoffQueue()} queryClient={createQueryClient()}>
        <MemoryRouter initialEntries={['/']}>
          <AppRoutes />
        </MemoryRouter>
      </AppProviders>,
    );
    expect(await screen.findByRole('heading', { name: 'Your team' }, { timeout: 3000 })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'I’ll finish this later' }));
    expect(await screen.findByRole('dialog', { name: 'How it works' }, { timeout: 3000 })).toBeInTheDocument();
    // Wait out the save: the setup must not come back.
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(screen.queryByRole('heading', { name: 'Your team' })).toBeNull();
    expect((await api.call('getMe')).setupDone).toBe(true);
  });
});

