import { useState } from 'react';
import { whenFromSlot } from '@/lib/events/when';
import type { CreateSlot } from '@/types/create-slot';
import { EventForm } from './EventForm';
import { TaskForm } from './TaskForm';

type Props = {
  slot: CreateSlot;
  onClose: () => void;
  onCreate: (event: CalendarEvent) => void | Promise<unknown>;
};

/** What the create dialog holds for its two forms, for tests of one of them. */
function useShared(slot: CreateSlot) {
  const [title, onTitle] = useState('');
  const [when, onWhen] = useState(() => whenFromSlot(slot, 60));
  return { title, onTitle, when, onWhen };
}

export function EventFormHost(props: Props) {
  return <EventForm {...props} {...useShared(props.slot)} />;
}

export function TaskFormHost(props: Props) {
  return <TaskForm {...props} {...useShared(props.slot)} />;
}
