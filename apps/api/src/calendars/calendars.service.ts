import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'crypto';
import { frontendUrl } from '../common/config/urls';
import type { ShareRole } from '../events/access';
import { PrismaService } from '../prisma/prisma.service';
import { CreateCalendarDto } from './dto/create-calendar.dto';
import { UpdateCalendarDto } from './dto/update-calendar.dto';

/** Fields returned for every calendar response — never expose ownerId directly. */
const CALENDAR_SELECT = {
  id: true,
  name: true,
  color: true,
  createdAt: true,
  updatedAt: true,
} as const;

export type CalendarView = {
  id: string;
  name: string;
  color: string | null;
  createdAt: Date;
  updatedAt: Date;
  /** What the person asking may do with it. */
  access: 'owner' | ShareRole;
  /** Who it belongs to, for calendars shared by someone else. */
  owner: { email: string; name: string | null } | null;
};

/** People one calendar can be shared with. */
const MAX_SHARES = 50;

@Injectable()
export class CalendarsService {
  constructor(private readonly prisma: PrismaService) {}

  // ── Read ─────────────────────────────────────────────────────────────

  /** Own calendars first, then the ones shared by others that were added. */
  async listForUser(userId: string): Promise<CalendarView[]> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true },
    });
    if (!user) return [];
    const own = await this.prisma.calendar.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
      select: CALENDAR_SELECT,
    });
    const shared = await this.prisma.calendarShare.findMany({
      where: { email: user.email, acceptedAt: { not: null } },
      orderBy: { createdAt: 'asc' },
      select: {
        role: true,
        calendar: {
          select: {
            ...CALENDAR_SELECT,
            owner: { select: { email: true, name: true } },
          },
        },
      },
    });
    return [
      ...own.map((c) => ({ ...c, access: 'owner' as const, owner: null })),
      ...shared.map(({ role, calendar }) => ({
        ...calendar,
        access: role as ShareRole,
      })),
    ];
  }

  /** A calendar this person owns, or 404. */
  async ownedBy(userId: string, id: string) {
    const cal = await this.prisma.calendar.findFirst({
      where: { id, ownerId: userId },
      select: { ...CALENDAR_SELECT, feedToken: true },
    });
    if (!cal) throw new NotFoundException('Calendar not found');
    return cal;
  }

  // ── Sharing ──────────────────────────────────────────────────────────

  /** The owner manages sharing, and so may people given the manager role. */
  private async manageable(userId: string, id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { email: true, isDemo: true },
    });
    const calendar =
      user &&
      (await this.prisma.calendar.findFirst({
        where: {
          id,
          OR: [
            { ownerId: userId },
            {
              shares: {
                some: {
                  email: user.email,
                  role: 'manager',
                  acceptedAt: { not: null },
                },
              },
            },
          ],
        },
        select: { id: true, owner: { select: { email: true } } },
      }));
    if (!user || !calendar) throw new NotFoundException('Calendar not found');
    return { user, calendar };
  }

  async listShares(userId: string, id: string) {
    await this.manageable(userId, id);
    const rows = await this.prisma.calendarShare.findMany({
      where: { calendarId: id },
      orderBy: { createdAt: 'asc' },
      select: { id: true, email: true, role: true, acceptedAt: true },
    });
    return rows.map(({ acceptedAt, ...r }) => ({
      ...r,
      accepted: acceptedAt !== null,
    }));
  }

  async share(userId: string, id: string, rawEmail: string, role: ShareRole) {
    const { user, calendar } = await this.manageable(userId, id);
    // A demo account is anonymous: it must not be able to reach real people.
    if (user.isDemo)
      throw new ForbiddenException('Sharing is disabled in the demo');
    const email = rawEmail.trim().toLowerCase();
    if (email === calendar.owner.email)
      throw new BadRequestException('This person owns the calendar');
    const existing = await this.prisma.calendarShare.count({
      where: { calendarId: id, email: { not: email } },
    });
    if (existing >= MAX_SHARES)
      throw new BadRequestException(
        `A calendar can be shared with at most ${MAX_SHARES} people`,
      );
    await this.prisma.calendarShare.upsert({
      where: { calendarId_email: { calendarId: id, email } },
      create: { calendarId: id, email, role },
      update: { role },
    });
    return this.listShares(userId, id);
  }

  async changeShare(
    userId: string,
    id: string,
    shareId: string,
    role: ShareRole,
  ) {
    await this.manageable(userId, id);
    const { count } = await this.prisma.calendarShare.updateMany({
      where: { id: shareId, calendarId: id },
      data: { role },
    });
    if (count === 0) throw new NotFoundException('Share not found');
    return this.listShares(userId, id);
  }

  async unshare(userId: string, id: string, shareId: string) {
    await this.manageable(userId, id);
    const { count } = await this.prisma.calendarShare.deleteMany({
      where: { id: shareId, calendarId: id },
    });
    if (count === 0) throw new NotFoundException('Share not found');
  }

  /** Calendars offered to this person that they have not added yet. */
  async offers(email: string) {
    const rows = await this.prisma.calendarShare.findMany({
      where: { email, acceptedAt: null },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: {
        role: true,
        calendar: {
          select: {
            id: true,
            name: true,
            color: true,
            owner: { select: { email: true, name: true } },
          },
        },
      },
    });
    return rows.map(({ role, calendar }) => ({ ...calendar, access: role }));
  }

  async acceptOffer(email: string, calendarId: string) {
    // The other half of "demo accounts cannot share": they cannot join either.
    const demo = await this.prisma.user.count({
      where: { email, isDemo: true },
    });
    if (demo > 0)
      throw new ForbiddenException('Sharing is disabled in the demo');
    const { count } = await this.prisma.calendarShare.updateMany({
      where: { calendarId, email },
      data: { acceptedAt: new Date() },
    });
    if (count === 0) throw new NotFoundException('Calendar not found');
  }

  /** Declines an offer, or removes a shared calendar from the list. */
  async leave(email: string, calendarId: string) {
    const { count } = await this.prisma.calendarShare.deleteMany({
      where: { calendarId, email },
    });
    if (count === 0) throw new NotFoundException('Calendar not found');
  }

  // ── Secret address ───────────────────────────────────────────────────

  private feedUrl(token: string): string {
    return `${frontendUrl()}/v1/feeds/${token}/calendar.ics`;
  }

  async feed(userId: string, id: string) {
    const { feedToken } = await this.ownedBy(userId, id);
    return { url: feedToken ? this.feedUrl(feedToken) : null };
  }

  /** Makes a new secret address. The old one stops working at once. */
  async resetFeed(userId: string, id: string) {
    await this.ownedBy(userId, id);
    const feedToken = randomBytes(32).toString('base64url');
    await this.prisma.calendar.update({ where: { id }, data: { feedToken } });
    return { url: this.feedUrl(feedToken) };
  }

  async disableFeed(userId: string, id: string) {
    await this.ownedBy(userId, id);
    await this.prisma.calendar.update({
      where: { id },
      data: { feedToken: null },
    });
  }

  byFeedToken(token: string) {
    return this.prisma.calendar.findUnique({
      where: { feedToken: token },
      select: { id: true, name: true },
    });
  }

  async getForUser(userId: string, id: string) {
    // findFirst with the ownership filter in the WHERE clause: one query, no leak.
    const cal = await this.prisma.calendar.findFirst({
      where: { id, ownerId: userId },
      select: CALENDAR_SELECT,
    });
    if (!cal) throw new NotFoundException('Calendar not found');
    return cal;
  }

  // ── Create ───────────────────────────────────────────────────────────

  createForUser(userId: string, dto: CreateCalendarDto) {
    return this.prisma.calendar.create({
      data: {
        ownerId: userId,
        name: dto.name,
        color: dto.color ?? '#039BE5',
      },
      select: CALENDAR_SELECT,
    });
  }

  // ── Update ───────────────────────────────────────────────────────────

  async updateForUser(userId: string, id: string, dto: UpdateCalendarDto) {
    // Atomic ownership-conditioned update: count===0 ⇒ not found OR not owned.
    const res = await this.prisma.calendar.updateMany({
      where: { id, ownerId: userId },
      data: {
        ...(dto.name !== undefined && { name: dto.name }),
        ...(dto.color !== undefined && { color: dto.color }),
      },
    });
    if (res.count === 0) throw new NotFoundException('Calendar not found');

    // Re-read for a shaped response (still cheap: indexed PK lookup).
    return this.prisma.calendar.findUniqueOrThrow({
      where: { id },
      select: CALENDAR_SELECT,
    });
  }

  // ── Delete ───────────────────────────────────────────────────────────

  async deleteForUser(userId: string, id: string) {
    const res = await this.prisma.calendar.deleteMany({
      where: { id, ownerId: userId },
    });
    if (res.count === 0) throw new NotFoundException('Calendar not found');
  }

  // ── Utility ──────────────────────────────────────────────────────────

  async ensureDefaultCalendar(userId: string) {
    // Make sure the user actually exists — avoid a Prisma P2003 foreign-key error
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new NotFoundException('User not found');

    const existing = await this.prisma.calendar.findFirst({
      where: { ownerId: userId },
      orderBy: { createdAt: 'asc' },
      select: CALENDAR_SELECT,
    });
    if (existing) return existing;

    return this.prisma.calendar.create({
      data: { ownerId: userId, name: 'Personal', color: '#0B57D0' },
      select: CALENDAR_SELECT,
    });
  }
}
