import { sanitizePath } from './sanitize-path';

describe('sanitizePath', () => {
  it('drops the query string', () => {
    expect(sanitizePath('/v1/events?from=2026-01-01&q=dentist')).toBe(
      '/v1/events',
    );
  });

  it('masks invitation tokens in the path', () => {
    expect(sanitizePath('/v1/invitations/abcdef0123456789/rsvp')).toBe(
      '/v1/invitations/:token/rsvp',
    );
    expect(sanitizePath('/v1/invitations/abcdef0123456789/ics')).toBe(
      '/v1/invitations/:token/ics',
    );
  });

  it('leaves ordinary paths alone', () => {
    expect(sanitizePath('/v1/events/cmabc123')).toBe('/v1/events/cmabc123');
    expect(sanitizePath('/v1/health')).toBe('/v1/health');
  });

  it('copes with undefined and empty input', () => {
    expect(sanitizePath(undefined)).toBe('');
    expect(sanitizePath('')).toBe('');
  });
});
