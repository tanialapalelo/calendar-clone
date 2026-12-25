import { resetCalendars } from '@/lib/calendars/useCalendarsApi';
import { resetSettings } from '@/lib/settings/useSettings';

/** Nothing of this person stays in the browser for the next one. */
export function forget() {
  resetCalendars();
  resetSettings();
  localStorage.removeItem('calclone:hidden-calendars');
  localStorage.removeItem('calclone:shown-reminders');
  sessionStorage.clear();
}
