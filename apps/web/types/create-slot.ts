/** Where an event is to be created: a day, a time, or a stretch that was dragged. */
export type CreateSlot = {
  start: Date;
  /** For an all-day stretch this is the last day, inclusive. */
  end?: Date;
  /** Midnight can mean "this day" or "at 12 AM", so it is said, not guessed. */
  allDay?: boolean;
};
