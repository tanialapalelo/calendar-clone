import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import NotificationsEditor from './NotificationsEditor';

describe('NotificationsEditor', () => {
  it('adds an email reminder, the only kind that is delivered', async () => {
    const onChange = vi.fn();
    render(<NotificationsEditor value={[]} onChange={onChange} />);

    await userEvent.setup().click(screen.getByRole('button', { name: /add notification/i }));

    expect(onChange).toHaveBeenCalledTimes(1);
    const [next] = onChange.mock.calls[0]! as [NotificationItem[]];
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ method: 'email', amount: 30, unit: 'minutes' });
  });

  it('does not offer a popup for a new reminder, since none is ever shown', () => {
    const value: NotificationItem[] = [
      { id: 'a', method: 'email', amount: 10, unit: 'minutes', anchor: 'start' },
    ];
    render(<NotificationsEditor value={value} onChange={() => {}} />);

    expect(screen.queryByRole('option', { name: /popup/i })).toBeNull();
    expect(screen.getByRole('option', { name: 'Email' })).toBeTruthy();
  });

  it('still shows a popup reminder an event already has, and says it is not delivered', () => {
    const value: NotificationItem[] = [
      { id: 'b', method: 'notification', amount: 10, unit: 'minutes', anchor: 'start' },
    ];
    render(<NotificationsEditor value={value} onChange={() => {}} />);

    expect(screen.getByRole('option', { name: /popup.*not (sent|delivered)/i })).toBeTruthy();
  });
});
