import { IsOptional, IsString, MaxLength } from 'class-validator';
import { IsTimeZone } from '../../events/dto/validators';

/** Optional body of the demo sign-in: the visitor's own time zone. */
export class DemoDto {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  @IsTimeZone()
  timeZone?: string;
}
