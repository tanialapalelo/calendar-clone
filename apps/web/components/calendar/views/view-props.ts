import type { CreateSlot } from '@/types/create-slot';

export type ViewProps = {
  date: Date;
  events: CalendarEvent[];
  onOpenEvent: (id: string, rect: DOMRect) => void;
  onCreateEvent?: (slot: CreateSlot) => void;
  /** An event dragged to another time, day or length. */
  onMoveEvent?: (next: CalendarEvent) => void;
  onSelectDate?: (d: Date) => void;
};
