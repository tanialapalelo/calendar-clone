import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';

import { intFromEnv } from '../common/config/urls';
import { GlobalLimiter } from '../common/rate-limit/global-limiter.service';
import { htmlToText } from '../common/security/html-to-text';
import { MailerService } from '../mailer/mailer.service';
import { PrismaService } from '../prisma/prisma.service';
import type { GuestEntry } from './dto/guest-list';
import { MAX_GUESTS } from './dto/guest-list';
import type { RSVP_VALUES } from './dto/rsvp.dto';
import { EVENT_SELECT, EventRow, EXCEPTION_SELECT } from './event-select';
import { buildIcs, IcsSource } from './ical';
import { GUEST_PERMISSIONS, permissionsOf, Viewer } from './access';

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
/** Emails one organizer can cause to one address in a day. */
const MAILS_PER_GUEST_PER_DAY = 20;
/** How many emails to one event's guests may be on their way at once. */
const PARALLEL_MAILS = 5;

export type Rsvp = (typeof RSVP_VALUES)[number];
export type Guest = { email: string; permissions?: string[] };
export type InviteResult = {
  email: string;
  invitationId?: string;
  error?: string;
};

/**
 * One entry per address: trimmed and lower-cased (addresses are not case
 * sensitive in practice, and users are stored lower-case), so the same person
 * typed twice is mailed once. Unknown permission names are dropped.
 */
export function uniqueGuests(guests: GuestEntry[]): Guest[] {
  const out = new Map<string, Guest>();
  for (const guest of guests) {
    const raw = typeof guest === 'string' ? { email: guest } : guest;
    const email = raw.email.trim().toLowerCase();
    if (out.has(email)) continue;
    const permissions = Array.isArray(raw.permissions)
      ? GUEST_PERMISSIONS.filter((p) =>
          (raw.permissions as unknown[]).includes(p),
        )
      : undefined;
    out.set(email, permissions ? { email, permissions } : { email });
  }
  return [...out.values()];
}

async function inBatches<T, R>(
  items: T[],
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += PARALLEL_MAILS) {
    out.push(
      ...(await Promise.all(items.slice(i, i + PARALLEL_MAILS).map(run))),
    );
  }
  return out;
}

/** Everything about the people invited to an event: who they are and what they are told. */
@Injectable()
export class GuestsService {
  private readonly logger = new Logger(GuestsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly mailer: MailerService,
    private readonly limiter: GlobalLimiter,
  ) {}

  /** Logs by error name only: driver messages can repeat titles and addresses. */
  private failed(what: string, err: unknown): void {
    this.logger.warn(
      `${what}: ${err instanceof Error ? err.name : 'unknown error'}`,
    );
  }

  /**
   * Emailing strangers is the most abusable thing the app does, so every
   * account has an hourly cap on how many addresses it can write to.
   */
  private takeQuota(userId: string, count: number): boolean {
    if (count === 0) return true;
    const perHour = intFromEnv('INVITES_PER_USER_PER_HOUR', 40);
    return (
      this.limiter.take(`invites:${userId}`, perHour, HOUR_MS, count) &&
      // The app's daily email is shared by everybody: one account gets a part.
      this.limiter.take(`invites-day:${userId}`, perHour * 3, DAY_MS, count)
    );
  }

  /** One sender cannot fill one inbox, however often an event changes. */
  private mayMail(ownerId: string, email: string): boolean {
    return this.limiter.take(
      `mail-to:${ownerId}:${email}`,
      MAILS_PER_GUEST_PER_DAY,
      DAY_MS,
    );
  }

  /**
   * Refuses up front, before anything is saved, when the cap is used up. Also
   * for people who are added without an email: the event shows up on their
   * calendar all the same.
   */
  reserve(viewer: Viewer, count: number): void {
    // Demo accounts only have their own events, whose guests are stored but
    // never told.
    if (viewer.isDemo) return;
    if (!this.takeQuota(viewer.id, count)) {
      throw new HttpException(
        'Too many invitations sent recently. Please try again later.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private async load(eventId: string): Promise<IcsSource | null> {
    const event = await this.prisma.event.findUnique({
      where: { id: eventId },
      select: EVENT_SELECT,
    });
    if (!event) return null;
    const exceptions = event.recurrenceRule
      ? await this.prisma.eventRecurrenceException.findMany({
          where: { eventId },
          select: EXCEPTION_SELECT,
        })
      : [];
    return { event, exceptions };
  }

  /** The invitation link works until the event is over, and at least a week. */
  private tokenExpiry(ev: EventRow): Date {
    const week = Date.now() + 7 * DAY_MS;
    const end = ev.recurrenceRule
      ? Date.now() + 365 * DAY_MS
      : ev.endAt.getTime() + DAY_MS;
    return new Date(
      Math.min(Math.max(week, end), Date.now() + 2 * 365 * DAY_MS),
    );
  }

  /** Which of the requested people are not on the list yet. */
  newcomers(ev: EventRow, requested: GuestEntry[]): Guest[] {
    const known = new Set(ev.attendees.map((a) => a.email));
    const owner = ev.calendar.owner.email;
    return uniqueGuests(requested).filter(
      (g) => !known.has(g.email) && g.email !== owner,
    );
  }

  /**
   * Adds people to an event and emails them. The caller has checked that the
   * viewer may, and has reserved the quota.
   */
  async add(
    eventId: string,
    guests: Guest[],
    opts: { mail?: boolean } = {},
  ): Promise<InviteResult[]> {
    const source = await this.load(eventId);
    if (!source) throw new NotFoundException('Event not found');
    const ev = source.event;
    const owner = ev.calendar.owner;
    // Someone who said no is not asked again: only they can change that.
    const saidNo = new Set(
      ev.attendees
        .filter((a) => a.hidden || a.rsvp === 'declined')
        .map((a) => a.email),
    );
    const people = guests.filter(
      (g) => g.email !== owner.email && !saidNo.has(g.email),
    );
    const refused = guests
      .filter((g) => saidNo.has(g.email))
      .map((g) => ({ email: g.email, error: 'This person said no' }));
    const known = new Set(ev.attendees.map((a) => a.email));
    if (new Set([...known, ...people.map((g) => g.email)]).size > MAX_GUESTS) {
      throw new BadRequestException(
        `An event can have at most ${MAX_GUESTS} guests`,
      );
    }
    for (const guest of people) {
      await this.prisma.eventAttendee.upsert({
        where: { eventId_email: { eventId, email: guest.email } },
        create: {
          eventId,
          email: guest.email,
          rsvp: 'needsAction',
          permissions: guest.permissions,
        },
        // Inviting someone again keeps their answer.
        update: guest.permissions ? { permissions: guest.permissions } : {},
      });
    }
    if (owner.isDemo) return people.map((g) => ({ email: g.email }));

    const invited = await inBatches(people, async ({ email }) => {
      try {
        const invitation = await this.prisma.invitation.create({
          data: {
            eventId,
            email,
            token: randomBytes(24).toString('hex'),
            expiresAt: this.tokenExpiry(ev),
          },
        });
        if (opts.mail === false || !this.mayMail(ev.calendar.ownerId, email))
          return { email, invitationId: invitation.id };
        const sent = await this.mailer.sendInvitation(
          this.mailEvent(ev),
          email,
          invitation.token,
          buildIcs([source], { method: 'REQUEST', attendee: email }),
        );
        await this.prisma.invitation.update({
          where: { id: invitation.id },
          data: sent
            ? { sentAt: new Date(), status: 'sent' }
            : { status: 'bounced' },
        });
        return { email, invitationId: invitation.id };
      } catch (err: unknown) {
        this.failed('Failed to invite a guest', err);
        return { email, error: 'Could not send this invitation' };
      }
    });
    return [...invited, ...refused];
  }

  /** The endpoint behind "invite people": explicit, so problems are reported. */
  async invite(viewer: Viewer, ev: EventRow, requested: GuestEntry[]) {
    if (viewer.isDemo || ev.calendar.owner.isDemo) {
      throw new ForbiddenException('Invitations are disabled in the demo');
    }
    const guests = uniqueGuests(requested);
    this.reserve(viewer, guests.length);
    return this.add(ev.id, guests);
  }

  /**
   * Makes the guest list match `requested`: adds, removes and changes
   * permissions. Returns the addresses that were added.
   */
  async sync(
    ev: EventRow,
    requested: GuestEntry[],
    opts: { mail: boolean; onlyAdd?: boolean },
  ): Promise<string[]> {
    const wanted = new Map(uniqueGuests(requested).map((g) => [g.email, g]));
    const added = this.newcomers(ev, requested);

    if (!opts.onlyAdd) {
      const removed = ev.attendees.filter((a) => !wanted.has(a.email));
      if (removed.length > 0) {
        await this.remove(
          ev,
          removed.map((a) => a.email),
          opts.mail,
        );
      }
      for (const a of ev.attendees) {
        const next = wanted.get(a.email)?.permissions;
        if (!next) continue;
        if (permissionsOf(a.permissions).join() === next.join()) continue;
        await this.prisma.eventAttendee.updateMany({
          where: { eventId: ev.id, email: a.email },
          data: { permissions: next },
        });
      }
    }
    if (added.length > 0) await this.add(ev.id, added, { mail: opts.mail });
    return added.map((g) => g.email);
  }

  private async remove(
    ev: EventRow,
    emails: string[],
    mail: boolean,
  ): Promise<void> {
    if (mail) await this.notifyCancelled(ev, emails);
    await this.prisma.$transaction([
      this.prisma.eventAttendee.deleteMany({
        where: { eventId: ev.id, email: { in: emails } },
      }),
      // Their link must stop working too.
      this.prisma.invitation.deleteMany({
        where: { eventId: ev.id, email: { in: emails } },
      }),
    ]);
  }

  /** The fields an email shows. The description is rich text, so it is flattened. */
  private mailEvent(ev: EventRow) {
    return {
      id: ev.id,
      title: ev.title,
      startAt: ev.startAt,
      endAt: ev.endAt,
      allDay: ev.allDay,
      startDate: ev.startDate,
      endDate: ev.endDate,
      timeZone: ev.timeZone,
      location: ev.location,
      description: ev.description ? htmlToText(ev.description) : null,
    };
  }

  private isOver(ev: EventRow): boolean {
    return !ev.recurrenceRule && ev.endAt.getTime() < Date.now();
  }

  /** Emails the change to everyone who was already invited. Never fails an edit. */
  async notifyUpdated(
    viewer: Viewer,
    eventId: string,
    except: string[] = [],
  ): Promise<void> {
    try {
      const source = await this.load(eventId);
      if (!source) return;
      const ev = source.event;
      if (ev.calendar.owner.isDemo || this.isOver(ev)) return;
      const people = ev.attendees.filter(
        (a) =>
          a.rsvp !== 'declined' &&
          a.email !== viewer.email &&
          !except.includes(a.email),
      );
      if (people.length === 0 || !this.takeQuota(viewer.id, people.length)) {
        return;
      }
      await inBatches(people, async ({ email }) => {
        if (!this.mayMail(ev.calendar.ownerId, email)) return;
        const token = await this.tokenFor(ev, email);
        await this.mailer.sendEventUpdate(
          this.mailEvent(ev),
          email,
          token,
          buildIcs([source], { method: 'REQUEST', attendee: email }),
        );
      });
    } catch (err: unknown) {
      this.failed('Failed to tell guests about a change', err);
    }
  }

  private async tokenFor(ev: EventRow, email: string): Promise<string> {
    const existing = await this.prisma.invitation.findFirst({
      where: { eventId: ev.id, email },
      orderBy: { createdAt: 'desc' },
      select: { id: true, token: true },
    });
    const expiresAt = this.tokenExpiry(ev);
    if (existing) {
      await this.prisma.invitation.update({
        where: { id: existing.id },
        data: { expiresAt },
      });
      return existing.token;
    }
    const token = randomBytes(24).toString('hex');
    await this.prisma.invitation.create({
      data: { eventId: ev.id, email, token, expiresAt },
    });
    return token;
  }

  /** Emails a cancellation. Pass addresses to tell only those people. */
  async notifyCancelled(ev: EventRow, only?: string[]): Promise<void> {
    if (ev.calendar.owner.isDemo || this.isOver(ev)) return;
    const people = ev.attendees.filter((a) =>
      only ? only.includes(a.email) : a.rsvp !== 'declined',
    );
    if (
      people.length === 0 ||
      !this.takeQuota(ev.calendar.ownerId, people.length)
    ) {
      return;
    }
    await inBatches(people, async ({ email }) => {
      try {
        await this.mailer.sendCancellation(
          this.mailEvent(ev),
          email,
          buildIcs(
            [
              {
                event: { ...ev, sequence: ev.sequence + 1 },
                exceptions: [],
              },
            ],
            { method: 'CANCEL', attendee: email },
          ),
        );
      } catch (err: unknown) {
        this.failed('Failed to send a cancellation', err);
      }
    });
  }

  // ── The guest's side ────────────────────────────────────────────────

  private async byToken(token: string) {
    const inv = await this.prisma.invitation.findUnique({
      where: { token },
      select: {
        id: true,
        eventId: true,
        email: true,
        expiresAt: true,
        event: { select: { deletedAt: true } },
      },
    });
    if (!inv || inv.event.deletedAt)
      throw new NotFoundException('Invitation not found');
    if (inv.expiresAt.getTime() < Date.now())
      throw new BadRequestException('Invitation expired');
    return inv;
  }

  /** What the answer page shows: only what the invitation email said already. */
  async invitationDetails(token: string) {
    const inv = await this.byToken(token);
    const source = await this.load(inv.eventId);
    if (!source) throw new NotFoundException('Invitation not found');
    const ev = source.event;
    return {
      title: ev.title,
      location: ev.location,
      description: ev.description ? htmlToText(ev.description) : null,
      startAt: ev.startAt,
      endAt: ev.endAt,
      allDay: ev.allDay,
      startDate: ev.startDate,
      endDate: ev.endDate,
      timeZone: ev.timeZone,
      recurrenceRule: ev.recurrenceRule,
      organizer: ev.calendar.owner.name ?? ev.calendar.owner.email,
      rsvp:
        ev.attendees.find((a) => a.email === inv.email)?.rsvp ?? 'needsAction',
    };
  }

  async getIcsForToken(token: string): Promise<string> {
    const inv = await this.byToken(token);
    const source = await this.load(inv.eventId);
    if (!source) throw new NotFoundException('Invitation not found');
    return buildIcs([source], { method: 'REQUEST', attendee: inv.email });
  }

  async rsvpByToken(token: string, rsvp: Rsvp) {
    const inv = await this.byToken(token);
    const updatedCount = await this.answer(inv.eventId, inv.email, rsvp);
    await this.prisma.invitation.update({
      where: { id: inv.id },
      data: { status: 'delivered' },
    });
    return { ok: true, updatedCount };
  }

  async answer(eventId: string, email: string, rsvp: Rsvp): Promise<number> {
    const { count } = await this.prisma.eventAttendee.updateMany({
      where: { eventId, email },
      // Saying yes to something removed earlier puts it back on the calendar.
      data: { rsvp, ...(rsvp === 'declined' ? {} : { hidden: false }) },
    });
    if (rsvp === 'declined') await this.releaseBooking(eventId, email);
    return count;
  }

  /** "Remove from my calendar" for a guest: declines, and stops showing it. */
  async leave(eventId: string, email: string): Promise<void> {
    await this.prisma.eventAttendee.updateMany({
      where: { eventId, email },
      data: { rsvp: 'declined', hidden: true },
    });
    await this.releaseBooking(eventId, email);
  }

  /** When the person who booked a time cancels, the time is free again. */
  private async releaseBooking(eventId: string, email: string): Promise<void> {
    const source = await this.load(eventId);
    const ev = source?.event;
    if (!ev?.bookedBy || ev.bookedBy !== email) return;
    await this.prisma.event.update({
      where: { id: eventId },
      data: { deletedAt: new Date(), sequence: { increment: 1 } },
    });
    await this.mailer.sendCancellation(
      this.mailEvent(ev),
      ev.calendar.owner.email,
    );
  }

  /** Emails both sides of a new booking. The booking stands even if this fails. */
  async confirmBooking(
    eventId: string,
    email: string,
    name: string,
  ): Promise<void> {
    try {
      const source = await this.load(eventId);
      if (!source) return;
      const ev = source.event;
      const token = await this.tokenFor(ev, email);
      await this.mailer.sendBookingConfirmation(
        this.mailEvent(ev),
        email,
        token,
        buildIcs([source], { method: 'REQUEST', attendee: email }),
      );
      await this.mailer.sendBookingNotice(
        this.mailEvent(ev),
        ev.calendar.owner.email,
        name,
      );
    } catch (err: unknown) {
      this.failed('Failed to confirm a booking by email', err);
    }
  }

  /** Copies the guest list, answers included, to the second half of a split series. */
  copyData(ev: EventRow): Prisma.EventAttendeeCreateManyEventInput[] {
    return ev.attendees.map((a) => ({
      email: a.email,
      name: a.name,
      rsvp: a.rsvp,
      permissions: a.permissions ?? undefined,
      hidden: a.hidden,
    }));
  }
}
