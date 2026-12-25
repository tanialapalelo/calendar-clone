'use client';

export function EventPageShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-[var(--bg-surface)]">
      <div className="w-full flex-1 px-4 py-6">{children}</div>
    </div>
  );
}
