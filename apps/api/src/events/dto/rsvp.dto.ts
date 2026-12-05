import { IsIn } from 'class-validator';

export const RSVP_VALUES = ['accepted', 'declined', 'tentative'] as const;

export class RsvpDto {
  @IsIn(RSVP_VALUES)
  rsvp!: (typeof RSVP_VALUES)[number];
}
