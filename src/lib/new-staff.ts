/**
 * Minimal extraction of the release-candidate helper that mints temporary
 * passwords for first-login accounts. Only `generateTemporaryPassword` is
 * included: the rest of the release `new-staff` module (form preparation,
 * staff-creation validation) belongs to the separate new-staff workflow and is
 * not part of this first-login fix.
 */

/** 24 independent six-bit selections. No predictable prefix or insecure fallback. */
export function generateTemporaryPassword(): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let value: string;
  do {
    const bytes = crypto.getRandomValues(new Uint8Array(24));
    value = Array.from(bytes, (byte) => alphabet[byte & 63]).join("");
  } while (!/[A-Za-z]/.test(value) || !/[0-9]/.test(value));
  return value;
}
