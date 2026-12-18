import { describe, expect, it } from 'vitest';
import { dayPopoverPlacement } from './day-popover-position';

const rect = (left: number, top: number, width = 120, height = 24) =>
  ({ left, top, width, height, right: left + width, bottom: top + height }) as DOMRect;

describe('dayPopoverPlacement', () => {
  it('centres the popover on the cell that was clicked', () => {
    const p = dayPopoverPlacement(rect(600, 300), { width: 1440, height: 900 });
    expect(p.width).toBe(250);
    expect(p.left).toBe(660 - 125);
  });

  it('keeps the popover inside the viewport at either edge', () => {
    const vp = { width: 1440, height: 900 };
    expect(dayPopoverPlacement(rect(0, 300, 100), vp).left).toBe(8);
    const right = dayPopoverPlacement(rect(1340, 300, 100), vp);
    expect(right.left + right.width).toBeLessThanOrEqual(1440 - 8);
  });

  it('never grows past the bottom of the screen, so a long list scrolls inside it', () => {
    const vp = { width: 1440, height: 800 };
    const p = dayPopoverPlacement(rect(600, 700), vp);
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(800 - 8);
    expect(p.maxHeight).toBeGreaterThanOrEqual(200);
  });

  it('fits a phone: nearly full width, still on screen', () => {
    const p = dayPopoverPlacement(rect(300, 200, 50), { width: 390, height: 844 });
    expect(p.width).toBe(260);
    expect(p.left).toBeGreaterThanOrEqual(8);
    expect(p.left + p.width).toBeLessThanOrEqual(390 - 8);
  });
});
