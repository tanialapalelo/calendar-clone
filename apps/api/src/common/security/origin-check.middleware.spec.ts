import type { Request, Response } from 'express';
import { originCheck } from './origin-check.middleware';

function run(
  method: string,
  headers: Record<string, string>,
  allowed = ['https://calendar.example.com'],
) {
  const req = { method, headers } as unknown as Request;
  let status: number | undefined;
  const res = {
    status(code: number) {
      status = code;
      return this;
    },
    json() {
      return this;
    },
  } as unknown as Response;
  let called = false;
  originCheck(allowed)(req, res, () => {
    called = true;
  });
  return { called, status };
}

describe('originCheck', () => {
  it('lets safe methods through whatever the origin', () => {
    expect(run('GET', { origin: 'https://evil.example' }).called).toBe(true);
    expect(run('HEAD', {}).called).toBe(true);
    expect(run('OPTIONS', { origin: 'https://evil.example' }).called).toBe(
      true,
    );
  });

  it('allows a mutation from an allowed origin', () => {
    expect(run('POST', { origin: 'https://calendar.example.com' }).called).toBe(
      true,
    );
  });

  it('rejects a mutation from another origin', () => {
    const r = run('DELETE', { origin: 'https://evil.example' });
    expect(r.called).toBe(false);
    expect(r.status).toBe(403);
  });

  it('rejects the opaque null origin', () => {
    expect(run('POST', { origin: 'null' }).status).toBe(403);
  });

  it('rejects a cross-site mutation that sends no Origin', () => {
    const r = run('PATCH', { 'sec-fetch-site': 'cross-site' });
    expect(r.status).toBe(403);
  });

  it('allows same-origin fetch metadata and header-less API clients', () => {
    expect(run('POST', { 'sec-fetch-site': 'same-origin' }).called).toBe(true);
    expect(run('POST', {}).called).toBe(true);
  });
});
