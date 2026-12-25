export const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export const shortDaysOfWeek = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

/** The weekday numbers (0 = Sunday) in the order a week is shown. */
export const weekdayOrder = (weekStart: number) =>
  Array.from({ length: 7 }, (_, i) => (weekStart + i) % 7);

export const viewOptions = [
  { value: 'year', label: 'Year' },
  { value: 'month', label: 'Month' },
  { value: 'week', label: 'Week' },
  { value: 'day', label: 'Day' },
  { value: '4day', label: '4 days' },
  { value: 'schedule', label: 'Schedule' },
];

export const modeOptions = [
  { value: 'event', label: 'Event' },
  { value: 'task', label: 'Task' },
];

export const eventFormOption = [
  { value: 'detail', label: 'Event details' },
  { value: 'time', label: 'Find a time' },
];

// A notification shows in the browser while the calendar is open; an email is
// sent by the server whether it is open or not.
export const notificationOption = [
  { value: 'notification', label: 'Notification' },
  { value: 'email', label: 'Email' },
];

export const statusOptions = [
  { value: 'busy', label: 'Busy' },
  { value: 'free', label: 'Free' },
];

export const eventVisibilityOptions = [
  { value: 'default', label: 'Default visibility' },
  { value: 'public', label: 'Public' },
  { value: 'private', label: 'Private' },
];

export const unitOfTimeOptions = [
  { value: 'minutes', label: 'Minutes' },
  { value: 'hours', label: 'Hours' },
  { value: 'days', label: 'Days' },
  { value: 'weeks', label: 'Weeks' },
];

export const DAY_VIEW_PX_PER_HOUR = 48;
export const DAY_VIEW_GUTTER_PX = 56;
export const DAY_VIEW_COLUMN_GAP_PX = 6;
export const DAY_VIEW_PX_PER_MIN = DAY_VIEW_PX_PER_HOUR / 60;
export const DAY_VIEW_GUTTER_PX_MOBILE = 46;

export const PALETTE_NAMES: Record<string, string> = {
  '#D50000': 'Tomato',
  '#E67C73': 'Flamingo',
  '#F4511E': 'Tangerine',
  '#F6BF26': 'Banana',
  '#33B679': 'Sage',
  '#0B8043': 'Basil',
  '#039BE5': 'Peacock',
  '#0B57D0': 'Cobalt',
  '#3F51B5': 'Blueberry',
  '#7986CB': 'Lavender',
  '#8E24AA': 'Grape',
  '#616161': 'Graphite',
};
export const PALETTE = Object.keys(PALETTE_NAMES);
