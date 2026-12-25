import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AppointmentSchedule, Prisma } from '@prisma/client';
import { randomBytes } from 'crypto';
import { CalendarsService } from '../calendars/calendars.service';
import { GlobalLimiter } from '../common/rate-limit/global-limiter.service';
import { escapeHtml } from '../common/security/escape-html';
import { EventsService } from '../events/events.service';
import { GuestsService } from '../events/guests.service';
import { PrismaService } from '../prisma/prisma.service';
import { Availability, openSlots } from './availability';
import type {
  BookDto,
  CreateScheduleDto,
  UpdateScheduleDto,
} from './dto/booking.dto';

const DAY_MS = 86_400_000;
const MAX_SCHEDULES = 20;
/** Bookings one owner takes per day, whoever makes them. */
const MAX_BOOKINGS_PER_DAY = 50;

const SCHEDULE_SELECT = {
  id: true,
  calendarId: true,
  slug: true,
  title: true,
  description: true,
  location: true,
  durationMin: true,
  bufferMin: true,
  minNoticeMin: true,
  maxDaysAhead: true,
  timeZone: true,
  availability: true,
  active: true,
  createdAt: true,
} satisfies Prisma.AppointmentScheduleSelect;

type PublicSchedule = AppointmentSchedule & {
  owner: { id: string; email: string; name: string | null };
};

@Injectable()
export class BookingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calendars: CalendarsService,
    private readonly events: EventsService,
    private readonly guests: GuestsService,
    private readonly limiter: GlobalLimiter,
  ) {}

  // ── The owner's side ────────────────────────────────────────────────

  list(userId: string) {
    return this.prisma.appointmentSchedule.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
      select: SCHEDULE_SELECT,
    });
  }

  async create(userId: string, dto: CreateScheduleDto) {
    const count = await this.prisma.appointmentSchedule.count({
      where: { ownerId: userId },
    });
    if (count >= MAX_SCHEDULES)
      throw new BadRequestException(
        `You can have at most ${MAX_SCHEDULES} booking pages`,
      );
    const { calendarId, ...fields } = dto;
    const calendar = calendarId
      ? await this.calendars.ownedBy(userId, calendarId)
      : await this.calendars.ensureDefaultCalendar(userId);
    return this.prisma.appointmentSchedule.create({
      data: {
        ...fields,
        ownerId: userId,
        calendarId: calendar.id,
        slug: randomBytes(12).toString('base64url'),
      },
      select: SCHEDULE_SELECT,
    });
  }

  async update(userId: string, id: string, dto: UpdateScheduleDto) {
    if (dto.calendarId) await this.calendars.ownedBy(userId, dto.calendarId);
    const data = Object.fromEntries(
      Object.entries(dto).filter(([, v]) => v !== null && v !== undefined),
    );
    const { count } = await this.prisma.appointmentSchedule.updateMany({
      where: { id, ownerId: userId },
      data,
    });
    if (count === 0) throw new NotFoundException('Booking page not found');
    return this.prisma.appointmentSchedule.findUniqueOrThrow({
      where: { id },
      select: SCHEDULE_SELECT,
    });
  }

  /** Bookings already made stay on the calendar. */
  async remove(userId: string, id: string): Promise<void> {
    const { count } = await this.prisma.appointmentSchedule.deleteMany({
      where: { id, ownerId: userId },
    });
    if (count === 0) throw new NotFoundException('Booking page not found');
  }

  // ── The public page ─────────────────────────────────────────────────

  /** Demo accounts are anonymous, so their pages are never public. */
  private async open(slug: string): Promise<PublicSchedule> {
    const schedule = await this.prisma.appointmentSchedule.findFirst({
      where: { slug, active: true, owner: { isDemo: false } },
      include: { owner: { select: { id: true, email: true, name: true } } },
    });
    if (!schedule) throw new NotFoundException('Booking page not found');
    return schedule;
  }

  async details(slug: string) {
    const s = await this.open(slug);
    return {
      title: s.title,
      description: s.description,
      location: s.location,
      durationMin: s.durationMin,
      maxDaysAhead: s.maxDaysAhead,
      timeZone: s.timeZone,
      // The name only: the address is not needed to book a time.
      host: s.owner.name,
    };
  }

  async slots(slug: string, from: Date, to: Date): Promise<string[]> {
    const s = await this.open(slug);
    // Only days that can be booked are looked up, whatever was asked for.
    const now = Date.now();
    const start = new Date(Math.max(from.getTime(), now));
    const end = new Date(
      Math.min(to.getTime(), now + (s.maxDaysAhead + 2) * DAY_MS),
    );
    if (start >= end) return [];
    return (await this.slotsOf(this.prisma, s, start, end)).map((d) =>
      d.toISOString(),
    );
  }

  private async slotsOf(
    db: Prisma.TransactionClient,
    s: PublicSchedule,
    from: Date,
    to: Date,
    now = new Date(),
  ): Promise<Date[]> {
    // A meeting just outside the window can still be in the way.
    const margin = DAY_MS;
    const busy = await this.events.ownBusyTimes(
      s.owner,
      new Date(from.getTime() - margin),
      new Date(to.getTime() + margin),
      // Anybody can send an invitation, so an unanswered one blocks nothing.
      { db, answeredOnly: true },
    );
    return openSlots(
      { ...s, availability: s.availability as unknown as Availability },
      busy,
      from,
      to,
      now,
    );
  }

  async book(slug: string, dto: BookDto) {
    const s = await this.open(slug);
    const start = new Date(dto.start);
    if (Number.isNaN(start.getTime()))
      throw new BadRequestException('Invalid start');
    const end = new Date(start.getTime() + s.durationMin * 60_000);
    const name = dto.name.replace(/\s+/g, ' ').trim();
    if (!name) throw new BadRequestException('name is required');
    const email = dto.email.trim().toLowerCase();

    const gone = new ConflictException('This time is no longer available');
    const ahead = start.getTime() - Date.now();
    if (ahead < 0 || ahead > (s.maxDaysAhead + 2) * DAY_MS) throw gone;

    // Counted when a booking is made, not here: requests that fail must not
    // close the page for everybody else.
    const caps = [
      [`booking:${s.ownerId}`, MAX_BOOKINGS_PER_DAY],
      // Nobody can have their inbox filled by someone typing their address.
      [`booking-to:${email}`, 5],
    ] as const;
    if (
      caps.some(([key, max]) => !this.limiter.hasCapacity(key, max, DAY_MS))
    ) {
      throw new HttpException(
        'Too many bookings today. Please try again tomorrow.',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const eventId = await this.prisma.$transaction(
      async (tx) => {
        // One booking at a time per owner: the check and the insert cannot be
        // interleaved with another visitor taking the same time.
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${s.ownerId}, 7))`;
        const open = await this.slotsOf(
          tx,
          s,
          start,
          new Date(start.getTime() + 60_000),
        );
        if (!open.some((d) => d.getTime() === start.getTime())) throw gone;
        const event = await tx.event.create({
          data: {
            calendarId: s.calendarId,
            scheduleId: s.id,
            bookedBy: email,
            title: `${s.title} (${name})`.slice(0, 200),
            // Descriptions are rich text; what a visitor types is plain text.
            description: dto.note
              ? escapeHtml(dto.note).replace(/\r?\n/g, '<br>')
              : null,
            location: s.location,
            allDay: false,
            startAt: start,
            endAt: end,
            timeZone: s.timeZone,
            attendees: {
              create: {
                email,
                name,
                rsvp: 'accepted',
                permissions: ['seeGuests'],
              },
            },
          },
          select: { id: true },
        });
        return event.id;
      },
      { timeout: 15_000, maxWait: 10_000 },
    );

    for (const [key, max] of caps) this.limiter.take(key, max, DAY_MS);
    await this.guests.confirmBooking(eventId, email, name);
    return { ok: true, start: start.toISOString(), end: end.toISOString() };
  }
}
