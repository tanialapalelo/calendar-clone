import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { addDays, addMilliseconds } from 'date-fns';
import { fromZonedTime, toZonedTime } from 'date-fns-tz';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';

import { CalendarsService } from '../calendars/calendars.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  Access,
  accessTo,
  attendeeOf,
  canEditCalendar,
  canEditEvent,
  canInviteTo,
  EventView,
  permissionsToPassOn,
  presentEvent,
  ShareRole,
  Viewer,
} from './access';
import { CreateEventDto } from './dto/create-event.dto';
import type { GuestEntry } from './dto/guest-list';
import { ImportEventDto } from './dto/import-events.dto';
import { UpdateEventDto } from './dto/update-event.dto';
import {
  EVENT_SELECT,
  EventInstance,
  EventRow,
  EXCEPTION_SELECT,
  ExceptionRow,
} from './event-select';
import { GuestsService, Rsvp, uniqueGuests } from './guests.service';
import type { IcsSource } from './ical';
import {
  dateOnlyFromInstantInTz,
  naiveFromDateColumn,
  toLocalNaiveInTz,
} from './recurrence/date-utils';
import { applyExceptionToInstance } from './recurrence/exceptions';
import {
  expandRecurringMaster,
  isOccurrenceOf,
  masterToInstance,
} from './recurrence/expand';
import { exceptionKey, parseInstanceId } from './recurrence/instance-id';
import {
  normalizeRuleOnly,
  ruleAfterSplit,
  shiftRuleDays,
} from './recurrence/rule';
import type { RecurrenceScope } from './recurrence/scope';
import {
  allDayTiming,
  applyToSeries,
  calendarDaysBetween,
  moveOccurrence,
  resolveTiming,
  sameTiming,
  Timing,
} from './recurrence/timing';
import { withoutCount, withUntil, withUntilFloating } from './rrule-until';

export type BusySlot = { start: Date; end: Date };

type Occurrence = { masterId: string; originalStartAt: Date };
type MeetingFields = {
  meetingProvider?: string | null;
  meetingUrl?: string | null;
  meetingData?: Prisma.InputJsonValue | typeof Prisma.DbNull;
};
type MeetingInput = Pick<
  UpdateEventDto,
  | 'addMeeting'
  | 'meetingProvider'
  | 'meetingUrl'
  | 'meetingData'
  | 'regenerateMeeting'
>;

/** Events in the trash are deleted for good after this many days. */
export const TRASH_DAYS = 30;
const DAY_MS = 86_400_000;

/** Events one account can have, the trash included. */
const MAX_EVENTS = 10_000;
const MAX_DEMO_EVENTS = 500;
/** Roughly the most characters one list of events may take. */
const MAX_LIST_SIZE = 20_000_000;
/** What an occurrence takes without its description. */
const BASE_SIZE = 1000;
/** Occurrences looked at to find out when somebody is busy. */
const MAX_BUSY = 100_000;

type Db = Prisma.TransactionClient;
type BusyOptions = {
  db?: Db;
  excludeEventId?: string;
  /** Leave out invitations this person has not answered. */
  answeredOnly?: boolean;
};

/**
 * JSON with object keys in sorted order. Postgres jsonb does not keep key
 * order, so two equal values can serialise differently after a round trip.
 */
function stableJson(value: unknown): string {
  return JSON.stringify(value ?? null, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(
          Object.entries(v as Record<string, unknown>).sort(([a], [b]) =>
            a < b ? -1 : a > b ? 1 : 0,
          ),
        )
      : v,
  );
}

/** Escapes LIKE wildcards so a search for "100%" or "_" matches those characters. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

const zoneOf = (ev: Pick<EventRow, 'recurrenceTimeZone' | 'timeZone'>) =>
  ev.recurrenceTimeZone ?? ev.timeZone ?? 'UTC';

/** "This occurrence" as the rule makes it, before any change to it alone. */
function plainOccurrence(master: EventRow, inst: Occurrence): EventInstance {
  const tz = zoneOf(master);
  const durationMs = master.endAt.getTime() - master.startAt.getTime();
  const startAt = inst.originalStartAt;
  let timing: Timing = {
    allDay: false,
    startAt,
    endAt: new Date(startAt.getTime() + durationMs),
    startDate: null,
    endDate: null,
  };
  if (master.allDay) {
    const startDate = dateOnlyFromInstantInTz(startAt, tz);
    const days = Math.max(1, Math.round(durationMs / DAY_MS));
    timing = allDayTiming(startDate, addDays(startDate, days), tz);
  }
  const originalStartAt = startAt.toISOString();
  return {
    ...master,
    ...timing,
    id: `${master.id}@${originalStartAt}`,
    recurringEventId: master.id,
    originalStartAt,
    isRecurringInstance: true,
  };
}

/** Null for a field that must not be null means "not sent", not "clear it". */
function withoutNulls(dto: UpdateEventDto): UpdateEventDto {
  const clearable = new Set([
    'description',
    'location',
    'color',
    'recurrenceRule',
    'meetingUrl',
  ]);
  return Object.fromEntries(
    Object.entries(dto).filter(([k, v]) => v !== null || clearable.has(k)),
  );
}

@Injectable()
export class EventsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly calendars: CalendarsService,
    private readonly guests: GuestsService,
  ) {}

  // ── Who is asking ───────────────────────────────────────────────────

  async viewer(userId: string): Promise<Viewer> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, isDemo: true },
    });
    if (!user) throw new NotFoundException('User not found');
    const shares = user.isDemo
      ? []
      : await this.prisma.calendarShare.findMany({
          where: { email: user.email, acceptedAt: { not: null } },
          select: { calendarId: true, role: true },
        });
    return {
      ...user,
      roles: new Map(shares.map((s) => [s.calendarId, s.role as ShareRole])),
    };
  }

  /** Everything on this person's calendar: their own, shared, and invitations. */
  private visibleTo(viewer: Viewer): Prisma.EventWhereInput {
    if (viewer.isDemo)
      return { deletedAt: null, calendar: { ownerId: viewer.id } };
    return {
      deletedAt: null,
      OR: [
        { calendar: { ownerId: viewer.id } },
        { calendarId: { in: [...viewer.roles.keys()] } },
        {
          attendees: { some: { email: viewer.email, hidden: false } },
          calendar: { owner: { isDemo: false } },
        },
      ],
    };
  }

  // ── Read ────────────────────────────────────────────────────────────

  /**
   * Single events and occurrences that touch [from, to), before any access
   * rule. `keep` is asked after every event whether there is room for more.
   */
  private async occurrences(
    where: Prisma.EventWhereInput,
    from: Date,
    to: Date,
    opts: {
      db?: Db;
      /** Events that come first when there is no room for all of them. */
      first?: (ev: EventRow) => boolean;
      keep?: (found: EventInstance[]) => boolean;
    } = {},
  ): Promise<EventInstance[]> {
    const db = opts.db ?? this.prisma;
    const events = await db.event.findMany({
      where: {
        AND: [
          where,
          {
            OR: [
              {
                recurrenceRule: null,
                endAt: { gt: from },
                startAt: { lt: to },
              },
              // An all-day series can start "at" the window's end in another zone.
              {
                recurrenceRule: { not: null },
                startAt: { lt: new Date(to.getTime() + DAY_MS) },
              },
              {
                recurrenceRule: { not: null },
                recurrenceExceptions: {
                  some: { startAt: { lt: to }, endAt: { gt: from } },
                },
              },
            ],
          },
        ],
      },
      orderBy: { startAt: 'asc' },
      select: EVENT_SELECT,
    });

    const recurring = events.filter((ev) => !!ev.recurrenceRule);
    // An occurrence that began before the window can still be running in it,
    // so exceptions are looked up from one longest-series duration earlier.
    const longestMs = recurring.reduce(
      (max, ev) => Math.max(max, ev.endAt.getTime() - ev.startAt.getTime()),
      0,
    );
    const lookbehind = new Date(from.getTime() - longestMs - DAY_MS);
    const exceptions: ExceptionRow[] = recurring.length
      ? await db.eventRecurrenceException.findMany({
          where: {
            eventId: { in: recurring.map((ev) => ev.id) },
            // An occurrence can be moved across the window edge, so match on
            // where it started and on where it was moved to.
            OR: [
              {
                originalStartAt: {
                  gte: lookbehind,
                  lt: new Date(to.getTime() + DAY_MS),
                },
              },
              { startAt: { lt: to }, endAt: { gt: from } },
            ],
          },
          select: EXCEPTION_SELECT,
        })
      : [];
    const byKey = new Map(
      exceptions.map((ex) => [
        exceptionKey(ex.eventId, ex.originalStartAt),
        ex,
      ]),
    );

    const { first, keep } = opts;
    const ordered = first
      ? [...events.filter(first), ...events.filter((ev) => !first(ev))]
      : events;
    const out: EventInstance[] = [];
    for (const ev of ordered) {
      const found = ev.recurrenceRule
        ? expandRecurringMaster(ev, from, to, byKey)
        : [masterToInstance(ev)];
      if (keep && !keep(found)) break;
      for (const one of found) out.push(one);
    }
    return out.sort((a, b) => a.startAt.getTime() - b.startAt.getTime());
  }

  async listForUser(
    userId: string,
    from: Date,
    to: Date,
  ): Promise<EventView[]> {
    const viewer = await this.viewer(userId);
    // A few series with long descriptions make an answer of hundreds of
    // megabytes. Past the limit the rest is left out, and it is other people's
    // events that go first.
    let size = 0;
    const found = await this.occurrences(this.visibleTo(viewer), from, to, {
      first: (ev) => ev.calendar.ownerId === viewer.id,
      keep: (more) => {
        for (const ev of more)
          size += BASE_SIZE + (ev.description?.length ?? 0);
        return size <= MAX_LIST_SIZE;
      },
    });
    return found
      .map((ev) => presentEvent(viewer, ev))
      .filter((ev): ev is EventView => ev !== null);
  }

  /** When this person is busy. Titles never leave this method. */
  async busyTimes(
    where: Prisma.EventWhereInput,
    from: Date,
    to: Date,
    guestEmail?: string,
    { db, excludeEventId, answeredOnly }: BusyOptions = {},
  ): Promise<BusySlot[]> {
    let count = 0;
    const found = await this.occurrences(
      {
        AND: [
          where,
          { deletedAt: null, kind: 'event' },
          ...(excludeEventId ? [{ id: { not: excludeEventId } }] : []),
        ],
      },
      from,
      to,
      {
        db,
        keep: (more) => {
          count += more.length;
          // Leaving some out would call a taken time free.
          if (count > MAX_BUSY)
            throw new ServiceUnavailableException(
              'This calendar has too many events to check',
            );
          return true;
        },
      },
    );
    const slots = found
      .filter((ev) => ev.busyStatus !== 'free')
      .filter((ev) => {
        const rsvp = ev.attendees.find((a) => a.email === guestEmail)?.rsvp;
        return rsvp !== 'declined' && !(answeredOnly && rsvp === 'needsAction');
      })
      .map((ev) => ({ start: ev.startAt, end: ev.endAt }));
    // Merged, so back-to-back meetings do not reveal how many there are.
    const merged: BusySlot[] = [];
    for (const slot of slots) {
      const last = merged[merged.length - 1];
      if (last && slot.start <= last.end) {
        if (slot.end > last.end) last.end = slot.end;
      } else merged.push({ ...slot });
    }
    return merged;
  }

  /** Everything that makes a person unavailable: own events and invitations. */
  ownBusyTimes(
    user: { id: string; email: string },
    from: Date,
    to: Date,
    opts?: BusyOptions,
  ): Promise<BusySlot[]> {
    return this.busyTimes(
      {
        OR: [
          { calendar: { ownerId: user.id } },
          {
            attendees: { some: { email: user.email, hidden: false } },
            calendar: { owner: { isDemo: false } },
          },
        ],
      },
      from,
      to,
      user.email,
      opts,
    );
  }

  /**
   * For "find a time". Only answers for people who shared a calendar with the
   * viewer; for everybody else, account or not, the answer is the same.
   */
  async freeBusy(
    userId: string,
    emails: string[],
    from: Date,
    to: Date,
    excludeEventId?: string,
  ) {
    const viewer = await this.viewer(userId);
    const wanted = [...new Set(emails.map((e) => e.trim().toLowerCase()))];
    return Promise.all(
      wanted.map(async (email) => {
        if (email === viewer.email) {
          const busy = await this.ownBusyTimes(viewer, from, to, {
            excludeEventId,
          });
          return { email, known: true, busy };
        }
        const shared = await this.prisma.calendar.findMany({
          where: {
            owner: { email },
            shares: { some: { email: viewer.email } },
          },
          select: { id: true },
        });
        if (shared.length === 0) return { email, known: false, busy: [] };
        const busy = await this.busyTimes(
          { calendarId: { in: shared.map((c) => c.id) } },
          from,
          to,
          email,
          { excludeEventId },
        );
        return { email, known: true, busy };
      }),
    );
  }

  async searchForUser(
    userId: string,
    query: string,
    limit = 50,
  ): Promise<EventView[]> {
    const trimmed = query.trim().slice(0, 200);
    if (!trimmed) return [];
    const viewer = await this.viewer(userId);
    const needle = escapeLike(trimmed);
    const rolesWith = (...roles: ShareRole[]) =>
      [...viewer.roles].filter(([, r]) => roles.includes(r)).map(([id]) => id);
    const text = { contains: needle, mode: 'insensitive' as const };
    const events = await this.prisma.event.findMany({
      where: {
        deletedAt: null,
        AND: [
          {
            // Matching on a hidden title would reveal it, so events this
            // person only sees as "Busy" are never searched.
            OR: [
              { calendar: { ownerId: viewer.id } },
              {
                calendarId: { in: rolesWith('writer', 'manager') },
                kind: 'event',
              },
              {
                calendarId: { in: rolesWith('reader') },
                kind: 'event',
                OR: [{ visibility: null }, { visibility: { not: 'private' } }],
              },
              {
                attendees: { some: { email: viewer.email, hidden: false } },
                calendar: { owner: { isDemo: false } },
              },
            ],
          },
          { OR: [{ title: text }, { description: text }, { location: text }] },
        ],
      },
      orderBy: { startAt: 'desc' },
      take: limit,
      select: EVENT_SELECT,
    });
    return events
      .map((ev) => presentEvent(viewer, masterToInstance(ev)))
      .filter((ev): ev is EventView => ev !== null);
  }

  private async findRow(eventId: string): Promise<EventRow | null> {
    return this.prisma.event.findFirst({
      where: { id: eventId, deletedAt: null },
      select: EVENT_SELECT,
    });
  }

  /** The occurrence as it is now, or null when it was cancelled or never existed. */
  private async occurrence(
    master: EventRow,
    inst: Occurrence,
  ): Promise<EventInstance | null> {
    if (!master.recurrenceRule) return null;
    if (!isOccurrenceOf(master, inst.originalStartAt)) return null;
    const ex = await this.prisma.eventRecurrenceException.findUnique({
      where: {
        eventId_originalStartAt: {
          eventId: master.id,
          originalStartAt: inst.originalStartAt,
        },
      },
      select: EXCEPTION_SELECT,
    });
    const plain = plainOccurrence(master, inst);
    return ex ? applyExceptionToInstance(plain, ex, zoneOf(master)) : plain;
  }

  async getForUser(userId: string, eventId: string): Promise<EventView> {
    const viewer = await this.viewer(userId);
    const inst = parseInstanceId(eventId);
    const row = await this.findRow(inst?.masterId ?? eventId);
    const ev =
      row && (inst ? await this.occurrence(row, inst) : masterToInstance(row));
    const view = ev && presentEvent(viewer, ev);
    if (!view) throw new NotFoundException('Event not found');
    return view;
  }

  /** The occurrence that is current or next, for following a repeating search hit. */
  async nextOccurrence(userId: string, eventId: string): Promise<EventView> {
    const viewer = await this.viewer(userId);
    const row = await this.findRow(eventId);
    if (!row || !presentEvent(viewer, masterToInstance(row)))
      throw new NotFoundException('Event not found');
    const from = new Date();
    const [next] = row.recurrenceRule
      ? await this.occurrences(
          { id: row.id },
          from,
          new Date(from.getTime() + 366 * DAY_MS),
        )
      : [];
    const view = presentEvent(
      viewer,
      next ??
        (row.recurrenceRule
          ? plainOccurrence(row, {
              masterId: row.id,
              originalStartAt: row.startAt,
            })
          : masterToInstance(row)),
    );
    if (!view) throw new NotFoundException('Event not found');
    return view;
  }

  // ── Create ──────────────────────────────────────────────────────────

  /** The calendar, if this person may put events in it. */
  private async writableCalendar(viewer: Viewer, calendarId: string) {
    const calendar = await this.prisma.calendar.findUnique({
      where: { id: calendarId },
      select: {
        id: true,
        ownerId: true,
        owner: { select: { isDemo: true } },
      },
    });
    const role = viewer.roles.get(calendarId);
    const allowed =
      calendar?.ownerId === viewer.id ||
      role === 'writer' ||
      role === 'manager';
    if (!calendar || !allowed)
      throw new BadRequestException('Invalid calendarId');
    return calendar;
  }

  /** How many more events the owner of a calendar can have. */
  private async roomFor(calendar: {
    ownerId: string;
    owner: { isDemo: boolean };
  }): Promise<number> {
    const used = await this.prisma.event.count({
      where: { calendar: { ownerId: calendar.ownerId } },
    });
    return (calendar.owner.isDemo ? MAX_DEMO_EVENTS : MAX_EVENTS) - used;
  }

  private newEventData(
    calendarId: string,
    dto: CreateEventDto,
  ): Prisma.EventUncheckedCreateInput {
    const recurrenceRule = normalizeRuleOnly(dto.recurrenceRule);
    const recurrenceTimeZone = dto.recurrenceTimeZone ?? dto.timeZone;
    const tz = recurrenceTimeZone ?? 'UTC';
    const start = new Date(dto.startAt);
    const timing = resolveTiming(
      {
        allDay: dto.allDay ?? false,
        startAt: start,
        endAt: new Date(dto.endAt),
        startDate: null,
        endDate: null,
      },
      dto,
      tz,
    );
    const isTask = dto.kind === 'task';
    return {
      calendarId,
      kind: dto.kind ?? 'event',
      // A series is ticked off one occurrence at a time.
      completedAt:
        isTask && dto.completed && !recurrenceRule ? new Date() : null,
      title: dto.title,
      description: dto.description,
      location: dto.location,
      ...timing,
      timeZone: dto.timeZone,
      color: dto.color,
      recurrenceRule,
      recurrenceTimeZone,
      notifications: dto.notifications ?? undefined,
      visibility: dto.visibility,
      busyStatus: isTask ? 'free' : dto.busyStatus,
      ...(isTask ? {} : this.meetingChange(dto, null)),
    };
  }

  async createForUser(userId: string, dto: CreateEventDto): Promise<EventView> {
    const viewer = await this.viewer(userId);
    const calendarId =
      dto.calendarId ?? (await this.calendars.ensureDefaultCalendar(userId)).id;
    const calendar = await this.writableCalendar(viewer, calendarId);
    if (dto.kind === 'task' && calendar.ownerId !== viewer.id)
      throw new BadRequestException('Tasks can only be in your own calendars');

    if ((await this.roomFor(calendar)) < 1)
      throw new BadRequestException('This calendar is full');
    // Reminders are emails to the owner, so only the owner sets them.
    if (calendar.ownerId !== viewer.id) delete dto.notifications;

    const data = this.newEventData(calendarId, dto);
    const guests =
      dto.kind === 'task'
        ? []
        : uniqueGuests(dto.guests ?? []).filter(
            (g) => calendar.ownerId !== viewer.id || g.email !== viewer.email,
          );
    const mail = dto.notifyGuests !== false;
    this.guests.reserve(viewer, guests.length);
    const created = await this.prisma.event.create({
      data,
      select: { id: true },
    });
    if (guests.length > 0) await this.guests.add(created.id, guests, { mail });
    return this.getForUser(userId, created.id);
  }

  /**
   * Adds events from an .ics file. Guests in the file are not invited: they
   * were invited by whoever made the event. One bad entry does not stop the rest.
   */
  async importForUser(
    userId: string,
    entries: object[],
  ): Promise<{ created: number; skipped: number; failed: number }> {
    const viewer = await this.viewer(userId);
    const fallback = await this.calendars.ensureDefaultCalendar(userId);
    const tally = { created: 0, skipped: 0, failed: 0 };
    const targets = new Map<string, { mine: boolean; room: number }>();
    for (const entry of entries) {
      const dto = plainToInstance(ImportEventDto, entry);
      const problems = await validate(dto, {
        whitelist: true,
        forbidNonWhitelisted: true,
      });
      if (problems.length > 0) {
        tally.failed += 1;
        continue;
      }
      const calendarId = dto.calendarId ?? fallback.id;
      let target = targets.get(calendarId);
      if (!target) {
        const calendar = await this.writableCalendar(viewer, calendarId);
        target = {
          mine: calendar.ownerId === viewer.id,
          room: await this.roomFor(calendar),
        };
        targets.set(calendarId, target);
      }
      if (target.room < 1 || (dto.kind === 'task' && !target.mine)) {
        tally.failed += 1;
        continue;
      }
      if (!target.mine) delete dto.notifications;
      if (dto.icalUid) {
        const known = await this.prisma.event.count({
          where: { calendarId, icalUid: dto.icalUid, deletedAt: null },
        });
        if (known > 0) {
          tally.skipped += 1;
          continue;
        }
      }
      try {
        const data = this.newEventData(calendarId, { ...dto, guests: [] });
        // An occurrence is known by when it starts: for all-day ones, by
        // midnight in the zone of the series.
        const tz = data.recurrenceTimeZone ?? 'UTC';
        const exdates = (data.recurrenceRule ? (dto.exdates ?? []) : []).map(
          (d) =>
            (data.allDay
              ? fromZonedTime(naiveFromDateColumn(new Date(d)), tz)
              : new Date(d)
            ).toISOString(),
        );
        await this.prisma.event.create({
          data: {
            ...data,
            icalUid: dto.icalUid,
            recurrenceExceptions: {
              create: [...new Set(exdates)].map((d) => ({
                originalStartAt: new Date(d),
                cancelled: true,
              })),
            },
          },
        });
        tally.created += 1;
        target.room -= 1;
      } catch (err: unknown) {
        if (!(err instanceof BadRequestException)) throw err;
        tally.failed += 1;
      }
    }
    return tally;
  }

  // ── Update ──────────────────────────────────────────────────────────

  private async editable(
    viewer: Viewer,
    masterId: string,
  ): Promise<{ row: EventRow; access: Access }> {
    const row = await this.findRow(masterId);
    if (!row) throw new NotFoundException('Event not found');
    const access = accessTo(viewer, row);
    if (
      !access ||
      !canEditEvent(viewer, row, access) ||
      (row.kind === 'task' && access !== 'owner')
    )
      throw new ForbiddenException('Forbidden');
    return { row, access };
  }

  private checkScope(
    scope: RecurrenceScope,
    inst: Occurrence | null,
    row: EventRow,
  ): void {
    if (scope === 'all') return;
    if (!inst) throw new BadRequestException('scope requires instance id');
    if (!row.recurrenceRule)
      throw new BadRequestException('scope requires recurring event');
  }

  async updateForUser(
    userId: string,
    eventId: string,
    input: UpdateEventDto,
    scope: RecurrenceScope = 'all',
  ): Promise<EventView> {
    const viewer = await this.viewer(userId);
    const inst = parseInstanceId(eventId);
    const { row, access } = await this.editable(
      viewer,
      inst?.masterId ?? eventId,
    );
    this.checkScope(scope, inst, row);

    const dto = withoutNulls(input);
    // Reminders belong to the calendar's owner. Everyone else sees none, so
    // saving their form must not wipe them.
    if (access !== 'owner') delete dto.notifications;
    if (access === 'guest') {
      delete dto.calendarId;
      delete dto.color;
      delete dto.visibility;
      delete dto.busyStatus;
    }
    if (row.kind === 'task') delete dto.guests;

    const occurrence = inst ? await this.occurrence(row, inst) : null;
    if (inst && !occurrence) throw new NotFoundException('Event not found');

    if (scope === 'this') {
      this.refuseSeriesOnlyChanges(row, dto);
      await this.updateThisOccurrence(row, inst!, dto);
      if (this.concernsGuests(dto) && dto.notifyGuests !== false)
        await this.guests.notifyUpdated(viewer, row.id);
      return this.getForUser(userId, eventId);
    }

    const moveTo =
      dto.calendarId && dto.calendarId !== row.calendarId
        ? await this.writableCalendar(viewer, dto.calendarId)
        : null;
    // Otherwise the owner would lose the event without a trace.
    if (moveTo && access !== 'owner' && moveTo.ownerId !== row.calendar.ownerId)
      throw new ForbiddenException(
        'Only the owner can move this to another person’s calendar',
      );
    if (moveTo && row.kind === 'task' && moveTo.ownerId !== viewer.id)
      throw new BadRequestException('Tasks can only be in your own calendars');
    if (moveTo && scope === 'following')
      throw new BadRequestException('Move the whole series to a calendar');
    if (dto.completed !== undefined && row.recurrenceRule)
      throw new BadRequestException('Complete one occurrence at a time');

    const mail = dto.notifyGuests !== false;
    if (dto.guests) {
      this.guests.reserve(
        viewer,
        this.guests.newcomers(row, dto.guests).length,
      );
    }

    // Splitting at the first occurrence leaves nothing before the split, so it
    // is an edit of the whole series. Doing it in place avoids leaving an
    // empty series behind next to the new one.
    const split =
      scope === 'following' &&
      inst!.originalStartAt.getTime() > row.startAt.getTime();
    const targetId = split
      ? await this.updateFollowing(row, inst!, occurrence!, dto)
      : await this.updateAll(row, inst, occurrence, dto, moveTo?.id);

    const added = dto.guests
      ? await this.syncGuests(viewer, targetId, access, dto.guests, mail)
      : [];
    if (mail && this.concernsGuests(dto)) {
      await this.guests.notifyUpdated(viewer, targetId, added);
      if (split) await this.guests.notifyUpdated(viewer, row.id, added);
    }

    // The answer is the event the client can go on working with.
    const after = await this.findRow(targetId);
    if (!after) throw new NotFoundException('Event not found');
    const view = presentEvent(viewer, masterToInstance(after));
    if (!view) throw new NotFoundException('Event not found');
    return view;
  }

  private async syncGuests(
    viewer: Viewer,
    eventId: string,
    access: Access,
    guests: GuestEntry[],
    mail: boolean,
  ): Promise<string[]> {
    const row = await this.findRow(eventId);
    if (!row) return [];
    if (access !== 'guest') return this.guests.sync(row, guests, { mail });
    // A guest who may change the event may add people, never uninvite them.
    return this.guests.sync(row, this.broughtBy(viewer, row, guests), {
      mail,
      onlyAdd: true,
    });
  }

  /** People a guest brings along: new ones only, without handing out rights. */
  private broughtBy(
    viewer: Viewer,
    row: EventRow,
    guests: GuestEntry[],
  ): GuestEntry[] {
    const permissions = permissionsToPassOn(viewer, row);
    return this.guests
      .newcomers(row, guests)
      .map(({ email }) => ({ email, permissions }));
  }

  /** True when the edit changes something a guest was told. */
  private concernsGuests(dto: UpdateEventDto): boolean {
    return (
      [
        'title',
        'description',
        'location',
        'allDay',
        'startAt',
        'endAt',
        'startDate',
        'endDate',
        'timeZone',
        'recurrenceRule',
        'meetingUrl',
        'addMeeting',
      ] as const
    ).some((k) => dto[k] !== undefined);
  }

  /** Guests and the calendar are the same for every occurrence of a series. */
  private refuseSeriesOnlyChanges(row: EventRow, dto: UpdateEventDto): void {
    if (dto.calendarId && dto.calendarId !== row.calendarId)
      throw new BadRequestException('Move the whole series to a calendar');
    if (!dto.guests) return;
    const next = uniqueGuests(dto.guests).map((g) => g.email);
    const now = row.attendees.map((a) => a.email);
    if (next.sort().join() !== now.sort().join())
      throw new BadRequestException(
        'Guests are the same for the whole series. Change all events instead.',
      );
  }

  /** What a submitted meeting choice means, given the meeting there is now. */
  private meetingChange(
    dto: MeetingInput,
    current: string | null,
  ): MeetingFields {
    if (dto.meetingUrl === null)
      return {
        meetingUrl: null,
        meetingProvider: null,
        meetingData: Prisma.DbNull,
      };
    if (dto.meetingUrl) {
      if (dto.meetingUrl === current) return {};
      return {
        meetingProvider: dto.meetingProvider ?? 'jitsi',
        meetingUrl: dto.meetingUrl,
        meetingData: (dto.meetingData ??
          Prisma.DbNull) as Prisma.InputJsonValue,
      };
    }
    const wanted = !!dto.addMeeting || dto.meetingProvider === 'jitsi';
    if (!wanted || (current && !dto.regenerateMeeting)) return {};
    // The room name is the only thing protecting the call, so it is random.
    const room = `event-${randomUUID()}`;
    return {
      meetingProvider: 'jitsi',
      meetingUrl: `https://meet.jit.si/${room}`,
      meetingData: { room },
    };
  }

  /** Only stores what differs from the series, so later edits of the series still reach it. */
  private async updateThisOccurrence(
    row: EventRow,
    inst: Occurrence,
    dto: UpdateEventDto,
  ): Promise<void> {
    const tz = dto.recurrenceTimeZone ?? dto.timeZone ?? zoneOf(row);
    const plain = plainOccurrence(row, inst);
    const current = (await this.occurrence(row, inst)) ?? plain;
    const timing = resolveTiming(current, dto, tz);
    const own = <T>(value: T | null | undefined, series: T | null, empty: T) =>
      (value ?? empty) === (series ?? empty) ? null : (value ?? empty);

    const meeting = this.meetingChange(dto, current.meetingUrl);
    const data = {
      cancelled: false,
      ...(sameTiming(timing, plain)
        ? {
            allDay: null,
            startAt: null,
            endAt: null,
            startDate: null,
            endDate: null,
          }
        : timing),
      ...(dto.title !== undefined
        ? { title: own(dto.title, row.title, '') }
        : {}),
      ...(dto.description !== undefined
        ? { description: own(dto.description, row.description, '') }
        : {}),
      ...(dto.location !== undefined
        ? { location: own(dto.location, row.location, '') }
        : {}),
      ...(dto.color !== undefined
        ? { color: dto.color === row.color ? null : dto.color }
        : {}),
      ...(dto.timeZone !== undefined
        ? { timeZone: dto.timeZone === row.timeZone ? null : dto.timeZone }
        : {}),
      ...(dto.visibility !== undefined
        ? { visibility: own(dto.visibility, row.visibility, 'default') }
        : {}),
      ...(dto.busyStatus !== undefined
        ? { busyStatus: own(dto.busyStatus, row.busyStatus, 'busy') }
        : {}),
      ...(dto.notifications !== undefined
        ? {
            notifications:
              stableJson(dto.notifications) === stableJson(row.notifications)
                ? Prisma.DbNull
                : (dto.notifications as Prisma.InputJsonValue),
          }
        : {}),
      ...meeting,
      // '' says "no meeting here" while the series has one.
      ...(meeting.meetingUrl === null
        ? { meetingUrl: row.meetingUrl ? '' : null }
        : {}),
      ...(dto.completed !== undefined && row.kind === 'task'
        ? { completedAt: dto.completed ? new Date() : null }
        : {}),
    };

    await this.prisma.$transaction([
      this.prisma.eventRecurrenceException.upsert({
        where: {
          eventId_originalStartAt: {
            eventId: row.id,
            originalStartAt: inst.originalStartAt,
          },
        },
        create: {
          eventId: row.id,
          originalStartAt: inst.originalStartAt,
          ...data,
        },
        update: data,
      }),
      this.prisma.event.update({
        where: { id: row.id },
        data: { sequence: { increment: 1 } },
      }),
    ]);
  }

  /** Changes to the occurrences of a series follow it when it moves. */
  private async moveExceptions(
    tx: Prisma.TransactionClient,
    args: {
      fromId: string;
      toId: string;
      from?: Date;
      /** The occurrence being edited: a new time replaces its own. */
      edited: Date | null;
      retimed: boolean;
      map: (originalStartAt: Date) => Date;
    },
  ): Promise<void> {
    const rows = await tx.eventRecurrenceException.findMany({
      where: {
        eventId: args.fromId,
        ...(args.from ? { originalStartAt: { gte: args.from } } : {}),
      },
      select: { id: true, originalStartAt: true },
    });
    const taken = new Set<number>();
    const moves = rows.map((x) => ({
      ...x,
      next: args.map(x.originalStartAt),
    }));
    const same = moves.every(
      (m) => m.next.getTime() === m.originalStartAt.getTime(),
    );
    if (same && args.fromId === args.toId && !args.retimed) return;
    // Two steps, because (eventId, originalStartAt) is unique and the rows can
    // pass through each other's places.
    const kept: typeof moves = [];
    for (const m of moves) {
      if (taken.has(m.next.getTime())) {
        await tx.eventRecurrenceException.delete({ where: { id: m.id } });
        continue;
      }
      taken.add(m.next.getTime());
      kept.push(m);
      await tx.eventRecurrenceException.update({
        where: { id: m.id },
        data: {
          originalStartAt: new Date(
            m.originalStartAt.getTime() - 400 * 366 * DAY_MS,
          ),
        },
      });
    }
    for (const m of kept) {
      const isEdited =
        args.retimed && args.edited?.getTime() === m.originalStartAt.getTime();
      await tx.eventRecurrenceException.update({
        where: { id: m.id },
        data: {
          eventId: args.toId,
          originalStartAt: m.next,
          ...(isEdited
            ? {
                allDay: null,
                startAt: null,
                endAt: null,
                startDate: null,
                endDate: null,
              }
            : {}),
        },
      });
    }
  }

  /** The columns both "all" and "following" write, apart from timing and rule. */
  private plainFields(dto: UpdateEventDto) {
    return {
      ...(dto.title !== undefined ? { title: dto.title } : {}),
      ...(dto.description !== undefined
        ? { description: dto.description }
        : {}),
      ...(dto.location !== undefined ? { location: dto.location } : {}),
      ...(dto.color !== undefined ? { color: dto.color } : {}),
      ...(dto.visibility !== undefined ? { visibility: dto.visibility } : {}),
      ...(dto.busyStatus !== undefined ? { busyStatus: dto.busyStatus } : {}),
      ...(dto.notifications !== undefined
        ? {
            notifications:
              dto.notifications as unknown as Prisma.InputJsonValue,
          }
        : {}),
    };
  }

  /**
   * What was just typed for "all events" also holds for the occurrence it was
   * typed in, so the values that one had of its own go.
   */
  private async clearOwnValues(
    tx: Prisma.TransactionClient,
    eventId: string,
    originalStartAt: Date,
    dto: UpdateEventDto,
  ): Promise<void> {
    const fields = [
      'title',
      'description',
      'location',
      'color',
      'visibility',
      'busyStatus',
      'timeZone',
    ] as const;
    const data: Prisma.EventRecurrenceExceptionUpdateManyMutationInput =
      Object.fromEntries(
        fields.filter((f) => dto[f] !== undefined).map((f) => [f, null]),
      );
    if (dto.notifications !== undefined) data.notifications = Prisma.DbNull;
    if (dto.meetingUrl !== undefined || dto.addMeeting) {
      data.meetingUrl = null;
      data.meetingProvider = null;
      data.meetingData = Prisma.DbNull;
    }
    if (Object.keys(data).length === 0) return;
    await tx.eventRecurrenceException.updateMany({
      where: { eventId, originalStartAt },
      data,
    });
  }

  /** Works out timing and rule for a series edited from one of its occurrences. */
  private seriesChange(
    anchor: Timing,
    current: EventInstance | null,
    row: EventRow,
    dto: UpdateEventDto,
    defaultRule: string | null,
  ) {
    const oldTz = zoneOf(row);
    const tz = dto.recurrenceTimeZone ?? dto.timeZone ?? oldTz;
    const before: Timing = current ?? anchor;
    const after = resolveTiming(before, dto, tz);
    const sentRule =
      dto.recurrenceRule === undefined
        ? undefined
        : normalizeRuleOnly(dto.recurrenceRule);

    // "Does not repeat": the occurrence being looked at is what stays.
    if (row.recurrenceRule && sentRule === null)
      return {
        timing: after,
        rule: null,
        tz,
        days: 0,
        retimed: true,
        map: null,
      };
    if (!row.recurrenceRule)
      return {
        timing: after,
        rule: sentRule ?? null,
        tz,
        days: 0,
        retimed: false,
        map: null,
      };

    const retimed = !sameTiming(before, after);
    // A new zone alone keeps the wall-clock time and moves the instants, but
    // the form sends those instants, so an unchanged time means no change.
    const { timing, days } = retimed
      ? applyToSeries(anchor, before, after, oldTz, tz)
      : anchor.allDay && tz !== oldTz
        ? {
            timing: allDayTiming(anchor.startDate!, anchor.endDate!, tz),
            days: 0,
          }
        : {
            timing: anchor,
            days: calendarDaysBetween(
              anchor.startAt,
              oldTz,
              anchor.startAt,
              tz,
            ),
          };
    const unchangedRule =
      sentRule === undefined || sentRule === row.recurrenceRule;
    const rule = unchangedRule
      ? shiftRuleDays(
          defaultRule ?? '',
          toLocalNaiveInTz(anchor.startAt, oldTz),
          toLocalNaiveInTz(timing.startAt, tz),
        )
      : sentRule;
    return {
      timing,
      rule,
      tz,
      days,
      retimed,
      map: (d: Date) =>
        retimed || tz !== oldTz
          ? moveOccurrence(d, days, timing, oldTz, tz)
          : d,
    };
  }

  private async updateAll(
    row: EventRow,
    inst: Occurrence | null,
    current: EventInstance | null,
    dto: UpdateEventDto,
    moveTo?: string,
  ): Promise<string> {
    const change = this.seriesChange(
      row,
      current,
      row,
      dto,
      row.recurrenceRule,
    );
    // A series has no "done" of its own, only its occurrences have. What was
    // ticked off stays so when a task starts or stops repeating.
    const done =
      dto.completed === undefined
        ? row.recurrenceRule
          ? (current?.completedAt ?? null)
          : row.completedAt
        : dto.completed
          ? new Date()
          : null;
    const completion = { completedAt: change.rule ? null : done };
    await this.prisma.$transaction(async (tx) => {
      if (row.kind === 'task' && done && change.rule && !row.recurrenceRule) {
        const originalStartAt = change.timing.startAt;
        await tx.eventRecurrenceException.upsert({
          where: {
            eventId_originalStartAt: { eventId: row.id, originalStartAt },
          },
          create: { eventId: row.id, originalStartAt, completedAt: done },
          update: { completedAt: done },
        });
      }
      if (row.recurrenceRule && change.rule === null) {
        await tx.eventRecurrenceException.deleteMany({
          where: { eventId: row.id },
        });
      } else if (change.map) {
        await this.moveExceptions(tx, {
          fromId: row.id,
          toId: row.id,
          edited: inst?.originalStartAt ?? null,
          retimed: change.retimed,
          map: change.map,
        });
        if (inst)
          await this.clearOwnValues(
            tx,
            row.id,
            change.map(inst.originalStartAt),
            dto,
          );
      }
      await tx.event.update({
        where: { id: row.id },
        data: {
          ...this.plainFields(dto),
          ...this.meetingChange(dto, row.meetingUrl),
          ...(moveTo ? { calendarId: moveTo } : {}),
          ...(row.kind === 'task' ? completion : {}),
          ...(dto.timeZone !== undefined ? { timeZone: dto.timeZone } : {}),
          ...(dto.timeZone !== undefined || dto.recurrenceTimeZone !== undefined
            ? { recurrenceTimeZone: change.tz }
            : {}),
          recurrenceRule: change.rule,
          ...(change.timing === row
            ? {}
            : {
                allDay: change.timing.allDay,
                startAt: change.timing.startAt,
                endAt: change.timing.endAt,
                startDate: change.timing.startDate,
                endDate: change.timing.endDate,
              }),
          ...(this.concernsGuests(dto) ? { sequence: { increment: 1 } } : {}),
        },
      });
    });
    await this.forgetStaleReminders(row, change.timing, dto);
    return row.id;
  }

  /** The rule that ends a series just before `split`. */
  private endBefore(row: EventRow, split: Date): string {
    const tz = zoneOf(row);
    const local = toZonedTime(split, tz);
    const midnight = new Date(
      local.getFullYear(),
      local.getMonth(),
      local.getDate(),
    );
    // COUNT goes first: a rule cannot have both COUNT and UNTIL. The end is the
    // end of the day before, so moving what is left to an earlier time of day
    // does not bring this date back.
    const base = withoutCount(row.recurrenceRule!);
    return row.allDay
      ? withUntilFloating(base, addMilliseconds(midnight, -1))
      : withUntil(base, addMilliseconds(fromZonedTime(midnight, tz), -1));
  }

  private async updateFollowing(
    row: EventRow,
    inst: Occurrence,
    current: EventInstance,
    dto: UpdateEventDto,
  ): Promise<string> {
    const tz = zoneOf(row);
    const naive = (d: Date) =>
      row.allDay
        ? naiveFromDateColumn(dateOnlyFromInstantInTz(d, tz))
        : toLocalNaiveInTz(d, tz);
    const rest = ruleAfterSplit(
      row.recurrenceRule!,
      naive(row.startAt),
      naive(inst.originalStartAt),
    );
    const anchor = plainOccurrence(row, inst);
    const change = this.seriesChange(anchor, current, row, dto, rest);

    // One transaction: if creating the new series fails, the old one must not
    // stay truncated.
    return this.prisma.$transaction(async (tx) => {
      await tx.event.update({
        where: { id: row.id },
        data: {
          recurrenceRule: this.endBefore(row, inst.originalStartAt),
          sequence: { increment: 1 },
        },
      });
      const created = await tx.event.create({
        data: {
          calendarId: row.calendarId,
          kind: row.kind,
          title: row.title,
          description: row.description,
          location: row.location,
          color: row.color,
          visibility: row.visibility,
          busyStatus: row.busyStatus,
          notifications: (row.notifications ??
            undefined) as Prisma.InputJsonValue,
          meetingProvider: row.meetingProvider,
          meetingUrl: row.meetingUrl,
          meetingData: (row.meetingData ?? undefined) as Prisma.InputJsonValue,
          ...this.plainFields(dto),
          ...this.meetingChange(dto, row.meetingUrl),
          allDay: change.timing.allDay,
          startAt: change.timing.startAt,
          endAt: change.timing.endAt,
          startDate: change.timing.startDate,
          endDate: change.timing.endDate,
          timeZone: dto.timeZone ?? row.timeZone,
          recurrenceTimeZone: change.tz,
          recurrenceRule: change.rule,
          attendees: { createMany: { data: this.guests.copyData(row) } },
        },
        select: { id: true },
      });
      if (change.map) {
        await this.moveExceptions(tx, {
          fromId: row.id,
          toId: created.id,
          from: inst.originalStartAt,
          edited: inst.originalStartAt,
          retimed: change.retimed,
          map: change.map,
        });
        await this.clearOwnValues(
          tx,
          created.id,
          change.map(inst.originalStartAt),
          dto,
        );
      }
      // Reminders that went out for these dates already do not go out again.
      if (!change.retimed) {
        const unchanged = this.unchangedReminders(row, dto);
        await tx.eventReminderDelivery.updateMany({
          where: {
            eventId: row.id,
            occurrenceAt: { gte: inst.originalStartAt },
            ...(unchanged ? { notificationId: { in: unchanged } } : {}),
          },
          data: { eventId: created.id },
        });
      }
      return created.id;
    });
  }

  /**
   * A reminder is sent at most once per (event, reminder, occurrence). After
   * an edit that moves the event, every reminder is due again; after one that
   * changes a reminder, only that one is. An edit that touches neither (a new
   * title) must not make an already-sent reminder go out a second time.
   */
  private async forgetStaleReminders(
    before: EventRow,
    after: Timing,
    dto: UpdateEventDto,
  ): Promise<void> {
    if (!sameTiming(before, after)) {
      await this.prisma.eventReminderDelivery.deleteMany({
        where: { eventId: before.id },
      });
      return;
    }
    const unchanged = this.unchangedReminders(before, dto);
    if (!unchanged) return;
    await this.prisma.eventReminderDelivery.deleteMany({
      where: { eventId: before.id, notificationId: { notIn: unchanged } },
    });
  }

  /** Ids of the reminders an edit leaves as they were; null when it is all of them. */
  private unchangedReminders(
    before: EventRow,
    dto: UpdateEventDto,
  ): string[] | null {
    if (dto.notifications === undefined) return null;
    const previous = new Map(
      (Array.isArray(before.notifications)
        ? (before.notifications as { id?: unknown }[])
        : []
      ).map((n) => [n?.id, stableJson(n)]),
    );
    return dto.notifications
      .filter((n) => previous.get(n.id) === stableJson(n))
      .map((n) => n.id);
  }

  // ── Guests ──────────────────────────────────────────────────────────

  async createInvitations(
    userId: string,
    eventId: string,
    requested: GuestEntry[],
  ) {
    const viewer = await this.viewer(userId);
    const row = await this.findRow(
      parseInstanceId(eventId)?.masterId ?? eventId,
    );
    if (!row) throw new NotFoundException('Event not found');
    const access = accessTo(viewer, row);
    if (!canInviteTo(viewer, row, access) || row.kind === 'task')
      throw new ForbiddenException('Forbidden');
    const people = canEditCalendar(access)
      ? requested
      : this.broughtBy(viewer, row, requested);
    return this.guests.invite(viewer, row, people);
  }

  /** Answers an invitation from inside the app. Counts for the whole series. */
  async rsvpForUser(
    userId: string,
    eventId: string,
    rsvp: Rsvp,
  ): Promise<EventView> {
    const viewer = await this.viewer(userId);
    const row = await this.findRow(
      parseInstanceId(eventId)?.masterId ?? eventId,
    );
    if (!row || !accessTo(viewer, row) || !attendeeOf(viewer, row))
      throw new NotFoundException('Event not found');
    await this.guests.answer(row.id, viewer.email, rsvp);
    return this.getForUser(userId, eventId);
  }

  // ── Delete, trash, undo ─────────────────────────────────────────────

  async deleteForUser(
    userId: string,
    eventId: string,
    scope: RecurrenceScope = 'all',
    notify = true,
  ) {
    const viewer = await this.viewer(userId);
    const inst = parseInstanceId(eventId);
    const row = await this.findRow(inst?.masterId ?? eventId);
    if (!row) throw new NotFoundException('Event not found');
    const access = accessTo(viewer, row);
    if (access === 'guest') {
      // Not theirs to delete: it only leaves their own calendar.
      await this.guests.leave(row.id, viewer.email);
      return { ok: true };
    }
    if (!canEditCalendar(access) || (row.kind === 'task' && access !== 'owner'))
      throw new ForbiddenException('Forbidden');
    this.checkScope(scope, inst, row);

    if (scope === 'this') {
      const cancelled = { cancelled: true };
      await this.prisma.$transaction([
        this.prisma.eventRecurrenceException.upsert({
          where: {
            eventId_originalStartAt: {
              eventId: row.id,
              originalStartAt: inst!.originalStartAt,
            },
          },
          create: {
            eventId: row.id,
            originalStartAt: inst!.originalStartAt,
            ...cancelled,
          },
          update: cancelled,
        }),
        this.bumpSequence(row.id),
      ]);
      if (notify) await this.guests.notifyUpdated(viewer, row.id);
      return { ok: true };
    }

    // Nothing precedes the first occurrence, so deleting "this and following"
    // from it deletes the whole series. Truncating instead would leave an
    // empty series that still shows up in search.
    if (
      scope === 'following' &&
      inst!.originalStartAt.getTime() > row.startAt.getTime()
    ) {
      await this.prisma.event.update({
        where: { id: row.id },
        data: {
          recurrenceRule: this.endBefore(row, inst!.originalStartAt),
          sequence: { increment: 1 },
        },
      });
      if (notify) await this.guests.notifyUpdated(viewer, row.id);
      return { ok: true };
    }

    await this.prisma.event.update({
      where: { id: row.id },
      data: { deletedAt: new Date(), sequence: { increment: 1 } },
    });
    if (notify) await this.guests.notifyCancelled(row);
    return { ok: true };
  }

  private bumpSequence(eventId: string) {
    return this.prisma.event.update({
      where: { id: eventId },
      data: { sequence: { increment: 1 } },
    });
  }

  async listTrash(userId: string) {
    const rows = await this.prisma.event.findMany({
      where: { calendar: { ownerId: userId }, deletedAt: { not: null } },
      orderBy: { deletedAt: 'desc' },
      take: 500,
      select: { ...EVENT_SELECT, deletedAt: true },
    });
    const viewer = await this.viewer(userId);
    return rows.flatMap(({ deletedAt, ...ev }) => {
      const view = presentEvent(viewer, masterToInstance(ev));
      return view
        ? [{ ...view, recurrenceRule: ev.recurrenceRule, deletedAt }]
        : [];
    });
  }

  /** Undo: brings back a deleted event, or one deleted occurrence of a series. */
  async restoreForUser(userId: string, eventId: string): Promise<EventView> {
    const viewer = await this.viewer(userId);
    const inst = parseInstanceId(eventId);
    const row = await this.prisma.event.findUnique({
      where: { id: inst?.masterId ?? eventId },
      select: { ...EVENT_SELECT, deletedAt: true },
    });
    if (!row || !canEditCalendar(accessTo(viewer, row)))
      throw new NotFoundException('Event not found');

    if (inst) {
      const { count } = await this.prisma.eventRecurrenceException.updateMany({
        where: {
          eventId: row.id,
          originalStartAt: inst.originalStartAt,
          cancelled: true,
        },
        data: { cancelled: false },
      });
      if (count === 0) throw new ConflictException('Nothing to restore');
      await this.bumpSequence(row.id);
    } else {
      if (!row.deletedAt) throw new ConflictException('Nothing to restore');
      await this.prisma.event.update({
        where: { id: row.id },
        data: { deletedAt: null, sequence: { increment: 1 } },
      });
    }
    await this.guests.notifyUpdated(viewer, row.id);
    return this.getForUser(userId, eventId);
  }

  /** Empties the trash, or deletes one event in it for good. */
  async purgeTrash(userId: string, eventId?: string): Promise<number> {
    const { count } = await this.prisma.event.deleteMany({
      where: {
        calendar: { ownerId: userId },
        deletedAt: { not: null },
        ...(eventId ? { id: eventId } : {}),
      },
    });
    if (eventId && count === 0) throw new NotFoundException('Event not found');
    return count;
  }

  /** The nightly job: everything that has been in the trash long enough. */
  async purgeExpired(now = new Date()): Promise<number> {
    const { count } = await this.prisma.event.deleteMany({
      where: {
        deletedAt: { lt: new Date(now.getTime() - TRASH_DAYS * DAY_MS) },
      },
    });
    return count;
  }

  // ── Export ──────────────────────────────────────────────────────────

  /** Whole events with their changes, for .ics files. Tasks are left out. */
  async icsSources(calendarIds: string[]): Promise<IcsSource[]> {
    const events = await this.prisma.event.findMany({
      where: {
        calendarId: { in: calendarIds },
        deletedAt: null,
        kind: 'event',
      },
      orderBy: { startAt: 'asc' },
      take: 10_000,
      select: EVENT_SELECT,
    });
    const exceptions = await this.prisma.eventRecurrenceException.findMany({
      where: { event: { calendarId: { in: calendarIds }, deletedAt: null } },
      select: EXCEPTION_SELECT,
    });
    const byEvent = new Map<string, ExceptionRow[]>();
    for (const ex of exceptions) {
      byEvent.set(ex.eventId, [...(byEvent.get(ex.eventId) ?? []), ex]);
    }
    return events.map((event) => ({
      event,
      exceptions: byEvent.get(event.id) ?? [],
    }));
  }
}
