/**
 * A half-filled event handed from the compact "create" dialog to the full-page
 * form ("More options"). It goes through sessionStorage, not the URL: a title
 * in a query string ends up in browser history and server logs.
 */
export type EventDraft = {
  title: string;
  /** As in the form's inputs: "yyyy-MM-ddTHH:mm", or "yyyy-MM-dd" for all-day. */
  start: string;
  end: string;
  allDay: boolean;
  guests: Array<string | { email: string; permissions?: string[] }>;
  location: string;
  calendarId?: string;
  /** Set when an event is duplicated. */
  description?: string;
  recurrence?: string | null;
  ownColor?: string | null;
  notifications?: NotificationItem[];
  addMeeting?: boolean;
  isTask?: boolean;
};

const KEY = 'calclone:event-draft';
/** A draft is for the very next page; one older than this is stale. */
const MAX_AGE_MS = 2 * 60_000;

export function saveEventDraft(draft: EventDraft): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ at: Date.now(), draft }));
  } catch {
    // Storage can be unavailable (private mode, quota). The form just starts empty.
  }
}

function isDraft(v: unknown): v is EventDraft {
  if (!v || typeof v !== 'object') return false;
  const d = v as Record<string, unknown>;
  return (
    typeof d.title === 'string' &&
    typeof d.start === 'string' &&
    typeof d.end === 'string' &&
    typeof d.allDay === 'boolean' &&
    typeof d.location === 'string' &&
    Array.isArray(d.guests)
  );
}

/** Reads the draft without removing it, so a double render or effect sees the same one. */
export function peekEventDraft(): EventDraft | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { at?: unknown; draft?: unknown };
    if (typeof parsed.at !== 'number' || Date.now() - parsed.at > MAX_AGE_MS) return null;
    return isDraft(parsed.draft) ? parsed.draft : null;
  } catch {
    return null;
  }
}

export function clearEventDraft(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}
