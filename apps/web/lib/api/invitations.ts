import { apiFetch } from './client';

export function sendInvitations(eventId: string, payload: { emails: string[] }) {
  return apiFetch(`/v1/events/${encodeURIComponent(eventId)}/invitations`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function rsvpByToken(token: string, rsvp: 'accepted' | 'declined' | 'tentative') {
  return apiFetch(`/v1/invitations/${encodeURIComponent(token)}/rsvp`, {
    method: 'POST',
    body: JSON.stringify({ rsvp }),
  });
}

export type Invitation = {
  title: string;
  description: string | null;
  location: string | null;
  startAt: string;
  endAt: string;
  allDay: boolean;
  startDate: string | null;
  endDate: string | null;
  recurrenceRule: string | null;
  organizer: string;
  rsvp: string;
};

export function getInvitation(token: string) {
  return apiFetch<Invitation>(`/v1/invitations/${encodeURIComponent(token)}`);
}
