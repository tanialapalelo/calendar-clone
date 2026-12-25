import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

import { Sidebar } from './Sidebar';

const props = { selectedDate: new Date(2026, 11, 19), onPickDate: vi.fn(), onCreate: vi.fn() };

describe('Sidebar "New calendar" dialog', () => {
  it('is a labelled modal dialog that Escape closes', async () => {
    render(<Sidebar {...props} />);
    await userEvent.setup().click(screen.getByRole('button', { name: /add calendar/i }));

    const dialog = screen.getByRole('dialog', { name: 'New calendar' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
