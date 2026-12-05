import { GlobalLimiter } from './global-limiter.service';

describe('GlobalLimiter', () => {
  it('allows up to the limit inside one window, then refuses', () => {
    let now = 1_000;
    const limiter = new GlobalLimiter(() => now);
    expect(limiter.take('demo', 2, 60_000)).toBe(true);
    expect(limiter.take('demo', 2, 60_000)).toBe(true);
    expect(limiter.take('demo', 2, 60_000)).toBe(false);
    now += 59_000;
    expect(limiter.take('demo', 2, 60_000)).toBe(false);
  });

  it('starts a fresh window once the old one has ended', () => {
    let now = 1_000;
    const limiter = new GlobalLimiter(() => now);
    limiter.take('demo', 1, 60_000);
    expect(limiter.take('demo', 1, 60_000)).toBe(false);
    now += 60_001;
    expect(limiter.take('demo', 1, 60_000)).toBe(true);
  });

  it('keeps separate counters per key', () => {
    const limiter = new GlobalLimiter(() => 0);
    expect(limiter.take('a', 1, 1000)).toBe(true);
    expect(limiter.take('b', 1, 1000)).toBe(true);
    expect(limiter.take('a', 1, 1000)).toBe(false);
  });

  it('peek reports capacity without consuming it', () => {
    const limiter = new GlobalLimiter(() => 0);
    expect(limiter.hasCapacity('x', 1, 1000)).toBe(true);
    expect(limiter.hasCapacity('x', 1, 1000)).toBe(true);
    limiter.take('x', 1, 1000);
    expect(limiter.hasCapacity('x', 1, 1000)).toBe(false);
  });

  it('forgets expired keys so memory does not grow without bound', () => {
    let now = 0;
    const limiter = new GlobalLimiter(() => now);
    for (let i = 0; i < 50; i++) limiter.take(`k${i}`, 1, 1000);
    now = 10_000;
    limiter.take('fresh', 1, 1000);
    expect(limiter.size()).toBe(1);
  });
});

describe('GlobalLimiter cost', () => {
  it('counts several units at once and refuses a request that would overshoot', () => {
    const limiter = new GlobalLimiter(() => 0);
    expect(limiter.take('mail', 5, 1000, 3)).toBe(true);
    expect(limiter.take('mail', 5, 1000, 3)).toBe(false); // 3 + 3 > 5, nothing counted
    expect(limiter.take('mail', 5, 1000, 2)).toBe(true); // 3 + 2 = 5
    expect(limiter.take('mail', 5, 1000, 1)).toBe(false);
  });
});
