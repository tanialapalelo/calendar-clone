import { ArrayMaxSize, ArrayMinSize, IsArray } from 'class-validator';
import { IsGuestList, MAX_GUESTS } from './guest-list';

export class CreateInvitationsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_GUESTS)
  @IsGuestList()
  emails!: Array<string | { email: string; permissions?: string[] }>;
}
