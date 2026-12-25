'use client';

import {
  BoldIcon,
  ItalicIcon,
  LinkIcon,
  ListIcon,
  ListOrderedIcon,
  UnderlineIcon,
} from 'lucide-react';
import { useEffect, useRef } from 'react';
import { descriptionHtml, htmlText, sanitizeHtml, storedHtml } from '@/lib/events/sanitize-html';

const TOOLS = [
  { command: 'bold', label: 'Bold', Icon: BoldIcon },
  { command: 'italic', label: 'Italic', Icon: ItalicIcon },
  { command: 'underline', label: 'Underline', Icon: UnderlineIcon },
  { command: 'insertUnorderedList', label: 'Bulleted list', Icon: ListIcon },
  { command: 'insertOrderedList', label: 'Numbered list', Icon: ListOrderedIcon },
  { command: 'createLink', label: 'Link', Icon: LinkIcon },
];

/**
 * The browser owns the text while it is typed (React re-rendering it would move
 * the caret). Whatever goes in or comes out passes the sanitizer.
 */
export function DescriptionEditor(props: { initial: string; onChange: (html: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const initial = useRef(props.initial);
  useEffect(() => {
    if (ref.current) ref.current.innerHTML = descriptionHtml(initial.current);
  }, []);

  const report = () => {
    const html = ref.current?.innerHTML ?? '';
    props.onChange(htmlText(html) ? storedHtml(sanitizeHtml(html)) : '');
  };

  const run = (command: string) => {
    ref.current?.focus();
    let value: string | undefined;
    if (command === 'createLink') {
      const typed = prompt('Link address', 'https://')?.trim();
      if (!typed || typed === 'https://') return;
      value = /^(https?:|mailto:)/i.test(typed) ? typed : `https://${typed}`;
    }
    document.execCommand(command, false, value);
    report();
  };

  return (
    <div className="overflow-hidden rounded-md border border-[var(--gcal-border)] focus-within:border-[#0B57D0]">
      <div className="flex gap-0.5 border-b border-[var(--gcal-border)] p-1">
        {TOOLS.map(({ command, label, Icon }) => (
          <button
            key={command}
            type="button"
            aria-label={label}
            title={label}
            // Keep the selection in the text.
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => run(command)}
            className="flex h-8 w-8 items-center justify-center rounded text-[var(--gcal-text)] hover:bg-[var(--gcal-bg-hover)]"
          >
            <Icon size={16} aria-hidden="true" />
          </button>
        ))}
      </div>
      <div
        ref={ref}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label="Event description"
        onInput={report}
        onPaste={(e) => {
          e.preventDefault();
          const html = e.clipboardData.getData('text/html');
          const text = e.clipboardData.getData('text/plain');
          document.execCommand(
            'insertHTML',
            false,
            html ? sanitizeHtml(html) : descriptionHtml(text),
          );
        }}
        className="rich-text min-h-28 p-3 text-sm text-[var(--gcal-text)] focus:outline-none"
      />
    </div>
  );
}
