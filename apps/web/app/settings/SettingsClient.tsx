'use client';

import { useState } from 'react';
import { inputClass, TimeZoneSelect } from '@/components/calendar/events/fields/WhenFields';
import NotificationsEditor from '@/components/calendar/events/NotificationsEditor';
import { PageFrame } from '@/components/ui/PageFrame';
import { useToast } from '@/components/ui/Toast';
import { viewOptions } from '@/constants';
import { type Settings, useSettings } from '@/lib/settings/useSettings';
import { type ThemeMode, useTheme } from '@/lib/theme/useTheme';

const DURATIONS = [15, 30, 45, 60, 90, 120];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-[var(--gcal-border)] py-6 first:pt-0 last:border-b-0">
      <h2 className="mb-4 text-lg">{title}</h2>
      <div className="space-y-4">{children}</div>
    </section>
  );
}

function Field(props: {
  label: string;
  value: string | number;
  options: [string | number, string][];
  onChange: (value: string) => void;
}) {
  return (
    <label className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
      <span className="w-44">{props.label}</span>
      <select
        className={inputClass}
        value={props.value}
        onChange={(e) => props.onChange(e.target.value)}
      >
        {props.options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Check(props: { label: string; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-center gap-3 text-sm">
      <input
        type="checkbox"
        className="h-4 w-4 accent-[#0B57D0]"
        checked={props.checked}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      {props.label}
    </label>
  );
}

export function SettingsClient() {
  const { settings, loaded, update } = useSettings();
  const { theme, setTheme } = useTheme();
  const { showToast } = useToast();
  // While reminders are typed they are kept here; each change is saved.
  const [blocked, setBlocked] = useState(false);

  const save = (patch: Partial<Settings>) =>
    update(patch).catch(() => showToast('The setting could not be saved', 'error'));

  const setDesktop = async (on: boolean) => {
    if (on) {
      // Browsers only ask when the person has just clicked something.
      const answer = 'Notification' in window ? await Notification.requestPermission() : 'denied';
      setBlocked(answer !== 'granted');
      if (answer !== 'granted') return;
    }
    await save({ desktopNotifications: on });
  };

  return (
    <PageFrame title="Settings">
      {loaded && (
        <>
          <Section title="General">
            <Field
              label="Appearance"
              value={theme}
              options={[
                ['system', 'Same as device'],
                ['light', 'Light'],
                ['dark', 'Dark'],
              ]}
              onChange={(v) => setTheme(v as ThemeMode)}
            />
            <Field
              label="Time format"
              value={settings.timeFormat}
              options={[
                ['12h', '1:00pm'],
                ['24h', '13:00'],
              ]}
              onChange={(v) => void save({ timeFormat: v as Settings['timeFormat'] })}
            />
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
              <span className="w-44">Second time zone</span>
              <TimeZoneSelect
                label="Second time zone"
                none="None"
                value={settings.secondaryTimeZone ?? ''}
                onChange={(v) => void save({ secondaryTimeZone: v || null })}
              />
            </div>
          </Section>

          <Section title="View options">
            <Field
              label="Start week on"
              value={settings.weekStart}
              options={[
                [0, 'Sunday'],
                [1, 'Monday'],
                [6, 'Saturday'],
              ]}
              onChange={(v) => void save({ weekStart: Number(v) as Settings['weekStart'] })}
            />
            <Field
              label="Default view"
              value={settings.defaultView}
              options={viewOptions.map((o) => [o.value, o.label])}
              onChange={(v) => void save({ defaultView: v as CalendarView })}
            />
            <Check
              label="Show weekends"
              checked={settings.showWeekends}
              onChange={(showWeekends) => void save({ showWeekends })}
            />
            <Check
              label="Show declined events"
              checked={settings.showDeclined}
              onChange={(showDeclined) => void save({ showDeclined })}
            />
            <Check
              label="Show completed tasks"
              checked={settings.showCompletedTasks}
              onChange={(showCompletedTasks) => void save({ showCompletedTasks })}
            />
            <Check
              label="Show week numbers"
              checked={settings.showWeekNumbers}
              onChange={(showWeekNumbers) => void save({ showWeekNumbers })}
            />
            <Check
              label="Reduce the brightness of past events"
              checked={settings.dimPastEvents}
              onChange={(dimPastEvents) => void save({ dimPastEvents })}
            />
          </Section>

          <Section title="Events and notifications">
            <Field
              label="Default length"
              value={settings.defaultDuration}
              options={DURATIONS.map((n) => [n, `${n} minutes`])}
              onChange={(v) => void save({ defaultDuration: Number(v) })}
            />
            <div className="text-sm">
              <p className="mb-2">Default reminders for events with a time</p>
              <NotificationsEditor
                max={5}
                value={settings.defaultReminders}
                onChange={(defaultReminders) => void save({ defaultReminders })}
              />
            </div>
            <Check
              label="Show notifications on this device while the calendar is open"
              checked={settings.desktopNotifications}
              onChange={(on) => void setDesktop(on)}
            />
            {blocked && (
              <p role="alert" className="text-sm text-red-600 dark:text-red-400">
                Your browser blocks notifications from this site. Allow them in the browser’s site
                settings, then try again.
              </p>
            )}
          </Section>

          <Section title="Keyboard shortcuts">
            <Check
              label="Turn on keyboard shortcuts"
              checked={settings.keyboardShortcuts}
              onChange={(keyboardShortcuts) => void save({ keyboardShortcuts })}
            />
          </Section>
        </>
      )}
    </PageFrame>
  );
}
