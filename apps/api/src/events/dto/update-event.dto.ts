import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsISO8601,
  IsIn,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsGuestList, MAX_GUESTS } from './guest-list';
import type { NotificationItem } from '../../reminders/due-reminders';
import {
  IsCalendarDate,
  IsHexColorValue,
  IsHttpUrl,
  IsNotificationList,
  IsRecurrenceRule,
  IsSmallObject,
  IsTimeZone,
} from './validators';

export class UpdateEventDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  location?: string | null;

  @IsOptional()
  @IsBoolean()
  allDay?: boolean;

  @IsOptional()
  @IsISO8601()
  @IsCalendarDate()
  startAt?: string;

  @IsOptional()
  @IsISO8601()
  @IsCalendarDate()
  endAt?: string;

  /**
   * All-day events (preferred):
   * date-only string in YYYY-MM-DD, endDate exclusive.
   */
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsCalendarDate()
  startDate?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsCalendarDate()
  endDate?: string;

  @IsOptional()
  @IsString()
  @IsTimeZone()
  @MaxLength(64)
  timeZone?: string;

  @IsOptional()
  @IsHexColorValue()
  color?: string | null;

  /**
   * Rule-only RRULE string (no "RRULE:" prefix). Use null to clear recurrence.
   */
  @IsOptional()
  @IsString()
  @IsRecurrenceRule()
  @MaxLength(500)
  recurrenceRule?: string | null;

  @IsOptional()
  @IsString()
  @IsTimeZone()
  @MaxLength(64)
  recurrenceTimeZone?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_GUESTS)
  @IsGuestList()
  guests?: Array<string | { email: string; permissions?: unknown }>;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @IsNotificationList()
  notifications?: NotificationItem[];

  @IsOptional()
  @IsIn(['default', 'public', 'private'])
  visibility?: string;

  @IsOptional()
  @IsIn(['busy', 'free'])
  busyStatus?: string;

  // Meeting-related
  @IsOptional()
  @IsBoolean()
  addMeeting?: boolean; // request to create meeting on save

  @IsOptional()
  @IsString()
  @MaxLength(32)
  meetingProvider?: string;

  @IsOptional()
  @IsString()
  @IsHttpUrl()
  @MaxLength(2048)
  meetingUrl?: string | null;

  @IsOptional()
  @IsSmallObject()
  meetingData?: Record<string, unknown>;

  // allow forcing regeneration of meeting URL (transient client-side flag)
  @IsOptional()
  @IsBoolean()
  regenerateMeeting?: boolean;

  /** Tasks only: ticked off or not. */
  @IsOptional()
  @IsBoolean()
  completed?: boolean;

  /** False saves without emailing the guests. Default true. */
  @IsOptional()
  @IsBoolean()
  notifyGuests?: boolean;

  /** Moves the event (always the whole series) to another calendar. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  calendarId?: string;
}
