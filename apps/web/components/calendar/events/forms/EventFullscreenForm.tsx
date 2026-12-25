'use client';

import { addHours, isSameDay, parseISO, startOfHour } from 'date-fns';
import {
  AlignLeftIcon,
  BellIcon,
  BriefcaseBusinessIcon,
  CalendarIcon,
  MapPinIcon,
  VideoIcon,
  XIcon,
} from 'lucide-react';
import { useState } from 'react';

import ColorPicker from '@/components/calendar/events/ColorPicker';
import { CalendarSelect } from '@/components/calendar/events/fields/CalendarSelect';
import { DescriptionEditor } from '@/components/calendar/events/fields/DescriptionEditor';
import { FindTime } from '@/components/calendar/events/fields/FindTime';
import {
  addGuests,
  DEFAULT_PERMISSIONS,
  type Guest,
  GUEST_PERMISSIONS,
  GuestsField,
  parseEmails,
} from '@/components/calendar/events/fields/GuestsField';
import { inputClass, WhenFields } from '@/components/calendar/events/fields/WhenFields';
import LocationAutocomplete from '@/components/calendar/events/LocationAutoComplete';
import NotificationsEditor from '@/components/calendar/events/NotificationsEditor';
import RecurrencePicker from '@/components/calendar/events/RecurrencePicker';
import { primaryButton } from '@/components/ui/Dialog';
import { eventFormOption, eventVisibilityOptions, statusOptions } from '@/constants';
import { useCurrentUser } from '@/lib/auth/useCurrentUser';
import { getCalendarColor, useCalendarsApi } from '@/lib/calendars/useCalendarsApi';
import type { EventDraft } from '@/lib/events/draft';
import { moveRuleEnd } from '@/lib/events/recurrence-rule';
import { MAX_TITLE_LENGTH, NO_TITLE, titleForSave } from '@/lib/events/title';
import {
  browserZone,
  type When,
  whenError,
  whenFields,
  whenFromEvent,
  whenFromSlot,
} from '@/lib/events/when';
import { isTimeZone } from '@/lib/events/zoned-time';
import { useSettings } from '@/lib/settings/useSettings';

type Meeting = 'none' | 'jitsi' | 'custom';

type Props = {
  event?: CalendarEvent;
  initialDate: Date;
  onClose: () => void;
  onCreate?: (event: CalendarEvent) => void | Promise<unknown>;
  onSave?: (event: CalendarEvent) => void | Promise<unknown>;
  onDelete?: () => void;
  /** A half-filled event carried over from the compact dialog (new events only). */
  draft?: EventDraft | null;
};

function initialWhen({ event, draft, initialDate }: Props, minutes: number): When {
  // An event is edited on the clock it was made on, so "every Monday 9:00 in
  // New York" stays that when it is opened from Jakarta.
  if (event)
    return whenFromEvent(event, isTimeZone(event.timeZone) ? event.timeZone : browserZone());
  if (draft) {
    const full = (v: string) => (v.length === 10 ? `${v}T00:00` : v);
    return {
      start: full(draft.start),
      end: full(draft.end),
      allDay: draft.allDay,
      timeZone: browserZone(),
    };
  }
  const now = new Date();
  const nextHour = addHours(startOfHour(now), 1);
  const start = new Date(initialDate);
  // The next full hour today, the morning on another day.
  if (isSameDay(start, now) && isSameDay(nextHour, now)) start.setTime(nextHour.getTime());
  else start.setHours(9, 0, 0, 0);
  return whenFromSlot({ start }, minutes);
}

/** Older events can have a whole search result stored as their location. */
function locationText(value: string | undefined): string {
  try {
    const parsed: unknown = JSON.parse(value ?? '');
    if (parsed && typeof parsed === 'object' && 'display_name' in parsed)
      return String(parsed.display_name);
  } catch {
    // plain text
  }
  return value ?? '';
}

export function EventFullscreenForm(props: Props) {
  const { event, draft, onClose, onCreate, onSave, onDelete } = props;
  const { settings } = useSettings();
  const { calendars } = useCalendarsApi();
  const user = useCurrentUser();
  const isTask = event?.isTask ?? draft?.isTask ?? false;
  // Reminders, colour and calendar are the owner's; other editors do not see them.
  const own = !event?.access || event.access === 'owner';

  const [title, setTitle] = useState(
    event ? (event.title === NO_TITLE ? '' : event.title) : (draft?.title ?? ''),
  );
  const [when, setWhen] = useState<When>(() => initialWhen(props, settings.defaultDuration));
  const [openedIn] = useState(when.timeZone);
  const [recurrence, setRecurrence] = useState<RecurrenceValue>({
    rrule: event?.recurrence ?? draft?.recurrence ?? null,
  });
  const [location, setLocation] = useState(() =>
    locationText(event ? event.location : draft?.location),
  );
  const [description, setDescription] = useState(event?.description ?? draft?.description ?? '');
  const [calendarId, setCalendarId] = useState(event?.calendarId ?? draft?.calendarId ?? '');
  const [color, setColor] = useState<string | null>(event?.ownColor ?? draft?.ownColor ?? null);
  const [busyStatus, setBusyStatus] = useState(event?.busyStatus ?? 'busy');
  const [visibility, setVisibility] = useState(event?.visibility ?? 'default');
  // Null until changed: a new event follows the default reminders.
  const [notifications, setNotifications] = useState<NotificationItem[] | null>(
    event ? (event.notifications ?? []) : (draft?.notifications ?? null),
  );
  const reminders = notifications ?? (when.allDay ? [] : settings.defaultReminders);

  const hadMeeting: Meeting = !event?.meetingUrl
    ? 'none'
    : event.meetingProvider === 'jitsi'
      ? 'jitsi'
      : 'custom';
  const [meeting, setMeeting] = useState<Meeting>(draft?.addMeeting ? 'jitsi' : hadMeeting);
  const [meetingUrl, setMeetingUrl] = useState(event?.meetingUrl ?? '');

  const organizer = event?.organizer?.email;
  const [guests, setGuests] = useState<Guest[]>(() => {
    if (event)
      return (event.attendees ?? [])
        .filter((a) => a.email !== organizer)
        .map((a) => ({
          email: a.email,
          name: a.name,
          rsvp: a.rsvp,
          permissions: Array.isArray(a.permissions) ? a.permissions.map(String) : undefined,
        }));
    return (draft?.guests ?? []).map((g) => (typeof g === 'string' ? { email: g } : g));
  });
  const [pendingGuest, setPendingGuest] = useState('');
  const [permissions, setPermissions] = useState<string[]>(
    () => guests.find((g) => g.permissions)?.permissions ?? DEFAULT_PERMISSIONS,
  );

  const [tab, setTab] = useState('detail');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selectedCalendar = calendars.findIndex((c) => c.id === calendarId);
  const calendarIndex = selectedCalendar < 0 ? 0 : selectedCalendar;
  const calendarColor = calendars[calendarIndex]
    ? getCalendarColor(calendars[calendarIndex], calendarIndex)
    : '#039BE5';

  const changeWhen = (next: When) => {
    setWhen(next);
    const rrule = moveRuleEnd(recurrence.rrule ?? null, when, next);
    if (rrule !== recurrence.rrule) setRecurrence({ rrule });
  };

  const submit = async () => {
    if (saving) return;
    const { emails, bad } = parseEmails(pendingGuest);
    const link = meetingUrl.trim();
    const problem =
      whenError(when) ??
      (bad.length > 0 ? `"${bad[0]}" is not an email address` : null) ??
      (meeting === 'custom' && !/^https?:\/\/\S+$/i.test(link)
        ? 'Enter a meeting link that starts with https://'
        : null);
    setError(problem);
    if (problem) return;

    const payload: CalendarEvent = {
      ...event,
      id: event?.id ?? crypto.randomUUID(),
      title: titleForSave(title),
      ...whenFields(when),
      // An event saved without a zone is shown in the browser's, which is not a change.
      timeZone: event && when.timeZone === openedIn ? event.timeZone : when.timeZone,
      recurrence: recurrence.rrule ?? null,
      description,
      isTask,
      calendarId: calendarId || undefined,
      color: event?.color ?? '',
      ownColor: color,
      notifications: own ? reminders : undefined,
      busyStatus,
      visibility,
      location: location.trim(),
      guests: isTask
        ? undefined
        : addGuests(guests, emails).map(({ email }) => ({ email, permissions })),
      addMeeting: meeting === 'jitsi' && hadMeeting !== 'jitsi' ? true : undefined,
      meetingProvider: meeting === 'none' ? undefined : meeting,
      meetingUrl:
        meeting === 'custom' ? link : meeting === 'none' && event?.meetingUrl ? null : undefined,
      meetingData: undefined,
    };

    setSaving(true);
    try {
      if (event) await onSave?.(payload);
      else await onCreate?.(payload);
    } finally {
      setSaving(false);
    }
  };

  const row = 'flex gap-4 py-3';
  const icon = 'mt-2 shrink-0 text-[var(--gcal-text-muted)]';

  return (
    <form
      noValidate
      className="mx-auto w-full max-w-5xl text-[var(--gcal-text)]"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <div className="flex items-center gap-2 sm:gap-4">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full hover:bg-[var(--gcal-bg-hover)]"
        >
          <XIcon size={20} aria-hidden="true" />
        </button>
        <input
          type="text"
          aria-label="Title"
          className="min-w-0 flex-1 border-b border-[var(--gcal-border)] bg-transparent py-2 text-xl placeholder:text-[var(--gcal-text-muted)] focus:border-[#0B57D0] focus:outline-none sm:text-2xl"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={MAX_TITLE_LENGTH}
          placeholder="Add title"
          autoFocus
        />
        {event && onDelete && (
          <button
            type="button"
            onClick={onDelete}
            disabled={saving}
            className="hidden shrink-0 rounded-full px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60 sm:block dark:text-red-300 dark:hover:bg-gray-700"
          >
            Delete
          </button>
        )}
        <button type="submit" className={primaryButton} disabled={saving} aria-busy={saving}>
          Save
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-600 sm:ml-14 dark:text-red-400">
          {error}
        </p>
      )}

      <div className="mt-4 space-y-3 sm:ml-14">
        <WhenFields value={when} onChange={changeWhen} showTimeZone />
        <RecurrencePicker
          value={recurrence}
          onChange={setRecurrence}
          startDate={parseISO(when.start)}
          allDay={when.allDay}
          timeZone={when.timeZone}
          occurrence={!!event?.recurringEventId}
        />
      </div>

      <div className="mt-6 grid gap-x-10 gap-y-6 sm:ml-14 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0">
          {!isTask && (
            <div role="tablist" className="flex gap-6 border-b border-[var(--gcal-border)]">
              {eventFormOption.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="tab"
                  aria-selected={tab === o.value}
                  onClick={() => setTab(o.value)}
                  className={`-mb-px border-b-2 py-2 text-sm font-medium ${
                    tab === o.value
                      ? 'border-[#0B57D0] text-[#0B57D0] dark:border-blue-300 dark:text-blue-300'
                      : 'border-transparent text-[var(--gcal-text-muted)] hover:text-[var(--gcal-text)]'
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          )}

          {tab === 'time' && (
            <FindTime
              me={user.status === 'authenticated' ? user.user.email : ''}
              guests={guests.map((g) => g.email)}
              when={when}
              onChange={changeWhen}
              excludeEventId={event?.recurringEventId ?? event?.id}
            />
          )}

          <div className={tab === 'detail' ? 'pt-1' : 'hidden'}>
            {!isTask && (
              <>
                <div className={row}>
                  <VideoIcon size={20} className={icon} aria-hidden="true" />
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                    <select
                      aria-label="Video meeting"
                      className={inputClass}
                      value={meeting}
                      onChange={(e) => setMeeting(e.target.value as Meeting)}
                    >
                      <option value="none">No video meeting</option>
                      <option value="jitsi">Jitsi meeting</option>
                      <option value="custom">Another meeting link</option>
                    </select>
                    {meeting === 'custom' && (
                      <input
                        type="url"
                        aria-label="Meeting link"
                        placeholder="https://"
                        maxLength={2000}
                        className={`${inputClass} min-w-0 flex-1`}
                        value={meetingUrl}
                        onChange={(e) => setMeetingUrl(e.target.value)}
                      />
                    )}
                    {meeting === 'jitsi' && hadMeeting === 'jitsi' && (
                      <a
                        href={event!.meetingUrl!}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sm font-medium text-[#0B57D0] hover:underline dark:text-blue-300"
                      >
                        Join meeting
                      </a>
                    )}
                  </div>
                </div>
                <div className={row}>
                  <MapPinIcon size={20} className={icon} aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <LocationAutocomplete value={location} onChange={setLocation} />
                  </div>
                </div>
              </>
            )}
            {own && (
              <div className={row}>
                <BellIcon size={20} className={icon} aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <NotificationsEditor value={reminders} onChange={setNotifications} />
                </div>
              </div>
            )}
            {own && (
              <div className={row}>
                <CalendarIcon size={20} className={icon} aria-hidden="true" />
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <CalendarSelect value={calendarId} onChange={setCalendarId} ownOnly={isTask} />
                  <ColorPicker value={color} calendarColor={calendarColor} onChange={setColor} />
                </div>
              </div>
            )}
            {!isTask && (
              <div className={row}>
                <BriefcaseBusinessIcon size={20} className={icon} aria-hidden="true" />
                <div className="flex flex-wrap gap-2">
                  <select
                    aria-label="Show as"
                    className={inputClass}
                    value={busyStatus}
                    onChange={(e) => setBusyStatus(e.target.value as 'free' | 'busy')}
                  >
                    {statusOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Visibility"
                    className={inputClass}
                    value={visibility}
                    onChange={(e) =>
                      setVisibility(e.target.value as 'default' | 'public' | 'private')
                    }
                  >
                    {eventVisibilityOptions.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            )}
            <div className={row}>
              <AlignLeftIcon size={20} className={icon} aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <DescriptionEditor initial={description} onChange={setDescription} />
              </div>
            </div>
          </div>
        </div>

        {!isTask && (
          <section aria-labelledby="guests-title" className="min-w-0">
            <h2
              id="guests-title"
              className="border-b border-[var(--gcal-border)] py-2 text-sm font-medium"
            >
              Guests
            </h2>
            <div className="pt-4">
              <GuestsField
                guests={guests}
                onChange={setGuests}
                pending={pendingGuest}
                onPending={setPendingGuest}
              />
            </div>
            {(guests.length > 0 || pendingGuest) && (
              <fieldset className="mt-4 space-y-2 text-sm">
                <legend className="mb-2 font-medium">Guest permissions</legend>
                {GUEST_PERMISSIONS.map((p) => (
                  <label key={p.id} className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      className="h-4 w-4 accent-[#0B57D0]"
                      checked={permissions.includes(p.id)}
                      onChange={(e) =>
                        setPermissions((prev) =>
                          e.target.checked ? [...prev, p.id] : prev.filter((x) => x !== p.id),
                        )
                      }
                    />
                    {p.label}
                  </label>
                ))}
              </fieldset>
            )}
          </section>
        )}
      </div>
      {event && onDelete && (
        <button
          type="button"
          onClick={onDelete}
          disabled={saving}
          className="mt-6 w-full rounded-full border border-[var(--gcal-border)] py-2.5 text-sm font-medium text-red-700 sm:hidden dark:text-red-300"
        >
          Delete
        </button>
      )}
    </form>
  );
}

export default EventFullscreenForm;
