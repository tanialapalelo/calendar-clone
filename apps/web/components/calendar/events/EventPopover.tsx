'use client';

import {
  AlignLeftIcon,
  BellIcon,
  CalendarIcon,
  CopyIcon,
  LockIcon,
  type LucideIcon,
  MapPinIcon,
  PencilIcon,
  Trash2Icon,
  UsersIcon,
  VideoIcon,
  XIcon,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { type CSSProperties, useMemo, useRef } from 'react';
import { answerLabel } from '@/components/calendar/events/fields/GuestsField';
import { primaryButton, quietButton } from '@/components/ui/Dialog';
import { useCalendarsApi } from '@/lib/calendars/useCalendarsApi';
import { describeReminder, formatWhen } from '@/lib/events/format-when';
import { describeRule } from '@/lib/events/recurrence-rule';
import { descriptionHtml } from '@/lib/events/sanitize-html';
import { useModalA11y } from '@/lib/hooks/useModalA11y';
import { useSettings } from '@/lib/settings/useSettings';

export type Answer = 'accepted' | 'declined' | 'tentative';
const ANSWERS: [Answer, string][] = [
  ['accepted', 'Yes'],
  ['declined', 'No'],
  ['tentative', 'Maybe'],
];

type Props = {
  open: boolean;
  anchorRect: DOMRect | null;
  event: CalendarEvent | null;
  onClose: () => void;
  onDelete: (event: CalendarEvent) => void;
  onRsvp?: (event: CalendarEvent, answer: Answer) => void;
  onToggleDone?: (event: CalendarEvent) => void;
  onDuplicate?: (event: CalendarEvent) => void;
  onInvite?: (event: CalendarEvent) => void;
};

const WIDTH = 400;

/** Beside the event where there is room; a sheet at the bottom on a phone. */
function placement(anchor: DOMRect): CSSProperties {
  const [vw, vh] = [window.innerWidth, window.innerHeight];
  if (vw < 520) return { left: 8, right: 8, bottom: 8, maxHeight: '75dvh' };
  const right = anchor.right + 8;
  const left = right + WIDTH <= vw - 8 ? right : anchor.left - 8 - WIDTH;
  const top = Math.max(8, Math.min(anchor.top, vh - 440));
  return {
    left: Math.max(8, Math.min(left, vw - WIDTH - 8)),
    top,
    width: WIDTH,
    maxHeight: vh - top - 8,
  };
}

export function editPath(ev: CalendarEvent): string {
  if (ev.isRecurringInstance && ev.recurringEventId && ev.originalStartAt)
    return `/events/edit/${encodeURIComponent(ev.recurringEventId)}?occ=${encodeURIComponent(ev.originalStartAt)}`;
  return `/events/edit/${encodeURIComponent(ev.id)}`;
}

function Row({ Icon, children }: { Icon: LucideIcon; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-4 py-1.5 text-sm">
      <Icon size={18} className="mt-px shrink-0 text-[var(--gcal-text-muted)]" aria-hidden="true" />
      <div className="min-w-0 flex-1 break-words">{children}</div>
    </div>
  );
}

function IconButton(props: { label: string; Icon: LucideIcon; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      onClick={props.onClick}
      className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--gcal-text-muted)] hover:bg-[var(--gcal-bg-hover)]"
    >
      <props.Icon size={18} aria-hidden="true" />
    </button>
  );
}

export function EventPopover(props: Props) {
  const { open, anchorRect, event, onClose, onDelete } = props;
  const { onRsvp, onToggleDone, onDuplicate, onInvite } = props;
  const ref = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { calendars } = useCalendarsApi();
  const { timeFormat } = useSettings().settings;
  const shown = open && !!event && !!anchorRect;
  useModalA11y({ open: shown, onClose, containerRef: ref, lockScroll: false });
  const style = useMemo(() => (anchorRect ? placement(anchorRect) : undefined), [anchorRect]);

  if (!shown) return null;

  const isGuest = event.access === 'guest';
  const canEdit = event.canEdit !== false;
  const guests = (event.attendees ?? []).filter((a) => a.email !== event.organizer?.email);
  const rule = describeRule(event.recurrence, event.timeZone);
  const calendar = calendars.find((c) => c.id === event.calendarId);
  const kind = event.isTask ? 'task' : 'event';
  const answered = guests.filter((g) => g.rsvp === 'accepted').length;

  return (
    <div
      className="fixed inset-0 z-[60]"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={event.title}
        style={style}
        className="fixed flex flex-col rounded-2xl border border-[var(--gcal-border)] bg-[var(--bg-surface)] text-[var(--gcal-text)] shadow-xl"
      >
        <div className="flex justify-end gap-0.5 px-2 pt-2">
          {canEdit && (
            <IconButton
              label={`Edit ${kind}`}
              Icon={PencilIcon}
              onClick={() => router.push(editPath(event))}
            />
          )}
          {onDuplicate && event.access !== 'freeBusy' && (
            <IconButton label="Duplicate" Icon={CopyIcon} onClick={() => onDuplicate(event)} />
          )}
          {(canEdit || isGuest) && (
            <IconButton
              label={isGuest ? 'Remove from my calendar' : `Delete ${kind}`}
              Icon={Trash2Icon}
              onClick={() => onDelete(event)}
            />
          )}
          <IconButton label="Close" Icon={XIcon} onClick={onClose} />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">
          <div className="flex items-start gap-4 pb-2">
            <span
              aria-hidden="true"
              className="mt-2 ml-0.5 h-3.5 w-3.5 shrink-0 rounded-sm"
              style={{ background: event.color }}
            />
            <div className="min-w-0 flex-1">
              <div
                className={`text-xl leading-7 break-words ${event.completedAt ? 'line-through' : ''}`}
              >
                {event.title}
              </div>
              <div className="mt-0.5 text-sm">{formatWhen(event, timeFormat)}</div>
              {rule && <div className="text-sm text-[var(--gcal-text-muted)]">{rule}</div>}
            </div>
          </div>

          {event.meetingUrl && (
            <Row Icon={VideoIcon}>
              <a
                href={event.meetingUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={`inline-block ${primaryButton}`}
              >
                Join meeting
              </a>
            </Row>
          )}
          {event.location && (
            <Row Icon={MapPinIcon}>
              <a
                href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(event.location)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:underline"
              >
                {event.location}
              </a>
            </Row>
          )}
          {guests.length > 0 && (
            <Row Icon={UsersIcon}>
              <div>{guests.length === 1 ? '1 guest' : `${guests.length} guests`}</div>
              <div className="text-xs text-[var(--gcal-text-muted)]">{answered} going</div>
              <ul className="mt-1.5 max-h-40 space-y-1 overflow-y-auto">
                {event.organizer && (
                  <li>
                    <span className="block truncate">
                      {event.organizer.name ?? event.organizer.email}
                    </span>
                    <span className="block text-xs text-[var(--gcal-text-muted)]">Organizer</span>
                  </li>
                )}
                {guests.map((g) => (
                  <li key={g.email}>
                    <span className="block truncate">{g.name ?? g.email}</span>
                    <span className="block text-xs text-[var(--gcal-text-muted)]">
                      {answerLabel(g.rsvp)}
                    </span>
                  </li>
                ))}
              </ul>
            </Row>
          )}
          {isGuest && guests.length === 0 && event.organizer && (
            <Row Icon={UsersIcon}>
              Invited by {event.organizer.name ?? event.organizer.email}
              <div className="text-xs text-[var(--gcal-text-muted)]">The guest list is hidden</div>
            </Row>
          )}
          {event.description && (
            <Row Icon={AlignLeftIcon}>
              <div
                className="rich-text"
                // The sanitizer keeps a short list of tags and http(s)/mailto links.
                dangerouslySetInnerHTML={{ __html: descriptionHtml(event.description) }}
              />
            </Row>
          )}
          {!!event.notifications?.length && (
            <Row Icon={BellIcon}>
              {event.notifications.map((n) => (
                <div key={n.id}>{describeReminder(n)}</div>
              ))}
            </Row>
          )}
          {event.visibility === 'private' && <Row Icon={LockIcon}>Private</Row>}
          {calendar && (
            <Row Icon={CalendarIcon}>
              {calendar.name}
              {calendar.owner && (
                <div className="text-xs text-[var(--gcal-text-muted)]">
                  {calendar.owner.name ?? calendar.owner.email}
                </div>
              )}
            </Row>
          )}
          {onInvite && !canEdit && event.canInvite && (
            <button type="button" className={quietButton} onClick={() => onInvite(event)}>
              Invite others
            </button>
          )}
        </div>

        {event.isTask && canEdit && onToggleDone && (
          <div className="flex justify-end border-t border-[var(--gcal-border)] px-4 py-3">
            <button type="button" className={quietButton} onClick={() => onToggleDone(event)}>
              {event.completedAt ? 'Mark uncompleted' : 'Mark completed'}
            </button>
          </div>
        )}
        {isGuest && onRsvp && (
          <div className="flex items-center gap-1 border-t border-[var(--gcal-border)] px-5 py-3">
            <span className="mr-auto text-sm">Going?</span>
            {ANSWERS.map(([answer, label]) => (
              <button
                key={answer}
                type="button"
                aria-pressed={event.userRsvp === answer}
                onClick={() => onRsvp(event, answer)}
                className={
                  event.userRsvp === answer
                    ? 'rounded-full bg-blue-100 px-4 py-2 text-sm font-medium text-[#0842a0] dark:bg-blue-900 dark:text-blue-100'
                    : quietButton
                }
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
