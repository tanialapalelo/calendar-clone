/** The signing secret, or an error: a missing secret must never mean "unsigned". */
export function jwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('Missing JWT_SECRET');
  return secret;
}
