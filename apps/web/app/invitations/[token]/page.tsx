'use client';

import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useState } from 'react';
import { rsvpByToken } from '@/lib/api/invitations';

export default function InvitationRsvpPage() {
  const params = useParams();
  const search = useSearchParams();
  const router = useRouter();
  const token = String(params?.token ?? '');
  // Older invitation emails link here with ?rsvp=accepted. That only highlights a
  // choice: nothing is recorded until the person clicks, because mail scanners
  // and link previews open links on their own.
  const suggested = search.get('rsvp');

  const [status, setStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle');
  const [message, setMessage] = useState<string | null>(null);

  const doRsvp = useCallback(
    async (choice: 'accepted' | 'declined' | 'tentative') => {
      setStatus('loading');
      setMessage(null);
      try {
        await rsvpByToken(token, choice);
        setStatus('ok');
        setMessage('Thanks, your RSVP has been recorded.');
        setTimeout(() => router.push('/'), 1500);
      } catch (err) {
        console.error('RSVP failed', err);
        setStatus('error');
        setMessage('Unable to record RSVP. The token may be invalid or expired.');
      }
    },
    [token, router],
  );

  return (
    <div className="mx-auto max-w-2xl p-4 text-center">
      <h1 className="mb-4 text-xl font-semibold">Event RSVP</h1>
      {status === 'idle' && (
        <div>
          <p className="mb-4">How would you like to respond?</p>
          <div className="flex justify-center gap-3">
            {(['accepted', 'tentative', 'declined'] as const).map((choice) => (
              <button
                key={choice}
                type="button"
                onClick={() => void doRsvp(choice)}
                className={`rounded-full border px-5 py-2 text-sm font-medium ${
                  suggested === choice
                    ? 'border-[#0B57D0] bg-[#0B57D0] text-white'
                    : 'border-gray-300 text-gray-700 hover:bg-gray-50'
                }`}
              >
                {choice === 'accepted'
                  ? 'Accept'
                  : choice === 'tentative'
                    ? 'Tentative'
                    : 'Decline'}
              </button>
            ))}
          </div>
        </div>
      )}
      {status === 'loading' && <p>Recording your response…</p>}
      {message && <p className="mt-4">{message}</p>}
    </div>
  );
}
