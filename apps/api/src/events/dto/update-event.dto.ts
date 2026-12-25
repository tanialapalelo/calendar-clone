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

export class UpdateEventDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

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

  @IsOptional()
  @IsISO8601()
  startAt?: string;

  @IsOptional()
  @IsISO8601()
  endAt?: string;

  /**
   * All-day events (preferred):
   * date-only string in YYYY-MM-DD, endDate exclusive.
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
  @MaxLength(32)
  color?: string;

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
  guests?: string[];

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
  meetingUrl?: string;

  @IsOptional()
  meetingData?: Record<string, unknown>;

  // allow forcing regeneration of meeting URL (transient client-side flag)
  @IsOptional()
  @IsBoolean()
  regenerateMeeting?: boolean;
}
