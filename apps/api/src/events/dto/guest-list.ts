import {
  isEmail,
  registerDecorator,
  type ValidationOptions,
} from 'class-validator';

/** Most guests one request may name. Each one is a real email, so this is an abuse cap. */
export const MAX_GUESTS = 20;
const MAX_EMAIL_LENGTH = 254;
const MAX_PERMISSIONS = 10;

export type GuestEntry = string | { email: string; permissions?: unknown };

function validEmail(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    value.length <= MAX_EMAIL_LENGTH &&
    // Legal in a quoted address, but it would break the line it is written on.
    !/[\s"]/.test(value) &&
    isEmail(value)
  );
}

/** A guest is an email string, or { email, permissions? } with a valid email. */
export function isGuestEntry(value: unknown): value is GuestEntry {
  if (typeof value === 'string') return validEmail(value);
  if (!value || typeof value !== 'object') return false;
  const entry = value as { email?: unknown; permissions?: unknown };
  if (!validEmail(entry.email)) return false;
  if (entry.permissions === undefined) return true;
  return (
    Array.isArray(entry.permissions) &&
    entry.permissions.length <= MAX_PERMISSIONS &&
    entry.permissions.every((p) => typeof p === 'string' && p.length <= 32)
  );
}

/** class-validator decorator: every item must satisfy isGuestEntry. */
export function IsGuestList(options?: ValidationOptions) {
  return (target: object, propertyName: string) => {
    registerDecorator({
      name: 'isGuestList',
      target: target.constructor,
      propertyName,
      options: {
        message: `${propertyName} must contain valid email addresses`,
        ...options,
      },
      validator: {
        validate: (value: unknown) =>
          Array.isArray(value) && value.every(isGuestEntry),
      },
    });
  };
}
