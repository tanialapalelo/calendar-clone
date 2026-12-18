import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { TaskForm } from './TaskForm';
import { AppointmentForm } from './AppointmentForm';

// The bug these guard against only shows east of UTC, where local midnight is
// the previous day in UTC.
const savedTz = process.env.TZ;
beforeAll(() => {
  process.env.TZ = 'Asia/Jakarta';
});
afterAll(() => {
  if (savedTz === undefined) delete process.env.TZ;
  else process.env.TZ = savedTz;
});

// 3 PM on Dec 19 in Jakarta (UTC+7), which is 08:00 UTC the same day.
const initialDate = () => new Date('2026-12-19T15:00:00+07:00');

describe.each([
  ['TaskForm', TaskForm],
  ['AppointmentForm', AppointmentForm],
])('%s all-day', (_name, Form) => {
  it('saves the day that was shown, not the day before', async () => {
    const onCreate = vi.fn();
    render(<Form initialDate={initialDate()} onClose={() => {}} onCreate={onCreate} />);

    await userEvent.setup().click(screen.getByRole('button', { name: 'Add' }));

    expect(onCreate).toHaveBeenCalledTimes(1);
    const [evt] = onCreate.mock.calls[0]! as [CalendarEvent];
    expect(evt.allDay).toBe(true);
    expect(evt.startDate).toBe('2026-12-19');
    // One day long: the end is exclusive.
    expect(evt.endDate).toBe('2026-12-20');
    expect(evt.start).toBe('2026-12-19T00:00:00.000Z');
    expect(evt.end).toBe('2026-12-20T00:00:00.000Z');
  });
});
