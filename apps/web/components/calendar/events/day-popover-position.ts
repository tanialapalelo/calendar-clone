const MAX_WIDTH = 250;
const PHONE_MAX_WIDTH = 260;
const MARGIN = 8;
/** Below this the list is too cramped to be useful; the popover moves up instead of shrinking. */
const MIN_HEIGHT = 200;

/**
 * Where the "N more" popover goes: centred on the clicked cell, kept inside the
 * viewport, and never taller than the room left under its top edge (the list
 * scrolls inside it).
 */
export function dayPopoverPlacement(
  anchor: Pick<DOMRect, 'left' | 'top' | 'width'>,
  viewport: { width: number; height: number },
): { left: number; top: number; width: number; maxHeight: number } {
  const width = Math.min(
    viewport.width < 640 ? PHONE_MAX_WIDTH : MAX_WIDTH,
    viewport.width - 2 * MARGIN,
  );
  const centred = anchor.left + anchor.width / 2 - width / 2;
  const left = Math.max(MARGIN, Math.min(centred, viewport.width - width - MARGIN));
  const top = Math.max(MARGIN, Math.min(anchor.top, viewport.height - MIN_HEIGHT - MARGIN));
  return { left, top, width, maxHeight: viewport.height - top - MARGIN };
}
