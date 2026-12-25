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

export class CreateEventDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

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

  /**
   * Timed events:
   * - required
   * All-day events:
   * - still accepted for backward compatibility
   * - will be normalized to midnight boundaries using timeZone/recurrenceTimeZone
   */
  @IsISO8601()
  @IsCalendarDate()
  startAt!: string;

  @IsISO8601()
  @IsCalendarDate()
  endAt!: string;

  /**
   * All-day events (preferred, Google-like):
   * date-only string in YYYY-MM-DD
   * endDate is exclusive (like Google Calendar)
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
  @IsString()
  @MaxLength(64)
  calendarId?: string;

  @IsOptional()
  @IsHexColorValue()
  color?: string | null;

  /**
   * Rule-only RRULE string (no "RRULE:" prefix), e.g.:
   * "FREQ=WEEKLY;BYDAY=TU" or "FREQ=WEEKLY;BYDAY=TU;COUNT=10"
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

  // Guests can be an array of email strings or objects { email, permissions }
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

  // Meeting-related (MVP: Jitsi)
  @IsOptional()
  @IsBoolean()
  addMeeting?: boolean; // if true, backend will generate a Jitsi URL on save

  @IsOptional()
  @IsString()
  @MaxLength(32)
  meetingProvider?: string;

  @IsOptional()
  @IsString()
  @IsHttpUrl()
  @MaxLength(2048)
  meetingUrl?: string; // optional client-supplied URL (backend will accept but may generate)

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

  /** Default 'event'. A task is personal: no guests, no meeting. */
  @IsOptional()
  @IsIn(['event', 'task'])
  kind?: 'event' | 'task';
}
