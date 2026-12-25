import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsISO8601,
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
}
