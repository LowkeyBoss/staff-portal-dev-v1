import { canonicalDate, dayKey, utcDay } from "./dates";
import { IS_PRODUCTION } from "@/config/app.config";
import type { Role } from "@/lib/types";
import type { NewStaffInput } from "@/services/types";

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

export function newStaffForm(now = new Date()) {
  const two = (n: number) => String(n).padStart(2, "0");
  return {
    displayName: "", username: "", discordUsername: "", discordId: "", birthday: "", birthYear: "",
    staffSince: `${two(now.getUTCMonth() + 1)}-${two(now.getUTCDate())}-${now.getUTCFullYear()}`,
    role: "junior_mod" as Role, pronouns: "they/them", timezone: "America/New_York",
    tempPassword: generateTemporaryPassword(), avatar: "", banner: "",
  };
}

export function prepareNewStaff(form: ReturnType<typeof newStaffForm>, allowed: readonly Role[], now = new Date()): {
  input: NewStaffInput | null;
  errors: Record<string, string>;
} {
  const errors: Record<string, string> = {};
  const displayName = form.displayName.trim();
  const username = form.username.trim().toLowerCase();
  const pronouns = form.pronouns.trim();
  const timezone = form.timezone.trim();
  const discordUsername = form.discordUsername.trim();
  const discordId = form.discordId.trim();
  const { role, tempPassword } = form;
  if (displayName.length < 2 || displayName.length > 80) errors.displayName = "Enter a display name of 2–80 characters.";
  if (!/^[a-z0-9_.-]{3,40}$/.test(username)) errors.username = "3–40 characters: letters, numbers, dots, underscores or hyphens.";
  if (!pronouns || pronouns.length > 40) errors.pronouns = "Enter pronouns (up to 40 characters).";
  if (!allowed.includes(role)) errors.role = "Choose a rank you can assign.";
  try { new Intl.DateTimeFormat("en", { timeZone: timezone }); }
  catch { errors.timezone = "Choose a valid time zone."; }
  if (discordUsername || discordId) {
    if (!discordUsername || discordUsername.length > 100) errors.discordUsername = "Enter the matching Discord username or clear both fields.";
    if (!/^\d{15,20}$/.test(discordId)) errors.discordId = "Enter the 15–20 digit Discord ID or clear both fields.";
  }

  const birthday = form.birthday.trim();
  const staffSince = form.staffSince.trim();
  const birthYear = Number(birthday.slice(-4));
  if(form.birthYear && form.birthYear !== String(birthYear)) errors.birthYear="Birth year must match the full birthday.";
  if (!canonicalDate(staffSince) || dayKey(staffSince)>dayKey(utcDay(now))) errors.staffSince = "Enter a valid join date not in the future.";
  if (!canonicalDate(birthday) || birthYear < 1900 || dayKey(birthday)>dayKey(staffSince)) errors.birthday = "Enter a full birthday on or before the join date.";

  if (tempPassword.trim().length < 10 || tempPassword.length > 200 || !/[A-Za-z]/.test(tempPassword) || !/\d/.test(tempPassword)) {
    errors.tempPassword = "Use 10–200 characters with letters and numbers.";
  }
  for (const key of ["avatar", "banner"] as const) {
    const url = form[key].trim();
    if (!url || (!IS_PRODUCTION && url.startsWith("data:"))) continue;
    if (url.length > 700 || !/^https:\/\/(?:[\w-]+\.)*res\.cloudinary\.com\//i.test(url)) {
      errors[key] = "Use an HTTPS image URL from the portal’s Cloudinary account, or leave this blank.";
    }
  }
  if (Object.keys(errors).length) return { input: null, errors };
  return {
    errors,
    input: {
      username, displayName, pronouns, timezone, role, birthday, birthYear, staffSince, tempPassword,
      ...(discordId ? { discordId, discordUsername } : {}),
      avatar: form.avatar.trim() || null, banner: form.banner.trim() || null,
    },
  };
}
