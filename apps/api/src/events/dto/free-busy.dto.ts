import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';
import { MAX_GUESTS } from './guest-list';

export class FreeBusyDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_GUESTS + 1)
  @IsEmail({}, { each: true })
  emails!: string[];

  @IsISO8601()
  from!: string;

  @IsISO8601()
  to!: string;

  /** The event being planned: it is no reason to call its own time busy. */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  excludeEventId?: string;
}
