'use client';

import { useEffect } from 'react';
import { forget } from '@/lib/auth/forget';

/** On the sign-in page: a session can also end by itself, or in another tab. */
export function ForgetOnMount() {
  useEffect(forget, []);
  return null;
}
