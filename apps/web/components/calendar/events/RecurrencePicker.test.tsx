import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RecurrencePicker from './RecurrencePicker';

// Wed Dec 23 2026 and Thu Dec 24 2026
const wednesday = new Date(2026, 11, 23, 9, 0);
const thursday = new Date(2026, 11, 24, 9, 0);

describe('RecurrencePicker', () => {
  it('moves a weekly rule to the new weekday when the start date changes', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <RecurrencePicker
        value={{ rrule: 'FREQ=WEEKLY;BYDAY=WE' }}
        onChange={onChange}
        startDate={wednesday}
      />,
    );
    // Nothing to change while the date is the one the rule was made for.
    expect(onChange).not.toHaveBeenCalled();

    rerender(
      <RecurrencePicker
        value={{ rrule: 'FREQ=WEEKLY;BYDAY=WE' }}
        onChange={onChange}
        startDate={thursday}
      />,
    );
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0]![0].rrule).toContain('BYDAY=TH');
  });

  it('leaves the rule of a series alone when one occurrence gets another date', () => {
    const onChange = vi.fn();
    const props = { value: { rrule: 'FREQ=WEEKLY;BYDAY=WE' }, onChange, occurrence: true };
    const { rerender } = render(<RecurrencePicker {...props} startDate={wednesday} />);
    rerender(<RecurrencePicker {...props} startDate={thursday} />);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('moves a monthly rule to the new day of the month', () => {
    const onChange = vi.fn();
    const props = { value: { rrule: 'FREQ=MONTHLY;BYMONTHDAY=23' }, onChange };
    const { rerender } = render(<RecurrencePicker {...props} startDate={wednesday} />);
    expect(onChange).not.toHaveBeenCalled();
    rerender(<RecurrencePicker {...props} startDate={thursday} />);
    expect(onChange.mock.calls[0]![0].rrule).toContain('BYMONTHDAY=24');
  });

  it('leaves a daily rule and "does not repeat" alone when the date changes', () => {
    const onChange = vi.fn();
    const { rerender } = render(
      <RecurrencePicker
        value={{ rrule: 'FREQ=DAILY' }}
        onChange={onChange}
        startDate={wednesday}
      />,
    );
    rerender(
      <RecurrencePicker value={{ rrule: 'FREQ=DAILY' }} onChange={onChange} startDate={thursday} />,
    );
    const none = render(
      <RecurrencePicker value={{ rrule: null }} onChange={onChange} startDate={wednesday} />,
    );
    none.rerender(
      <RecurrencePicker value={{ rrule: null }} onChange={onChange} startDate={thursday} />,
    );
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows an existing monthly rule as "Monthly", not "Custom"', () => {
    const { container } = render(
      <RecurrencePicker
        value={{ rrule: 'FREQ=MONTHLY;BYMONTHDAY=23' }}
        onChange={vi.fn()}
        startDate={wednesday}
      />,
    );
    const select = container.querySelector('select') as HTMLSelectElement;
    expect(select.value).toBe('monthly');
  });
});
