import type { CSSProperties } from 'react';

// Centralized RSVP visuals helper used by calendar views

// Helper: accept '#RRGGBB' or 'rgba(...)' and return an rgba() string with provided alpha
function toRgba(input: string | undefined, alpha = 0.16) {
  if (!input) return `rgba(3,155,229,${alpha})`;
  const s = String(input).trim();
  if (s.startsWith('rgba')) {
    const m = s.match(/rgba\((\d+),\s*(\d+),\s*(\d+),\s*([0-9.]+)\)/i);
    if (m) return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${alpha})`;
    return s;
  }
  if (s.startsWith('rgb(')) {
    const m = s.match(/rgb\((\d+),\s*(\d+),\s*(\d+)\)/i);
    if (m) return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${alpha})`;
  }
  const hex = s.replace('#', '');
  if (/^[0-9a-fA-F]{6}$/.test(hex)) {
    const r = parseInt(hex.slice(0, 2), 16);
    const g = parseInt(hex.slice(2, 4), 16);
    const b = parseInt(hex.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(3,155,229,${alpha})`;
}

/** White text on amber or mint is unreadable, so light colours get dark text. */
export function isLightColor(color: string): boolean {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(color.trim());
  if (!m) return false;
  const [r, g, b] = m.slice(1).map((v) => {
    const c = parseInt(v, 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b! > 0.36;
}

export type RsvpVisuals = {
  rsvp?: string | undefined;
  isDeclined: boolean;
  isTentative: boolean;
  baseColor: string;
  background: string | undefined;
  borderLeft?: string | undefined;
  titleClass: string;
  textColorClass: string;
};

/**
 * Resolve RSVP visuals for an event-like object. Accepts objects shaped like
 * CalendarEvent or ApiEvent. Returns background, border and text classes.
 */
export function resolveRsvpVisuals(ev: unknown): RsvpVisuals {
  const evt = ev as
    | {
        userRsvp?: string;
        color?: string;
        isTask?: boolean;
        completedAt?: string | null;
      }
    | undefined;
  // Only the signed-in user's own answer counts. Falling back to another
  // attendee's answer made an organizer's event look declined as soon as one
  // guest declined.
  const rsvp = evt?.userRsvp;
  const isDeclined = rsvp === 'declined';
  const isTentative = rsvp === 'tentative';

  const baseColor = evt?.color ?? '#039BE5';
  const isDone = !!evt?.isTask && !!evt.completedAt;
  const stripe = toRgba(baseColor, 0.16);
  // Tentative: denser diagonal stripes; declined -> transparent
  const background = isDeclined
    ? 'transparent'
    : isTentative
      ? `repeating-linear-gradient(135deg, ${stripe} 0 3px, transparent 3px 7px), ${baseColor}`
      : baseColor;
  const borderLeft = isTentative ? `4px solid ${baseColor}` : undefined;
  const titleClass = isDeclined || isDone ? 'line-through' : '';
  const textColorClass = isDeclined
    ? 'text-[#0B57D0] dark:text-blue-300'
    : isLightColor(baseColor)
      ? 'text-gray-900'
      : 'text-white';

  return {
    rsvp,
    isDeclined,
    isTentative,
    baseColor,
    background,
    borderLeft,
    titleClass,
    textColorClass,
  };
}

/**
 * How an event is drawn as a filled block or bar. An invitation without an
 * answer, or a declined one, is an outline instead of a filled block.
 */
export function eventBlock(ev: CalendarEvent): {
  style: CSSProperties;
  textClass: string;
  titleClass: string;
} {
  const v = resolveRsvpVisuals(ev);
  if (v.isDeclined || v.rsvp === 'needsAction')
    return {
      style: { background: 'var(--bg-surface)', border: `1px solid ${v.baseColor}` },
      textClass: 'text-[var(--gcal-text)]',
      titleClass: v.titleClass,
    };
  return {
    style: { background: v.background, borderLeft: v.borderLeft },
    textClass: v.textColorClass,
    titleClass: v.titleClass,
  };
}
