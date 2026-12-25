'use client';

import { XIcon } from 'lucide-react';
import { useState } from 'react';
import { inputClass } from './WhenFields';

export type Guest = { email: string; permissions?: string[]; rsvp?: string; name?: string | null };

export const GUEST_PERMISSIONS = [
  { id: 'modify', label: 'Modify event' },
  { id: 'invite', label: 'Invite others' },
  { id: 'seeGuests', label: 'See guest list' },
] as const;
export const DEFAULT_PERMISSIONS = ['invite', 'seeGuests'];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ANSWERS: Record<string, string> = {
  accepted: 'Going',
  declined: 'Not going',
  tentative: 'Maybe',
  needsAction: 'No answer yet',
};
export const answerLabel = (rsvp?: string) => ANSWERS[rsvp ?? 'needsAction'] ?? 'No answer yet';

/** Splits what was typed or pasted: one address, or a whole list. */
export function parseEmails(text: string): { emails: string[]; bad: string[] } {
  const parts = text
    .split(/[\s,;]+/)
    .map((p) => p.replace(/^<|>$/g, '').trim().toLowerCase())
    .filter(Boolean);
  return { emails: parts.filter((p) => EMAIL.test(p)), bad: parts.filter((p) => !EMAIL.test(p)) };
}

/** The guests with the typed addresses added once each. */
export function addGuests(guests: Guest[], emails: string[]): Guest[] {
  const have = new Set(guests.map((g) => g.email));
  const fresh = [...new Set(emails)].filter((e) => !have.has(e));
  return [...guests, ...fresh.map((email) => ({ email }))];
}

export function GuestsField(props: {
  guests: Guest[];
  onChange: (guests: Guest[]) => void;
  /** Text typed but not added yet, so saving does not silently drop it. */
  pending: string;
  onPending: (text: string) => void;
  /** False for a guest who may add people but not take them off. */
  canRemove?: (g: Guest) => boolean;
}) {
  const { guests, onChange, pending, onPending, canRemove } = props;
  const [error, setError] = useState<string | null>(null);

  const add = () => {
    const { emails, bad } = parseEmails(pending);
    onChange(addGuests(guests, emails));
    onPending(bad.join(' '));
    setError(bad.length > 0 ? 'Enter a valid email address (e.g. name@example.com)' : null);
  };

  return (
    <div>
      <div className="flex gap-2">
        <input
          type="text"
          inputMode="email"
          autoComplete="off"
          aria-label="Add guests"
          placeholder="Add guests by email"
          className={`${inputClass} min-w-0 flex-1`}
          value={pending}
          onChange={(e) => {
            onPending(e.target.value);
            setError(null);
          }}
          onKeyDown={(e) => {
            if (!['Enter', ','].includes(e.key)) return;
            e.preventDefault();
            add();
          }}
        />
        {pending.trim() && (
          <button
            type="button"
            onClick={add}
            className="rounded-full px-3 text-sm font-medium text-[#0B57D0] hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-gray-700"
          >
            Add
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-1 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      {guests.length > 0 && (
        <ul className="mt-2">
          {guests.map((g) => (
            <li key={g.email} className="flex items-center gap-2 py-1">
              <span
                aria-hidden="true"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#0B57D0] text-xs font-medium text-white"
              >
                {(g.name ?? g.email).charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1 text-sm">
                <span className="block truncate text-[var(--gcal-text)]">{g.name ?? g.email}</span>
                {g.rsvp && (
                  <span className="block text-xs text-[var(--gcal-text-muted)]">
                    {answerLabel(g.rsvp)}
                  </span>
                )}
              </span>
              {(canRemove?.(g) ?? true) && (
                <button
                  type="button"
                  aria-label={`Remove ${g.email}`}
                  onClick={() => onChange(guests.filter((x) => x.email !== g.email))}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--gcal-text-muted)] hover:bg-[var(--gcal-bg-hover)]"
                >
                  <XIcon size={16} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
