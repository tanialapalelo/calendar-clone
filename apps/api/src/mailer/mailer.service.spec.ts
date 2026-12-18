import { createServer, type IncomingMessage, type Server } from 'http';
import type { AddressInfo } from 'net';
import { MailerService } from './mailer.service';
import { GlobalLimiter } from '../common/rate-limit/global-limiter.service';

type Captured = { headers: IncomingMessage['headers']; body: any };

describe('MailerService', () => {
  const event = {
    id: 'evt_1',
    title: 'Team sync',
    startAt: new Date('2026-07-19T12:30:00.000Z'),
    endAt: new Date('2026-07-19T13:00:00.000Z'),
    location: 'Room 4',
  };

  let server: Server;
  let captured: Captured[];
  let respondWith = 201;
  const saved = { ...process.env };

  beforeAll(async () => {
    server = createServer((req, res) => {
      let raw = '';
      req.on('data', (c) => (raw += c));
      req.on('end', () => {
        captured.push({ headers: req.headers, body: JSON.parse(raw) });
        res.statusCode = respondWith;
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ messageId: 'x' }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  });

  afterAll(async () => {
    await new Promise((r) => server.close(r));
  });

  beforeEach(() => {
    captured = [];
    respondWith = 201;
    process.env = { ...saved };
    process.env.BREVO_API_KEY = 'test-key';
    process.env.BREVO_API_URL = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v3/smtp/email`;
    process.env.MAIL_FROM = 'Calendar App <hello@mail.example.com>';
    process.env.FRONTEND_URL = 'https://calendar.example.com';
  });

  afterEach(() => {
    process.env = { ...saved };
  });

  const mailer = () => new MailerService(new GlobalLimiter());

  it('posts a reminder to the Brevo HTTP API with the configured sender', async () => {
    const ok = await mailer().sendReminder(event, 'owner@example.com', {
      amount: 30,
      unit: 'minutes',
    });
    expect(ok).toBe(true);
    expect(captured).toHaveLength(1);
    expect(captured[0].headers['api-key']).toBe('test-key');
    expect(captured[0].body.sender).toEqual({
      name: 'Calendar App',
      email: 'hello@mail.example.com',
    });
    expect(captured[0].body.to).toEqual([{ email: 'owner@example.com' }]);
    expect(captured[0].body.subject).toBe('Reminder: Team sync');
  });

  it('links the reminder to the real edit route', async () => {
    await mailer().sendReminder(event, 'owner@example.com', {
      amount: 30,
      unit: 'minutes',
    });
    const { htmlContent, textContent } = captured[0].body;
    expect(htmlContent).toContain(
      'https://calendar.example.com/events/edit/evt_1',
    );
    expect(textContent).toContain(
      'https://calendar.example.com/events/edit/evt_1',
    );
    expect(htmlContent).not.toContain('/events/evt_1/edit');
  });

  it('escapes event text so a title cannot inject HTML into the email', async () => {
    await mailer().sendReminder(
      {
        ...event,
        title: '<img src=x onerror=alert(1)>',
        location: '"><b>x</b>',
      },
      'owner@example.com',
      { amount: 5, unit: 'minutes' },
    );
    const html: string = captured[0].body.htmlContent;
    expect(html).not.toContain('<img');
    expect(html).not.toContain('<b>x</b>');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('escapes the invitation HTML and keeps line breaks out of the subject', async () => {
    await mailer().sendInvitation(
      { id: 'e', title: 'Hi\r\nBcc: x@y.z <script>' },
      'guest@example.com',
      'tok123',
    );
    const body = captured[0].body;
    expect(body.subject).not.toMatch(/[\r\n]/);
    expect(body.htmlContent).not.toContain('<script>');
    expect(body.htmlContent).toContain(
      'https://calendar.example.com/invitations/tok123',
    );
  });

  it('tells the invitee when and where, in the event time zone', async () => {
    await mailer().sendInvitation(
      {
        id: 'e',
        title: 'Planning',
        startAt: new Date('2026-07-19T12:30:00.000Z'),
        endAt: new Date('2026-07-19T13:30:00.000Z'),
        allDay: false,
        timeZone: 'Asia/Jakarta',
        location: 'Room <1>',
      },
      'guest@example.com',
      'tok',
    );
    const body = captured[0].body;
    const when = 'Sun, Jul 19, 2026, 7:30 PM to 8:30 PM (Asia/Jakarta)';
    expect(body.textContent).toContain(`When: ${when}`);
    expect(body.textContent).toContain('Where: Room <1>');
    expect(body.htmlContent).toContain(`When: ${when}`);
    expect(body.htmlContent).toContain('Where: Room &lt;1&gt;');
  });

  it('shows the reminder time as a readable local time, not a raw timestamp', async () => {
    await mailer().sendReminder(
      { ...event, timeZone: 'America/New_York' },
      'owner@example.com',
      { amount: 30, unit: 'minutes' },
    );
    const { textContent } = captured[0].body;
    expect(textContent).toContain('(America/New_York)');
    expect(textContent).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:/);
  });

  it('attaches the calendar file when one is given', async () => {
    await mailer().sendInvitation(
      { id: 'e', title: 'T' },
      'g@example.com',
      't',
      'BEGIN:VCALENDAR',
    );
    expect(captured[0].body.attachment[0]).toMatchObject({
      name: 'invite.ics',
    });
  });

  it('sends nothing to demo or placeholder addresses', async () => {
    const m = mailer();
    expect(
      await m.sendReminder(event, 'demo-1@demo.invalid', {
        amount: 1,
        unit: 'minutes',
      }),
    ).toBe(false);
    expect(
      await m.sendInvitation(
        { id: 'e', title: 'T' },
        'google-1@no-email.local',
        't',
      ),
    ).toBe(false);
    expect(captured).toHaveLength(0);
  });

  it('stops at the daily cap and reports it through hasCapacity', async () => {
    process.env.MAIL_DAILY_LIMIT = '2';
    const m = mailer();
    const n = { amount: 1, unit: 'minutes' };
    expect(m.hasCapacity()).toBe(true);
    expect(await m.sendReminder(event, 'a@example.com', n)).toBe(true);
    expect(await m.sendReminder(event, 'b@example.com', n)).toBe(true);
    expect(m.hasCapacity()).toBe(false);
    expect(await m.sendReminder(event, 'c@example.com', n)).toBe(false);
    expect(captured).toHaveLength(2);
  });

  it('returns false, without throwing, when Brevo refuses', async () => {
    respondWith = 401;
    const ok = await mailer().sendReminder(event, 'a@example.com', {
      amount: 1,
      unit: 'minutes',
    });
    expect(ok).toBe(false);
  });

  it('returns false when Brevo cannot be reached', async () => {
    process.env.BREVO_API_URL = 'http://127.0.0.1:1/unreachable';
    const ok = await mailer().sendReminder(event, 'a@example.com', {
      amount: 1,
      unit: 'minutes',
    });
    expect(ok).toBe(false);
  });

  it('without an API key it logs in development and sends nothing', async () => {
    delete process.env.BREVO_API_KEY;
    process.env.NODE_ENV = 'development';
    const ok = await mailer().sendReminder(event, 'a@example.com', {
      amount: 1,
      unit: 'minutes',
    });
    expect(ok).toBe(true);
    expect(captured).toHaveLength(0);
  });

  it('without an API key in production it refuses to pretend it sent', async () => {
    delete process.env.BREVO_API_KEY;
    process.env.NODE_ENV = 'production';
    const ok = await mailer().sendReminder(event, 'a@example.com', {
      amount: 1,
      unit: 'minutes',
    });
    expect(ok).toBe(false);
  });
});
