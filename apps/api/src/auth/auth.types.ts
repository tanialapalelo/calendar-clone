import type { Request } from 'express';

/** What the guard attaches to the request after the session checks out. */
export type AuthUser = {
  sub: string; // User.id
  email: string;
  name?: string;
  /** Per-visit demo account: no real address, no outbound email. */
  isDemo: boolean;
};

export type RequestWithUser = Request & { user?: AuthUser };
