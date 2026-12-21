import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { HelpButton } from './Help';

describe('HelpButton', () => {
  it('keeps the explainer off the screen until asked, then closes', async () => {
    const user = userEvent.setup();
    render(
      <h2>
        Bench
        <HelpButton title="The bench">
          <p>Bench tasks are on standby.</p>
        </HelpButton>
      </h2>,
    );
    expect(screen.queryByText('Bench tasks are on standby.')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'About: The bench' }));
    expect(screen.getByText('Bench tasks are on standby.')).toBeTruthy();
    await user.click(screen.getByRole('button', { name: 'Got it' }));
    expect(screen.queryByText('Bench tasks are on standby.')).toBeNull();
  });
});
