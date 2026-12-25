'use client';

import { format } from 'date-fns';
import { CalendarIcon, ClockIcon, MapPinIcon, UsersIcon, VideoIcon } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import {
  addGuests,
  DEFAULT_PERMISSIONS,
  type Guest,
  GuestsField,
  parseEmails,
} from '@/components/calendar/events/fields/GuestsField';
import { CalendarSelect } from '@/components/calendar/events/fields/CalendarSelect';
import { WhenFields } from '@/components/calendar/events/fields/WhenFields';
import LocationAutocomplete from '@/components/calendar/events/LocationAutoComplete';
import { primaryButton, quietButton } from '@/components/ui/Dialog';
import { saveEventDraft } from '@/lib/events/draft';
import { MAX_TITLE_LENGTH, titleForSave } from '@/lib/events/title';
import { type When, whenError, whenFields, whenFromSlot } from '@/lib/events/when';
import { useSettings } from '@/lib/settings/useSettings';
import type { CreateSlot } from '@/types/create-slot';

export function EventForm(props: {
  slot: CreateSlot;
  calendarId?: string;
  onClose: () => void;
  /** Return the request's promise so Save stays disabled until it settles. */
  onCreate: (event: CalendarEvent) => void | Promise<unknown>;
}) {
  const { slot, onClose, onCreate } = props;
  const router = useRouter();
  const { settings } = useSettings();
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState<When>(() => whenFromSlot(slot, settings.defaultDuration));
  const [guests, setGuests] = useState<Guest[]>([]);
  const [pendingGuest, setPendingGuest] = useState('');
  const [location, setLocation] = useState('');
  const [addMeeting, setAddMeeting] = useState(false);
  const [calendarId, setCalendarId] = useState(props.calendarId ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const withPermissions = (list: Guest[]) =>
    list.map(({ email }) => ({ email, permissions: DEFAULT_PERMISSIONS }));

  const submit = async () => {
    if (saving) return;
    const { emails, bad } = parseEmails(pendingGuest);
    const problem =
      whenError(when) ?? (bad.length > 0 ? `"${bad[0]}" is not an email address` : null);
    setError(problem);
    if (problem) return;

    setSaving(true);
    try {
      await onCreate({
        id: crypto.randomUUID(),
        title: titleForSave(title),
        ...whenFields(when),
        calendarId: calendarId || undefined,
        guests: withPermissions(addGuests(guests, emails)),
        location: location.trim() || undefined,
        notifications: when.allDay ? [] : settings.defaultReminders,
        color: '',
        ownColor: null,
        addMeeting: addMeeting || undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  const onMoreOptions = () => {
    const { emails } = parseEmails(pendingGuest);
    // Carry what was already typed over to the full editor.
    saveEventDraft({
      title,
      start: when.start,
      end: when.end,
      allDay: when.allDay,
      guests: withPermissions(addGuests(guests, emails)),
      location,
      calendarId,
      addMeeting,
    });
    onClose();
    router.push(`/events/new?date=${format(slot.start, 'yyyy-MM-dd')}`);
  };

  const icon = 'mt-2.5 shrink-0 text-[var(--gcal-text-muted)]';
  return (
    <form
      noValidate
      className="space-y-4 px-5 pb-5"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <input
        type="text"
        aria-label="Title"
        className="w-full border-b border-[var(--gcal-border)] bg-transparent py-2 text-xl text-[var(--gcal-text)] placeholder:text-[var(--gcal-text-muted)] focus:border-[#0B57D0] focus:outline-none"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        maxLength={MAX_TITLE_LENGTH}
        placeholder="Add title"
        autoFocus
      />
      <div className="flex gap-3">
        <ClockIcon size={18} className={icon} aria-hidden="true" />
        <WhenFields value={when} onChange={setWhen} />
      </div>
      <div className="flex gap-3">
        <UsersIcon size={18} className={icon} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <GuestsField
            guests={guests}
            onChange={setGuests}
            pending={pendingGuest}
            onPending={setPendingGuest}
          />
        </div>
      </div>
      <div className="flex gap-3">
        <VideoIcon
          size={18}
          className="shrink-0 text-[var(--gcal-text-muted)]"
          aria-hidden="true"
        />
        <label className="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            className="h-4 w-4 accent-[#0B57D0]"
            checked={addMeeting}
            onChange={(e) => setAddMeeting(e.target.checked)}
          />
          Add a video meeting (Jitsi)
        </label>
      </div>
      <div className="flex gap-3">
        <MapPinIcon size={18} className={icon} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <LocationAutocomplete value={location} onChange={setLocation} />
        </div>
      </div>
      <div className="flex gap-3">
        <CalendarIcon size={18} className={icon} aria-hidden="true" />
        <CalendarSelect value={calendarId} onChange={setCalendarId} />
      </div>
      {error && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2">
        <button type="button" className={quietButton} onClick={onMoreOptions}>
          More options
        </button>
        <button type="submit" className={primaryButton} disabled={saving} aria-busy={saving}>
          Save
        </button>
      </div>
    </form>
  );
}
