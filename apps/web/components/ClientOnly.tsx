'use client';

import { useSyncExternalStore, type ReactNode } from 'react';

const subscribe = () => () => {};

/**
 * Renders its children in the browser only.
 *
 * For pages whose first paint depends on "now" in the visitor's time zone: the
 * server runs in UTC, so the today highlight, the title and the date in the
 * logo can differ from what the browser computes, and React then either throws
 * a hydration error or, for an attribute such as a class, keeps the server's
 * wrong value. There is nothing to gain from server HTML here, since the
 * events are fetched by the browser after sign-in.
 */
export function ClientOnly({
  children,
  fallback = null,
}: {
  children: ReactNode;
  fallback?: ReactNode;
}) {
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  return mounted ? children : fallback;
}
