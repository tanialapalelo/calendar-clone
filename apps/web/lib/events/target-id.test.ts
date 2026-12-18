import { describe, expect, it } from 'vitest';
import { getInstanceId, updateTargetId } from './target-id';

const instance = {
  id: 'master1@2027-03-22T09:00:00.000Z',
  isRecurringInstance: true,
  recurringEventId: 'master1',
  originalStartAt: '2027-03-22T09:00:00.000Z',
} as CalendarEvent;

const plain = { id: 'single1', isRecurringInstance: false } as CalendarEvent;

describe('getInstanceId', () => {
  it('uses an id that already names the occurrence', () => {
    expect(getInstanceId(instance)).toBe('master1@2027-03-22T09:00:00.000Z');
  });

  it('builds the id from the master and the original start', () => {
    const ev = { ...instance, id: 'master1' } as CalendarEvent;
    expect(getInstanceId(ev)).toBe('master1@2027-03-22T09:00:00.000Z');
  });

  it('is null for an event that is not part of a series', () => {
    expect(getInstanceId(plain)).toBeNull();
  });
});

describe('updateTargetId', () => {
  it('addresses an occurrence as itself, for every scope', () => {
    // Addressing the master with the occurrence's own times would move the
    // whole series to the occurrence's date and erase the earlier ones.
    expect(updateTargetId(instance, getInstanceId(instance))).toBe(
      'master1@2027-03-22T09:00:00.000Z',
    );
  });

  it('falls back to the event id when no occurrence id can be built', () => {
    expect(updateTargetId(instance, null)).toBe(instance.id);
  });

  it('addresses an ordinary event by its id', () => {
    expect(updateTargetId(plain, null)).toBe('single1');
  });
});
