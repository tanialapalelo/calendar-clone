'use client';

import { ArrowLeftIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useCurrentUser } from '@/lib/auth/useCurrentUser';

/** The pages beside the calendar: a title, a way back, and signed-in people only. */
export function PageFrame(props: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const { status } = useCurrentUser();
  useEffect(() => {
    if (status === 'unauthenticated') router.replace('/login');
  }, [status, router]);

  return (
    <div className="min-h-dvh bg-[var(--bg-surface)] text-[var(--gcal-text)]">
      <header className="flex items-center gap-2 border-b border-[var(--gcal-border)] px-3 py-2.5 sm:px-6">
        <Link
          href="/"
          aria-label="Back to calendar"
          className="flex h-10 w-10 items-center justify-center rounded-full hover:bg-[var(--gcal-bg-hover)]"
        >
          <ArrowLeftIcon size={20} aria-hidden="true" />
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-xl">{props.title}</h1>
        {props.action}
      </header>
      <main className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
        {status === 'authenticated' && props.children}
      </main>
    </div>
  );
}
