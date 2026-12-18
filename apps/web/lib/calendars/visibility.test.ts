import { describe, expect, it } from 'vitest';
import { reconcileVisibility } from './visibility';

const set = (...ids: string[]) => new Set(ids);

describe('reconcileVisibility', () => {
  it('shows every calendar on the first load', () => {
    const r = reconcileVisibility(set(), set(), ['a', 'b']);
    expect([...r.visible].sort()).toEqual(['a', 'b']);
    expect([...r.known].sort()).toEqual(['a', 'b']);
  });

  it('keeps a calendar the user hid hidden when the list is fetched again', () => {
    const r = reconcileVisibility(set('a'), set('a', 'b'), ['a', 'b']);
    expect([...r.visible]).toEqual(['a']);
  });

  it('keeps everything hidden when the user hid every calendar', () => {
    const r = reconcileVisibility(set(), set('a', 'b'), ['a', 'b']);
    expect(r.visible.size).toBe(0);
  });

  it('shows a calendar that is new', () => {
    const r = reconcileVisibility(set('a'), set('a', 'b'), ['a', 'b', 'c']);
    expect([...r.visible].sort()).toEqual(['a', 'c']);
  });

  it('forgets a calendar that is gone, so its id does not linger', () => {
    const r = reconcileVisibility(set('a', 'b'), set('a', 'b'), ['a']);
    expect([...r.visible]).toEqual(['a']);
    expect([...r.known]).toEqual(['a']);
  });
});
