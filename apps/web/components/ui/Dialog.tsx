'use client';

import { XIcon } from 'lucide-react';
import { useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useModalA11y } from '@/lib/hooks/useModalA11y';

export const primaryButton =
  'rounded-full bg-[#0B57D0] px-5 py-2 text-sm font-medium text-white hover:bg-[#0842a0] disabled:opacity-60';
export const quietButton =
  'rounded-full px-4 py-2 text-sm font-medium text-[#0B57D0] hover:bg-blue-50 disabled:opacity-60 dark:text-blue-300 dark:hover:bg-gray-700';

/** Every modal dialog: labelled, closed by Escape or a click outside, focus kept inside. */
export function Dialog(props: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  const { title, onClose, children, footer, wide } = props;
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModalA11y({ open: true, onClose, containerRef: ref });

  return createPortal(
    <div
      data-dialog
      className="fixed inset-0 z-[200] flex items-end justify-center bg-black/40 sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`flex max-h-[90dvh] w-full flex-col rounded-t-2xl bg-[var(--bg-surface)] text-[var(--gcal-text)] shadow-2xl sm:rounded-2xl ${wide ? 'sm:max-w-xl' : 'sm:max-w-md'}`}
      >
        <div className="flex items-center justify-between gap-2 px-5 pt-4 pb-2">
          <h2 id={titleId} className="text-lg font-medium">
            {title}
          </h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            className="-mr-2 flex h-9 w-9 items-center justify-center rounded-full hover:bg-[var(--gcal-bg-hover)]"
          >
            <XIcon size={18} aria-hidden="true" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 px-5 pb-4">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
