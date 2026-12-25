import {
  IsBoolean,
  IsEmail,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  registerDecorator,
} from 'class-validator';
import { IsTimeZone } from '../../events/dto/validators';
import { type Availability, isAvailability } from '../availability';

function IsAvailability() {
  return (target: object, propertyName: string) =>
    registerDecorator({
      name: 'isAvailability',
      target: target.constructor,
      propertyName,
      options: { message: `${propertyName} must be weekly hours` },
      validator: { validate: isAvailability },
    });
}

export class UpdateScheduleDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  title?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  location?: string;

  @IsOptional()
  @IsInt()
  @Min(5)
  @Max(480)
  durationMin?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(240)
  bufferMin?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(43_200)
  minNoticeMin?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  maxDaysAhead?: number;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  @IsTimeZone()
  timeZone?: string;

  @IsOptional()
  @IsAvailability()
  availability?: Availability;

  @IsOptional()
  @IsBoolean()
  active?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(64)
  calendarId?: string;
}

export class CreateScheduleDto extends UpdateScheduleDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  declare title: string;

  @IsInt()
  @Min(5)
  @Max(480)
  declare durationMin: number;

  @IsString()
  @MaxLength(64)
  @IsTimeZone()
  declare timeZone: string;

  @IsAvailability()
  declare availability: Availability;
}

export class BookDto {
  @IsISO8601()
  start!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(100)
  name!: string;

  @IsEmail()
  @Matches(/^[^\s"]+$/)
  @MaxLength(254)
  email!: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}
