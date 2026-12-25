'use client';

import { XIcon } from 'lucide-react';
import { useRef, useState } from 'react';

import { EventForm } from '@/components/calendar/events/forms/EventForm';
import { TaskForm } from '@/components/calendar/events/forms/TaskForm';
import { modeOptions } from '@/constants';
import { type When, whenFromSlot } from '@/lib/events/when';
import { useSettings } from '@/lib/settings/useSettings';
import { useModalA11y } from '@/lib/hooks/useModalA11y';
import type { CreateSlot } from '@/types/create-slot';

type Kind = 'event' | 'task';

/** The quick "create" dialog. Rendered only while it is open. */
export function CreateEventModal(props: {
  slot: CreateSlot;
  initialKind?: Kind;
  onClose: () => void;
  /** Resolves to true when the event was saved; the dialog stays open otherwise. */
  onCreate: (event: CalendarEvent) => Promise<boolean>;
}) {
  const { slot, initialKind = 'event', onClose, onCreate } = props;
  const [mode, setMode] = useState<Kind>(initialKind);
  const { settings } = useSettings();
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState<When>(() => whenFromSlot(slot, settings.defaultDuration));
  const shared = { title, onTitle: setTitle, when, onWhen: setWhen, onClose };
  const containerRef = useRef<HTMLDivElement>(null);
  useModalA11y({ open: true, onClose, containerRef });

  const create = async (ev: CalendarEvent) => {
    if (await onCreate(ev)) onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={containerRef}
        role="dialog"
        aria-modal="true"
        aria-label={`Create ${mode}`}
        className="max-h-[92dvh] w-full overflow-y-auto rounded-t-2xl bg-[var(--bg-surface)] text-[var(--gcal-text)] shadow-2xl sm:max-w-lg sm:rounded-2xl"
      >
        <div className="flex items-center justify-between px-5 pt-3 pb-1">
          <div role="tablist" aria-label="Create kind" className="flex gap-1">
            {modeOptions.map((o) => (
              <button
                key={o.value}
                role="tab"
                aria-selected={mode === o.value}
                type="button"
                onClick={() => setMode(o.value as Kind)}
                className={`rounded-full px-4 py-2 text-sm font-medium ${
                  mode === o.value
                    ? 'bg-blue-100 text-[#0842a0] dark:bg-blue-900 dark:text-blue-100'
                    : 'hover:bg-[var(--gcal-bg-hover)]'
                }`}
              >
                {o.label}
              </button>
            ))}
          </div>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="-mr-2 flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--gcal-bg-hover)]"
          >
            <XIcon size={18} aria-hidden="true" />
          </button>
        </div>
        {/* Both stay, so guests or a note typed in one are there on the way back. */}
        <div hidden={mode !== 'event'}>
          <EventForm {...shared} slot={slot} onCreate={create} />
        </div>
        <div hidden={mode !== 'task'}>
          <TaskForm {...shared} onCreate={create} />
        </div>
      </div>
    </div>
  );
}
