import { accessTo, presentEvent, type ShareRole, type Viewer } from './access';
import type { EventInstance } from './event-select';

const event = (over: object = {}) =>
  ({
    id: 'e1',
    title: 'Doctor',
    description: 'private notes',
    location: 'Clinic',
    kind: 'event',
    visibility: null,
    busyStatus: 'busy',
    calendarId: 'c1',
    icalUid: 'uid',
    scheduleId: 's1',
    notifications: [{ method: 'email' }],
    calendar: {
      ownerId: 'owner',
      owner: { email: 'owner@example.com', name: 'Owner', isDemo: false },
    },
    attendees: [
      {
        email: 'guest@example.com',
        name: null,
        rsvp: 'accepted',
        permissions: [],
      },
      {
        email: 'other@example.com',
        name: null,
        rsvp: 'pending',
        permissions: null,
      },
    ],
    ...over,
  }) as unknown as EventInstance;

const viewer = (role?: ShareRole, email = 'x@example.com'): Viewer => ({
  id: 'x',
  email,
  isDemo: false,
  roles: new Map(role ? [['c1', role]] : []),
});

describe('presentEvent', () => {
  it('shows nothing to a stranger', () => {
    expect(presentEvent(viewer(), event())).toBeNull();
  });

  it('says only "Busy" to someone who may see free and busy times', () => {
    const seen = presentEvent(viewer('freeBusy'), event());
    expect(seen).toMatchObject({
      title: 'Busy',
      access: 'freeBusy',
      canEdit: false,
    });
    expect(JSON.stringify(seen)).not.toMatch(
      /Doctor|private notes|Clinic|example\.com|uid/,
    );
    expect(
      presentEvent(viewer('freeBusy'), event({ busyStatus: 'free' })),
    ).toBeNull();
  });

  it('hides a private event from a reader but not from a writer', () => {
    const hidden = event({ visibility: 'private' });
    expect(presentEvent(viewer('reader'), hidden)?.title).toBe('Busy');
    expect(presentEvent(viewer('writer'), hidden)?.title).toBe('Doctor');
  });

  it('never shows tasks to others', () => {
    expect(presentEvent(viewer('manager'), event({ kind: 'task' }))).toBeNull();
  });

  it('hides the other guests from a guest who may not see them', () => {
    const seen = presentEvent(viewer(undefined, 'guest@example.com'), event());
    expect(seen?.attendees.map((a) => a.email)).toEqual(['guest@example.com']);
    expect(seen).toMatchObject({
      canSeeGuests: false,
      canInvite: false,
      notifications: null,
      icalUid: null,
      scheduleId: null,
    });
  });

  it('does not let a demo event reach a real person', () => {
    const demo = event({
      calendar: {
        ownerId: 'owner',
        owner: { email: 'd@demo.invalid', name: 'Demo', isDemo: true },
      },
    });
    expect(accessTo(viewer(undefined, 'guest@example.com'), demo)).toBeNull();
  });
});
