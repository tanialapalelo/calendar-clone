import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { CreateEventModal } from './CreateEventModal';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const open = (slot: object = {}) => {
  const onCreate = vi.fn<(ev: CalendarEvent) => Promise<boolean>>(async () => true);
  const onClose = vi.fn();
  render(
    <CreateEventModal
      slot={{ start: new Date(2026, 11, 22, 15), ...slot }}
      onClose={onClose}
      onCreate={onCreate}
    />,
  );
  return { onCreate, onClose, user: userEvent.setup() };
};

describe('CreateEventModal', () => {
  it('keeps what was typed when switching between event and task', async () => {
    const { onCreate, user } = open();
    await user.type(screen.getByRole('textbox', { name: 'Title' }), 'Call Bob');
    await user.click(screen.getByRole('tab', { name: 'Task' }));
    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveValue('Call Bob');
    await user.type(screen.getByRole('textbox', { name: 'Description' }), 'Bob <bob@example.com>');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    const [task] = onCreate.mock.calls[0]!;
    // A task is short, whatever length an event would have had.
    expect(new Date(task.end).getTime() - new Date(task.start).getTime()).toBe(30 * 60_000);
    // What looks like a tag is what was typed.
    expect(task.description).toBe('<div>Bob &lt;bob@example.com&gt;</div>');
  });

  it('can save an all-day event after its date was emptied and typed again', async () => {
    const { onCreate, user } = open({ allDay: true });
    const day = screen.getAllByLabelText('Start date')[0]!;
    fireEvent.change(day, { target: { value: '' } });
    fireEvent.change(day, { target: { value: '2026-12-22' } });
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(onCreate.mock.calls[0]![0]).toMatchObject({ allDay: true, startDate: '2026-12-22' });
  });

  it('only closes the location suggestions on Escape', async () => {
    vi.mocked(fetch).mockImplementation((url) =>
      String(url).includes('/search?')
        ? Promise.resolve(new Response('[{"place_id":1,"display_name":"Jakarta"}]'))
        : new Promise(() => {}),
    );
    const { onClose, user } = open();
    await user.type(screen.getByPlaceholderText('Add location'), 'Jak');
    await screen.findByText('Jakarta', undefined, { timeout: 3000 });
    await user.keyboard('{Escape}');
    expect(screen.queryByText('Jakarta')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    vi.mocked(fetch).mockImplementation(() => new Promise(() => {}));
  });
});
