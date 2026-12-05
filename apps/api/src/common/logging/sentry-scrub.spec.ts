import type { ErrorEvent } from '@sentry/node';
import { scrubSentryEvent } from './sentry-scrub';

describe('scrubSentryEvent', () => {
  const dirty = (): ErrorEvent => ({
    type: undefined,
    user: { email: 'a@b.c', ip_address: '1.2.3.4' },
    server_name: 'host-1',
    request: {
      url: 'https://calendar.example.com/v1/invitations/SECRETTOKEN/rsvp?x=1',
      query_string: 'q=dentist',
      cookies: { session: 'abc' },
      headers: {
        cookie: 'session=abc',
        authorization: 'Bearer x',
        'user-agent': 'ua',
      },
      data: { title: 'Therapy at 5', emails: ['friend@example.com'] },
      method: 'POST',
    },
    exception: {
      values: [
        {
          type: 'PrismaClientKnownRequestError',
          value:
            'Invalid `prisma.user.create()` invocation: email: "friend@example.com"',
        },
        { type: 'Error', value: 'boom' },
      ],
    },
  });

  it('removes personal data from the request', () => {
    const out = scrubSentryEvent(dirty())!;
    expect(out.request?.cookies).toBeUndefined();
    expect(out.request?.headers).toBeUndefined();
    expect(out.request?.data).toBeUndefined();
    expect(out.request?.query_string).toBeUndefined();
    expect(out.user).toBeUndefined();
  });

  it('keeps a route-level URL without the token or query', () => {
    const out = scrubSentryEvent(dirty())!;
    expect(out.request?.url).toBe(
      'https://calendar.example.com/v1/invitations/:token/rsvp',
    );
    expect(out.request?.method).toBe('POST');
  });

  it('redacts database error messages, which can echo submitted values', () => {
    const out = scrubSentryEvent(dirty())!;
    expect(out.exception?.values?.[0].value).toBe(
      '[database error message removed]',
    );
    expect(out.exception?.values?.[1].value).toBe('boom');
    expect(JSON.stringify(out)).not.toContain('friend@example.com');
  });

  it('copes with an event that has no request', () => {
    expect(
      scrubSentryEvent({ message: 'x' } as unknown as ErrorEvent),
    ).toBeTruthy();
  });
});
