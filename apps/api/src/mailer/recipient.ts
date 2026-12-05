/**
 * Addresses the app must never send mail to: the unroutable domains it hands
 * out itself (demo accounts, Google users without a verified email) and
 * anything that is not shaped like an address. A second line of defence behind
 * the explicit demo checks at each call site.
 */
const SUPPRESSED_SUFFIXES = ['.invalid', '.local'];

export function isSuppressedRecipient(email: string): boolean {
  const at = email.lastIndexOf('@');
  if (at < 1) return true;
  const domain = email
    .slice(at + 1)
    .trim()
    .toLowerCase();
  if (!domain) return true;
  return SUPPRESSED_SUFFIXES.some((s) => domain.endsWith(s));
}
