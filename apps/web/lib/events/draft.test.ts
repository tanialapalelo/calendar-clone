import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearEventDraft, peekEventDraft, saveEventDraft, type EventDraft } from './draft';

const draft: EventDraft = {
  title: 'Lunch',
  start: '2026-12-22T12:00',
  end: '2026-12-22T13:00',
  allDay: false,
  guests: ['a@example.com', { email: 'b@example.com', permissions: ['invite'] }],
  location: 'Cafe',
  calendarId: 'cal1',
};

describe('event draft', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-19T10:00:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('hands back what was saved, and nothing once cleared', () => {
    saveEventDraft(draft);
    expect(peekEventDraft()).toEqual(draft);
    // Reading does not consume it: React may render, or run an effect, twice.
    expect(peekEventDraft()).toEqual(draft);
    clearEventDraft();
    expect(peekEventDraft()).toBeNull();
  });

  it('forgets a draft that has been sitting around, so an old one never reappears', () => {
    saveEventDraft(draft);
    vi.setSystemTime(new Date('2026-12-19T10:05:00Z'));
    expect(peekEventDraft()).toBeNull();
  });

  it('ignores anything in storage that is not a draft', () => {
    sessionStorage.setItem('calclone:event-draft', '{not json');
    expect(peekEventDraft()).toBeNull();
    sessionStorage.setItem(
      'calclone:event-draft',
      JSON.stringify({ at: Date.now(), draft: { title: 5 } }),
    );
    expect(peekEventDraft()).toBeNull();
  });
});
