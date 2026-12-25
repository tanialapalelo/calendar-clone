import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RecurrenceScopeModal } from './RecurrenceScopeModal';

const view = (onCancel = vi.fn(), onConfirm = vi.fn()) =>
  render(
    <RecurrenceScopeModal
      open
      title="Update recurring event"
      onCancel={onCancel}
      onConfirm={onConfirm}
    />,
  );

describe('RecurrenceScopeModal', () => {
  it('is a labelled modal dialog, so assistive tech and the shortcut guard can see it', () => {
    view();
    const dialog = screen.getByRole('dialog', { name: 'Update recurring event' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(screen.getByRole('radiogroup')).toBeTruthy();
  });

  it('confirms the chosen scope', async () => {
    const onConfirm = vi.fn();
    view(vi.fn(), onConfirm);
    const user = userEvent.setup();
    await user.click(screen.getByLabelText('All events'));
    await user.click(screen.getByRole('button', { name: 'OK' }));
    expect(onConfirm).toHaveBeenCalledWith('all');
  });

  it('Escape cancels', () => {
    const onCancel = vi.fn();
    view(onCancel);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
