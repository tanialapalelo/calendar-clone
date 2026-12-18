import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/client';

const replace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace }),
  useParams: () => ({ id: 'missing-id' }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/ui/Toast', () => ({ useToast: () => ({ showToast: vi.fn() }) }));

const getEvent = vi.fn();
vi.mock('@/lib/api/events', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/events')>()),
  getEvent: (...a: unknown[]) => getEvent(...a),
}));

import EditEventPage from './page';

describe('EditEventPage', () => {
  beforeEach(() => {
    getEvent.mockReset();
    replace.mockClear();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('says the event is gone, with a way back, instead of loading forever', async () => {
    getEvent.mockRejectedValue(new ApiError(404, 'Event not found'));
    render(<EditEventPage />);

    expect(await screen.findByText(/could not find that event/i)).toBeTruthy();
    expect(screen.queryByText(/loading event/i)).toBeNull();
    expect(screen.getByRole('link', { name: /back to calendar/i }).getAttribute('href')).toBe('/');
  });

  it('says so when the event cannot be loaded for another reason', async () => {
    getEvent.mockRejectedValue(new ApiError(500, 'boom'));
    render(<EditEventPage />);
    expect(await screen.findByText(/could not load that event/i)).toBeTruthy();
  });

  it('sends a signed-out visitor to the login page', async () => {
    getEvent.mockRejectedValue(new ApiError(401, 'Unauthorized'));
    render(<EditEventPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/login'));
  });
});
