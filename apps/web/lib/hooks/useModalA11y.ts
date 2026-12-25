import { useEffect, useRef, useState } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[contenteditable="true"]',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
    (el) => !el.hasAttribute('inert') && el.offsetParent !== null,
  );
}

const focused = () =>
  typeof document === 'undefined' ? null : (document.activeElement as HTMLElement | null);

/** The open modals, the front one last. Only that one answers to the keyboard. */
const openModals: object[] = [];

type Options = {
  open: boolean;
  onClose?: () => void;
  /** Focus stays inside this element. */
  containerRef: React.RefObject<HTMLElement | null>;
  /** Stops the page behind from scrolling. Default: true. */
  lockScroll?: boolean;
};

/**
 * What the WAI-ARIA dialog pattern asks of a modal: focus moves in, stays in,
 * and goes back to where it was; Escape closes. A modal opened from another
 * one is closed first, on its own.
 */
export function useModalA11y({ open, onClose, containerRef, lockScroll = true }: Options) {
  // Read while rendering: by the time an effect runs, an autoFocus field inside
  // the modal already has the focus.
  const [opener, setOpener] = useState(() => (open ? focused() : null));
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setOpener(focused());
  }

  // Kept in a ref, so a new function on every render does not restart the modal
  // (and take the focus away from the field being typed in).
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    const me = {};
    openModals.push(me);

    const focusTimer = setTimeout(() => {
      const container = containerRef.current;
      if (!container || container.contains(document.activeElement)) return;
      (getFocusable(container)[0] ?? container).focus();
    }, 0);

    const { overflow, paddingRight } = document.body.style;
    if (lockScroll) {
      // Room for the scrollbar that goes away, so the page does not jump.
      const scrollbar = window.innerWidth - document.documentElement.clientWidth;
      document.body.style.overflow = 'hidden';
      if (scrollbar > 0) document.body.style.paddingRight = `${scrollbar}px`;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (openModals.at(-1) !== me || e.defaultPrevented) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close.current?.();
        return;
      }
      const container = containerRef.current;
      if (e.key !== 'Tab' || !container) return;
      const focusables = getFocusable(container);
      const [first, last] = [focusables[0], focusables.at(-1)];
      const active = document.activeElement;
      if (!first || !last) {
        e.preventDefault();
        container.focus();
      } else if (e.shiftKey && active === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown);
      openModals.splice(openModals.indexOf(me), 1);
      if (lockScroll) Object.assign(document.body.style, { overflow, paddingRight });
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [open, opener, containerRef, lockScroll]);
}
