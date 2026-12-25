import { Body, Controller, Get, Patch, Req, UseGuards } from '@nestjs/common';
import type { RequestWithUser } from '../auth/auth.types';
import { JwtCookieGuard } from '../auth/jwt-cookie.guard';
import { PrismaService } from '../prisma/prisma.service';
import { DEFAULT_SETTINGS, Settings, UpdateSettingsDto } from './settings.dto';

@Controller('settings')
@UseGuards(JwtCookieGuard)
export class SettingsController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  async get(@Req() req: RequestWithUser): Promise<Settings> {
    const user = await this.prisma.user.findUnique({
      where: { id: req.user!.sub },
      select: { settings: true },
    });
    return { ...DEFAULT_SETTINGS, ...(user?.settings as Partial<Settings>) };
  }

  @Patch()
  async update(
    @Req() req: RequestWithUser,
    @Body() dto: UpdateSettingsDto,
  ): Promise<Settings> {
    // Null only means something for the second time zone.
    const sent = Object.fromEntries(
      Object.entries(dto).filter(
        ([k, v]) =>
          v !== undefined && (v !== null || k === 'secondaryTimeZone'),
      ),
    );
    const next = { ...(await this.get(req)), ...sent };
    await this.prisma.user.update({
      where: { id: req.user!.sub },
      data: { settings: next },
    });
    return next;
  }
}
