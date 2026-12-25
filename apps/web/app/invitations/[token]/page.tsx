'use client';

import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { primaryButton, quietButton } from '@/components/ui/Dialog';
import { ApiError } from '@/lib/api/client';
import { getInvitation, type Invitation, rsvpByToken } from '@/lib/api/invitations';
import { formatWhen } from '@/lib/events/format-when';
import { describeRule } from '@/lib/events/recurrence-rule';

const CHOICES = [
  ['accepted', 'Yes'],
  ['tentative', 'Maybe'],
  ['declined', 'No'],
] as const;
type Choice = (typeof CHOICES)[number][0];

const SAID: Record<Choice, string> = {
  accepted: 'You said you are going.',
  tentative: 'You said you may go.',
  declined: 'You said you are not going.',
};

export default function InvitationRsvpPage() {
  const params = useParams();
  const search = useSearchParams();
  const token = String(params?.token ?? '');
  // Older invitation emails link here with ?rsvp=accepted. That only highlights a
  // choice: nothing is recorded until the person clicks, because mail scanners
  // and link previews open links on their own.
  const suggested = search.get('rsvp');

  const [invitation, setInvitation] = useState<Invitation | 'missing' | 'failed' | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    getInvitation(token)
      .then((i) => current && setInvitation(i))
      .catch((err: unknown) => {
        if (!current) return;
        const gone = err instanceof ApiError && err.status >= 400 && err.status < 500;
        setInvitation(gone ? 'missing' : 'failed');
      });
    return () => {
      current = false;
    };
  }, [token]);

  const frame = (children: React.ReactNode) => (
    <main className="flex min-h-dvh items-start justify-center bg-[var(--bg-app)] px-3 py-6 text-[var(--gcal-text)] sm:items-center">
      <div className="w-full max-w-lg rounded-2xl border border-[var(--gcal-border)] bg-[var(--bg-surface)] p-5 sm:p-8">
        {children}
      </div>
    </main>
  );

  if (!invitation) return frame(<p role="status">Loading…</p>);
  if (invitation === 'missing')
    return frame(<p>This invitation is no longer valid. The event may have been cancelled.</p>);
  if (invitation === 'failed')
    return frame(<p role="alert">The invitation could not be loaded. Please try again.</p>);

  const answer = async (rsvp: Choice) => {
    setSaving(true);
    setMessage(null);
    try {
      await rsvpByToken(token, rsvp);
      setInvitation({ ...invitation, rsvp });
      setMessage('Your answer was sent.');
    } catch {
      setMessage('Your answer could not be saved. Please try again.');
    } finally {
      setSaving(false);
    }
  };

  const given = CHOICES.find(([c]) => c === invitation.rsvp)?.[0];
  const marked = given ?? suggested;
  const rule = describeRule(invitation.recurrenceRule);
  const when = formatWhen(
    {
      start: invitation.startAt,
      end: invitation.endAt,
      allDay: invitation.allDay,
      startDate: invitation.startDate ?? undefined,
      endDate: invitation.endDate ?? undefined,
    },
    '12h',
  );

  return frame(
    <>
      <p className="text-sm text-[var(--gcal-text-muted)]">{invitation.organizer} invited you to</p>
      <h1 className="text-2xl break-words">{invitation.title}</h1>
      <p className="mt-3">{when}</p>
      {rule && <p className="text-sm text-[var(--gcal-text-muted)]">{rule}</p>}
      {invitation.location && <p className="mt-2 break-words">{invitation.location}</p>}
      {invitation.description && (
        <p className="mt-3 text-sm break-words whitespace-pre-line">{invitation.description}</p>
      )}

      <div className="mt-6 border-t border-[var(--gcal-border)] pt-5">
        <p className="mb-3">{given ? SAID[given] : 'Are you going?'}</p>
        <div className="flex gap-2">
          {CHOICES.map(([choice, label]) => (
            <button
              key={choice}
              type="button"
              disabled={saving}
              aria-pressed={given === choice}
              onClick={() => void answer(choice)}
              className={
                marked === choice
                  ? primaryButton
                  : `border border-[var(--gcal-border)] ${quietButton}`
              }
            >
              {label}
            </button>
          ))}
        </div>
        {message && (
          <p role="status" className="mt-3 text-sm">
            {message}
          </p>
        )}
        <Link
          href="/"
          className="mt-5 inline-block text-sm text-[#0B57D0] underline dark:text-blue-300"
        >
          Open the calendar
        </Link>
      </div>
    </>,
  );
}
