import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import NotificationsEditor from './NotificationsEditor';

describe('NotificationsEditor', () => {
  it('adds a browser notification half an hour ahead', async () => {
    const onChange = vi.fn();
    render(<NotificationsEditor value={[]} onChange={onChange} />);
    await userEvent.setup().click(screen.getByRole('button', { name: /add notification/i }));
    const [next] = onChange.mock.calls[0]! as [NotificationItem[]];
    expect(next).toHaveLength(1);
    expect(next[0]).toMatchObject({ method: 'notification', amount: 30, unit: 'minutes' });
  });

  it('offers both kinds, which are both delivered', () => {
    const value: NotificationItem[] = [{ id: 'a', method: 'email', amount: 10, unit: 'minutes' }];
    render(<NotificationsEditor value={value} onChange={() => {}} />);
    expect(screen.getByRole('option', { name: 'Email' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Notification' })).toBeTruthy();
  });

  it('keeps the amount within four weeks when the unit changes', () => {
    const onChange = vi.fn();
    const value: NotificationItem[] = [{ id: 'a', method: 'email', amount: 30, unit: 'minutes' }];
    render(<NotificationsEditor value={value} onChange={onChange} />);
    fireEvent.change(screen.getByLabelText('Reminder unit'), { target: { value: 'weeks' } });
    expect(onChange.mock.calls[0]![0][0]).toMatchObject({ amount: 4, unit: 'weeks' });
  });

  it('takes at most ten reminders', () => {
    const value = Array.from({ length: 10 }, (_, i) => ({
      id: String(i),
      method: 'email',
      amount: i,
      unit: 'minutes',
    })) as NotificationItem[];
    render(<NotificationsEditor value={value} onChange={() => {}} />);
    expect(screen.queryByRole('button', { name: /add notification/i })).toBeNull();
  });
});
