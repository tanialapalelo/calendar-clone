import { describe, expect, it } from 'vitest';
import { resolveRsvpVisuals } from './rsvpVisuals';

const guest = (rsvp: string) => ({ email: 'guest@example.com', rsvp });

describe('resolveRsvpVisuals', () => {
  it('does not show the organizer their own event as declined when a guest declines', () => {
    // The organizer has no attendee row of their own, so userRsvp is unset.
    const v = resolveRsvpVisuals({ attendees: [guest('declined')], color: '#0B57D0' });
    expect(v.isDeclined).toBe(false);
    expect(v.background).toBe('#0B57D0');
    expect(v.titleClass).toBe('');
  });

  it('shows an invitee their own answer', () => {
    expect(
      resolveRsvpVisuals({ attendees: [guest('accepted')], userRsvp: 'declined' }).isDeclined,
    ).toBe(true);
    expect(resolveRsvpVisuals({ userRsvp: 'tentative' }).isTentative).toBe(true);
  });
});
