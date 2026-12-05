import { Equals } from 'class-validator';

/** The caller must send the literal word, so a stray request cannot delete an account. */
export class DeleteAccountDto {
  @Equals('DELETE', { message: 'confirm must be the word DELETE' })
  confirm!: string;
}
