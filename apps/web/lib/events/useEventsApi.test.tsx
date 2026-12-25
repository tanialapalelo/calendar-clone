import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api/client';

const listEvents = vi.fn();
vi.mock('@/lib/api/events', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/events')>()),
  listEvents: (...a: unknown[]) => listEvents(...a),
}));
// One stable object, like the real hook's state: a new one each render would
// make the events hook refetch forever.
const signedIn = { status: 'authenticated', user: { email: 'me@example.com' } };
vi.mock('@/lib/auth/useCurrentUser', () => ({ useCurrentUser: () => signedIn }));

import { useEventsApi } from './useEventsApi';

const range = { from: new Date('2026-12-01'), to: new Date('2027-01-01') };

describe('useEventsApi load errors', () => {
  beforeEach(() => {
    listEvents.mockReset();
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  it('reports a failed load instead of silently showing an empty calendar', async () => {
    listEvents.mockRejectedValue(new ApiError(500, 'boom'));
    const { result } = renderHook(() => useEventsApi(range));

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.loadFailed).toBe(true);
    expect(result.current.unauthorized).toBe(false);
  });

  it('clears the error when a retry works', async () => {
    listEvents.mockRejectedValueOnce(new ApiError(500, 'boom')).mockResolvedValue([]);
    const { result } = renderHook(() => useEventsApi(range));
    await waitFor(() => expect(result.current.loadFailed).toBe(true));

    await act(async () => {
      await result.current.refresh();
    });
    expect(result.current.loadFailed).toBe(false);
  });

  it('treats an expired session as unauthorized, not as a load failure', async () => {
    listEvents.mockRejectedValue(new ApiError(401, 'Unauthorized'));
    const { result } = renderHook(() => useEventsApi(range));

    await waitFor(() => expect(result.current.unauthorized).toBe(true));
    expect(result.current.loadFailed).toBe(false);
  });

  it('shows the period on screen after an undo made in another one', async () => {
    listEvents.mockResolvedValue([]);
    const next = { from: new Date('2027-01-01'), to: new Date('2027-02-01') };
    const { result, rerender } = renderHook((r) => useEventsApi(r), { initialProps: range });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const undoFromBefore = result.current.mutate;
    rerender(next);
    await waitFor(() => expect(listEvents).toHaveBeenLastCalledWith(next));
    await act(async () => {
      await undoFromBefore(async () => null);
    });
    expect(listEvents).toHaveBeenLastCalledWith(next);
  });
});
