import { Injectable } from '@nestjs/common';

type Window = { count: number; resetAt: number };

/**
 * Process-wide fixed-window counters, for limits that must hold across ALL
 * visitors (for example "at most N demo accounts per hour", "at most N emails
 * per day"). Per-visitor limits live in the throttler guard instead.
 *
 * In memory on purpose: the stack runs a single API instance, and a restart
 * only resets the counters. The limits that protect money or reputation (the
 * mail provider's own daily cap) are enforced there as well.
 */
@Injectable()
export class GlobalLimiter {
  private readonly windows = new Map<string, Window>();

  constructor(private readonly now: () => number = Date.now) {}

  /**
   * Counts `cost` uses (default one). Returns false, counting nothing, when
   * that would go over the limit.
   */
  take(key: string, limit: number, windowMs: number, cost = 1): boolean {
    const w = this.current(key, windowMs);
    if (w.count + cost > limit) return false;
    w.count += cost;
    return true;
  }

  /** True while at least one more use would be allowed. Consumes nothing. */
  hasCapacity(key: string, limit: number, windowMs: number): boolean {
    return this.current(key, windowMs).count < limit;
  }

  size(): number {
    return this.windows.size;
  }

  private current(key: string, windowMs: number): Window {
    const t = this.now();
    this.sweep(t);
    let w = this.windows.get(key);
    if (!w || w.resetAt <= t) {
      w = { count: 0, resetAt: t + windowMs };
      this.windows.set(key, w);
    }
    return w;
  }

  /** Drops finished windows so per-user keys cannot pile up forever. */
  private sweep(t: number): void {
    for (const [key, w] of this.windows) {
      if (w.resetAt <= t) this.windows.delete(key);
    }
  }
}
