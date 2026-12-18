import { formatEventWhen } from './format-when';
import { Injectable, Logger } from '@nestjs/common';
import type { Event } from '@prisma/client';
import { frontendUrl, intFromEnv } from '../common/config/urls';
import { GlobalLimiter } from '../common/rate-limit/global-limiter.service';
import { escapeHtml } from '../common/security/escape-html';
import { isSuppressedRecipient } from './recipient';

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_BREVO_URL = 'https://api.brevo.com/v3/smtp/email';
const SEND_TIMEOUT_MS = 10_000;

type Message = {
  to: string;
  subject: string;
  html: string;
  text: string;
  ics?: string;
};

/**
 * Sends email through the Brevo HTTP API (HTTPS, port 443). There is no SMTP
 * path on purpose: the server's provider blocks it, and one transport is one
 * thing to secure and monitor.
 *
 * Safety rules, all enforced here so no caller can forget them:
 *   - unroutable addresses (demo accounts and placeholders) get nothing,
 *   - a global daily cap (MAIL_DAILY_LIMIT) protects the sender reputation,
 *   - every interpolated value is HTML-escaped,
 *   - recipient addresses are never written to the logs.
 *
 * Without BREVO_API_KEY: development logs that a mail would go out and reports
 * success; production reports failure and never pretends it sent.
 */
@Injectable()
export class MailerService {
  private readonly logger = new Logger(MailerService.name);

  constructor(private readonly limiter: GlobalLimiter) {
    if (process.env.NODE_ENV === 'production' && !process.env.BREVO_API_KEY) {
      this.logger.warn('BREVO_API_KEY is not set: no email will be sent');
    }
  }

  private dailyLimit(): number {
    return intFromEnv('MAIL_DAILY_LIMIT', 300);
  }

  /** True while the daily cap still allows another email. Consumes nothing. */
  hasCapacity(): boolean {
    return this.limiter.hasCapacity('mail-daily', this.dailyLimit(), DAY_MS);
  }

  private async deliver(msg: Message): Promise<boolean> {
    if (isSuppressedRecipient(msg.to)) {
      this.logger.debug('mail suppressed: recipient is not deliverable');
      return false;
    }
    if (!this.limiter.take('mail-daily', this.dailyLimit(), DAY_MS)) {
      this.logger.warn('mail not sent: daily limit reached');
      return false;
    }

    const apiKey = process.env.BREVO_API_KEY;
    if (!apiKey) {
      if (process.env.NODE_ENV === 'production') return false;
      this.logger.log(`[dev] mail not sent (no BREVO_API_KEY): ${msg.subject}`);
      return true;
    }

    const body: Record<string, unknown> = {
      sender: this.sender(),
      to: [{ email: msg.to }],
      subject: msg.subject,
      htmlContent: msg.html,
      textContent: msg.text,
    };
    if (msg.ics) {
      body.attachment = [
        {
          content: Buffer.from(msg.ics).toString('base64'),
          name: 'invite.ics',
        },
      ];
    }

    try {
      const res = await fetch(process.env.BREVO_API_URL || DEFAULT_BREVO_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'api-key': apiKey },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(SEND_TIMEOUT_MS),
      });
      if (!res.ok) {
        // The status is enough to act on. The response body can repeat the
        // recipient address, so it is not logged.
        this.logger.error(`Brevo send failed with status ${res.status}`);
        return false;
      }
      this.logger.log('mail sent');
      return true;
    } catch (err: unknown) {
      this.logger.error(
        `Brevo send failed: ${err instanceof Error ? err.name : 'unknown error'}`,
      );
      return false;
    }
  }

  /** MAIL_FROM is "Name <address>" or just an address. */
  private sender(): { name: string; email: string } {
    const from = process.env.MAIL_FROM ?? 'no-reply@example.com';
    const match = from.match(/^"?([^"<]+?)"?\s*<([^>]+)>$/);
    return match
      ? { name: match[1].trim(), email: match[2].trim() }
      : { name: 'Calendar', email: from.trim() };
  }

  async sendInvitation(
    ev: Partial<Event>,
    toEmail: string,
    token: string,
    ics?: string,
  ): Promise<boolean> {
    const frontend = frontendUrl();
    const rsvpUrl = `${frontend}/invitations/${encodeURIComponent(token)}`;
    const icsUrl = `${frontend}/v1/invitations/${encodeURIComponent(token)}/ics`;
    const title = oneLine(ev.title ?? 'Event');
    // The invitation is the only place an invitee reads when and where it is.
    const when =
      ev.startAt && ev.endAt
        ? formatEventWhen({
            startAt: ev.startAt,
            endAt: ev.endAt,
            allDay: ev.allDay,
            startDate: ev.startDate,
            endDate: ev.endDate,
            timeZone: ev.timeZone,
          })
        : null;
    const where = ev.location ? oneLine(ev.location) : null;

    const text =
      `You're invited to ${title}\n\n` +
      (when ? `When: ${when}\n` : '') +
      (where ? `Where: ${where}\n` : '') +
      (when || where ? '\n' : '') +
      `Respond: ${rsvpUrl}\n\n` +
      `Download calendar file: ${icsUrl}`;

    const html =
      `<p>You're invited to <strong>${escapeHtml(title)}</strong>.</p>` +
      (when ? `<p>When: ${escapeHtml(when)}</p>` : '') +
      (where ? `<p>Where: ${escapeHtml(where)}</p>` : '') +
      `<p><a href="${escapeHtml(rsvpUrl)}">Respond to this invitation</a></p>` +
      `<p>If your mail client doesn't add the event automatically, ` +
      `<a href="${escapeHtml(icsUrl)}">download the .ics file</a>.</p>`;

    return this.deliver({
      to: toEmail,
      subject: `Invitation: ${title}`,
      html,
      text,
      ics,
    });
  }

  async sendReminder(
    event: {
      id: string;
      title: string;
      startAt: Date;
      endAt: Date;
      allDay?: boolean | null;
      startDate?: Date | null;
      endDate?: Date | null;
      timeZone?: string | null;
      location: string | null;
    },
    toEmail: string,
    notification: { amount: number; unit: string; anchor?: string },
  ): Promise<boolean> {
    // The web route is /events/edit/[id].
    const eventUrl = `${frontendUrl()}/events/edit/${encodeURIComponent(event.id)}`;

    const anchorLabel = notification.anchor === 'end' ? 'ends' : 'starts';
    const whenLabel = `${notification.amount} ${notification.unit} before it ${anchorLabel}`;
    const startLabel = formatEventWhen(event);
    const title = oneLine(event.title);

    const text =
      `${title}\n\n` +
      `When: ${startLabel}\n` +
      (event.location ? `Location: ${oneLine(event.location)}\n` : '') +
      `\nThis reminder was scheduled for ${whenLabel}.\n\n` +
      `View event: ${eventUrl}`;

    const html =
      `<p><strong>${escapeHtml(title)}</strong></p>` +
      `<p>When: ${escapeHtml(startLabel)}</p>` +
      (event.location
        ? `<p>Location: ${escapeHtml(oneLine(event.location))}</p>`
        : '') +
      `<p>This reminder was scheduled for ${escapeHtml(whenLabel)}.</p>` +
      `<p><a href="${escapeHtml(eventUrl)}">View event</a></p>`;

    return this.deliver({
      to: toEmail,
      subject: `Reminder: ${title}`,
      html,
      text,
    });
  }
}

/** Collapses line breaks so user text cannot break out of a subject or a text line. */
function oneLine(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}
