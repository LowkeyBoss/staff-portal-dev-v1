/**
 * Single source of truth for the portal's password-change policy.
 *
 * The backend (pride-portal-backend-v1, `newPasswordInput` in src/lib/auth.ts)
 * enforces the same rules server-side and is authoritative; this module exists
 * so the UI can fail fast with honest messages. The two implementations MUST
 * stay in sync — the character class is defined identically on both sides:
 *
 *   allowed: printable ASCII (U+0020–U+007E), Unicode letters (\p{L}),
 *            Unicode marks (\p{M}), Unicode numbers (\p{N}),
 *            Unicode punctuation (\p{P}) including ordinary keyboard
 *            symbols and punctuation, currency signs (\p{Sc})
 *   rejected: everything else — notably emoji/pictographs (\p{So}),
 *            control characters (\p{Cc}) and format characters such as ZWJ (\p{Cf})
 *
 * Rules (both sides):
 *   - Raw value: 1–200 characters, never trimmed, never modified on the wire.
 *   - Effective length: the value minus leading/trailing whitespace must be >= 10.
 *   - No required character-type mix (letters-only, digits-only or symbols-only
 *     passwords are all acceptable).
 *   - Whitespace is preserved in the stored password; it counts toward the
 *     10-character floor when it is internal to the value.
 *
 * Do not add a "required mix" back without changing the backend in lockstep.
 */

export const PASSWORD_MIN_EFFECTIVE_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 200;

const ALLOWED_CHAR = /[\x20-\x7E\p{L}\p{M}\p{N}\p{P}\p{Sc}]/u;

/** True when every code point is an ordinary password character. */
export function isPasswordCharsetAllowed(value: string): boolean {
  for (const ch of value) {
    if (!ALLOWED_CHAR.test(ch)) return false;
  }
  return true;
}

/** Returns a user-facing error message, or null when the candidate is acceptable. */
export function validateNewPassword(next: string, current: string): string | null {
  if (typeof next !== "string" || next.length === 0) return "Enter a new password.";
  if (next.length > PASSWORD_MAX_LENGTH) return `Use ${PASSWORD_MAX_LENGTH} characters or fewer.`;
  if (next.trim().length < PASSWORD_MIN_EFFECTIVE_LENGTH) {
    return `Use at least ${PASSWORD_MIN_EFFECTIVE_LENGTH} characters (not counting leading or trailing spaces).`;
  }
  if (!isPasswordCharsetAllowed(next)) {
    return "Passwords can't include emoji or unsupported symbols. Use letters, numbers, spaces and ordinary keyboard punctuation.";
  }
  if (next.trim() === current.trim()) return "Choose a password different from your temporary one.";
  return null;
}
