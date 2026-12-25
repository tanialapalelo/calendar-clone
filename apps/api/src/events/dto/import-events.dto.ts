import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsISO8601,
  IsOptional,
  IsString,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { CreateEventDto } from './create-event.dto';

export const MAX_IMPORT_BATCH = 50;

export class ImportEventDto extends CreateEventDto {
  /** UID from the .ics file. An event with the same one is not added twice. */
  @IsOptional()
  @IsString()
  @MaxLength(500)
  icalUid?: string;

  /** Occurrences of a series that were deleted (EXDATE). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsISO8601({}, { each: true })
  exdates?: string[];
}

export class ImportEventsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_IMPORT_BATCH)
  @ValidateNested({ each: true })
  @Type(() => ImportEventDto)
  events!: ImportEventDto[];
}
