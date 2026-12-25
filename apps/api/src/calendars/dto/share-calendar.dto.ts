import { IsEmail, IsIn, MaxLength } from 'class-validator';
import { SHARE_ROLES, type ShareRole } from '../../events/access';

export class ShareCalendarDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsIn(SHARE_ROLES)
  role!: ShareRole;
}

export class ChangeShareDto {
  @IsIn(SHARE_ROLES)
  role!: ShareRole;
}
