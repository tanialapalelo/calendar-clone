import { NextResponse } from 'next/server';

// Liveness for the container health check and uptime monitors. No database,
// no cookies, nothing cacheable.
export const dynamic = 'force-dynamic';

export function GET() {
  return NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
}
