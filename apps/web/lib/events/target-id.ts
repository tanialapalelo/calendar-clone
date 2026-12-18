/** The id that names one occurrence of a series: "<masterId>@<original start>". */
export function getInstanceId(event: CalendarEvent): string | null {
  if (event.id.includes('@')) return event.id;
  if (event.recurringEventId && event.originalStartAt) {
    return `${event.recurringEventId}@${event.originalStartAt}`;
  }
  return null;
}

/**
 * The id an update is sent to. An occurrence is always addressed as itself,
 * whatever the scope ("this", "this and following", "all"): the form carries
 * that occurrence's own times, and the server applies "all" by reading the
 * time of day and length off it while the series keeps its first date.
 * Addressing the master instead would set the series start to the
 * occurrence's date and silently erase every earlier occurrence.
 */
export function updateTargetId(event: CalendarEvent, instanceId: string | null): string {
  const isInstance = !!event.isRecurringInstance && !!event.recurringEventId;
  return isInstance ? (instanceId ?? event.id) : event.id;
}
