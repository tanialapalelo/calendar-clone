import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { IsGuestList, MAX_GUESTS } from './guest-list';
import { IsHttpUrl, IsRecurrenceRule, IsTimeZone } from './validators';

export class CreateEventDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(8000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  location?: string;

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
  startAt!: string;

  @IsISO8601()
  endAt!: string;

  /**
   * All-day events (preferred, Google-like):
   * date-only string in YYYY-MM-DD
   * endDate is exclusive (like Google Calendar)
   */
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  startDate?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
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
  @IsString()
  @MaxLength(32)
  color?: string;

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
  notifications?: Record<string, unknown>[];

  @IsOptional()
  @IsString()
  @MaxLength(32)
  visibility?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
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
  meetingData?: Record<string, unknown>;

  // allow forcing regeneration of meeting URL (transient client-side flag)
  @IsOptional()
  @IsBoolean()
  regenerateMeeting?: boolean;
}
