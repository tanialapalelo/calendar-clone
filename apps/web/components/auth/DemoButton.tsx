'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ApiError, apiFetch } from '@/lib/api/client';

/**
 * Starts a private demo account. It is a POST (not a link) so that a crawler
 * or link preview can never create accounts just by fetching a URL.
 */
export function DemoButton({ className }: { className?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function start() {
    setBusy(true);
    setError(null);
    try {
      // The sample events are placed at local hours, so the server needs the zone.
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      await apiFetch('/v1/auth/demo', {
        method: 'POST',
        body: JSON.stringify(timeZone ? { timeZone } : {}),
      });
      router.replace('/');
      router.refresh();
    } catch (err) {
      setBusy(false);
      setError(
        err instanceof ApiError && err.status === 429
          ? 'The demo is busy right now. Please try again in a little while.'
          : 'Could not start the demo. Please try again.',
      );
    }
  }

  return (
    <>
      <button type="button" onClick={() => void start()} disabled={busy} className={className}>
        {busy ? 'Starting demo…' : 'Try demo account'}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-center text-xs text-red-600">
          {error}
        </p>
      )}
    </>
  );
}
