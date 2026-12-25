import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import type { NotificationItem } from '../reminders/due-reminders';
import { IsNotificationList, IsTimeZone } from '../events/dto/validators';

const VIEWS = ['day', 'week', 'month', 'year', 'schedule', '4day'] as const;
export const DURATIONS = [15, 30, 45, 60, 90, 120] as const;

export type Settings = {
  weekStart: 0 | 1 | 6;
  timeFormat: '12h' | '24h';
  defaultView: (typeof VIEWS)[number];
  defaultDuration: (typeof DURATIONS)[number];
  showWeekends: boolean;
  showDeclined: boolean;
  showCompletedTasks: boolean;
  showWeekNumbers: boolean;
  dimPastEvents: boolean;
  secondaryTimeZone: string | null;
  defaultReminders: NotificationItem[];
  keyboardShortcuts: boolean;
  desktopNotifications: boolean;
};

export const DEFAULT_SETTINGS: Settings = {
  weekStart: 0,
  timeFormat: '12h',
  defaultView: 'month',
  defaultDuration: 60,
  showWeekends: true,
  showDeclined: true,
  showCompletedTasks: true,
  showWeekNumbers: false,
  dimPastEvents: true,
  secondaryTimeZone: null,
  defaultReminders: [
    { id: 'default', method: 'notification', amount: 30, unit: 'minutes' },
  ],
  keyboardShortcuts: true,
  desktopNotifications: false,
};

export class UpdateSettingsDto implements Partial<Settings> {
  @IsOptional()
  @Type(() => Number)
  @IsIn([0, 1, 6])
  weekStart?: 0 | 1 | 6;

  @IsOptional()
  @IsIn(['12h', '24h'])
  timeFormat?: '12h' | '24h';

  @IsOptional()
  @IsIn(VIEWS)
  defaultView?: Settings['defaultView'];

  @IsOptional()
  @IsIn(DURATIONS)
  defaultDuration?: Settings['defaultDuration'];

  @IsOptional()
  @IsBoolean()
  showWeekends?: boolean;

  @IsOptional()
  @IsBoolean()
  showDeclined?: boolean;

  @IsOptional()
  @IsBoolean()
  showCompletedTasks?: boolean;

  @IsOptional()
  @IsBoolean()
  showWeekNumbers?: boolean;

  @IsOptional()
  @IsBoolean()
  dimPastEvents?: boolean;

  /** Null hides the second column of hours. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  @IsTimeZone()
  secondaryTimeZone?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @IsNotificationList()
  defaultReminders?: NotificationItem[];

  @IsOptional()
  @IsBoolean()
  keyboardShortcuts?: boolean;

  @IsOptional()
  @IsBoolean()
  desktopNotifications?: boolean;
}
