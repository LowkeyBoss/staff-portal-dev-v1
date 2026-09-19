/**
 * Seeds the production auth tables (staff_accounts) so real sign-in works after deploy.
 *
 *   node scripts/seed.mjs
 *
 * Every seeded account uses the password in SEED_PASSWORD (default "ChangeMe!2026") and is
 * flagged `mustChangePassword`, so the member sets their own on first sign-in.
 * Requires DATABASE_URL (read from .env automatically).
 */
import { scryptSync, randomBytes } from "node:crypto";
import fs from "node:fs";
import pg from "pg";

if (!process.env.DATABASE_URL && fs.existsSync(".env")) {
  for (const line of fs.readFileSync(".env", "utf8").split("\n")) {
    const m = /^\s*([A-Z_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (m) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
if (!process.env.DATABASE_URL) {
  console.error("DATABASE_URL is not set.");
  process.exit(1);
}

const SEED_PASSWORD = process.env.SEED_PASSWORD ?? "ChangeMe!2026";
const hash = (pw) => {
  const salt = randomBytes(16).toString("hex");
  return `scrypt$${salt}$${scryptSync(pw, salt, 64).toString("hex")}`;
};
const avatar = (seed) => `https://api.dicebear.com/9.x/notionists-neutral/svg?seed=${encodeURIComponent(seed)}&backgroundType=gradientLinear&backgroundColor=c0aede,b6e3f4,ffd5dc,d1d4f9,ffdfbf`;
const banner = (seed) => `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(seed)}&backgroundColor=c0aede,b6e3f4,ffd5dc,d1d4f9,ffdfbf,ffedb8`;

/** [id, username, displayName, rank, birthday(MM-DD), status] */
const ROSTER = [
  ["PH-0001", "carlos", "Carlos", "owner", "03-14", "active"],
  ["PH-0002", "priya", "Priya Nair", "admin", "01-22", "active"],
  ["PH-0003", "elliot", "Elliot Brooks-Kane", "admin", "11-08", "active"],
  ["PH-0004", "dana", "Dana Whitfield", "admin", "06-30", "active"],
  ["PH-0005", "taylor", "Taylor Quinn", "senior_mod", "09-12", "active"],
  ["PH-0006", "jordan", "Jordan Ashby", "senior_mod", "04-02", "active"],
  ["PH-0007", "rio", "Rio Tanaka", "senior_mod", "08-19", "active"],
  ["PH-0008", "maya", "Maya Lindqvist", "senior_mod", "12-05", "active"],
  ["PH-0009", "alex", "Alex Rivera", "moderator", "05-21", "active"],
  ["PH-0010", "jamie", "Jamie Chen", "moderator", "07-09", "active"],
  ["PH-0011", "morgan", "Morgan Okafor", "moderator", "10-17", "active"],
  ["PH-0012", "sam", "Sam Delacroix", "moderator", "02-28", "active"],
  ["PH-0013", "kai", "Kai Petrova", "moderator", "03-03", "active"],
  ["PH-0014", "lena", "Lena Marsh", "moderator", "09-27", "disabled"],
  ["PH-0015", "ezra", "Ezra Coleman", "junior_mod", "06-11", "active"],
  ["PH-0016", "robin", "Robin Vasquez", "junior_mod", "08-04", "active"],
  ["PH-0017", "noa", "Noa Feldman", "junior_mod", "11-25", "active"],
  ["PH-0018", "theo", "Theo Bennett", "junior_mod", "04-16", "active"],
  ["PH-0019", "ivy", "Ivy Nakamura", "junior_mod", "01-07", "active"],
  ["PH-0020", "riley", "Riley Vance", "moderator", "07-30", "terminated"],
];

const STATUS_REASON = {
  disabled: "Temporarily disabled pending an administrator review.",
  terminated: "Violation of the Staff Code of Conduct (section 3 — misuse of moderation permissions).",
};

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const pw = hash(SEED_PASSWORD);
  let written = 0;
  for (const [id, username, displayName, rank, birthday, status] of ROSTER) {
    const n = Number(id.replace("PH-", ""));
    const discordId = `1${String(n * 7919 * 1000003).padStart(17, "0")}`;
    await client.query(
      `INSERT INTO staff_accounts
        (id, mod_id, username, email, discord_id, discord_username, display_name, avatar_url, banner_url, rank, birthday, status, status_reason, status_since, password_hash, token_version, must_change_password, created_at, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,1,$16,NOW(),NOW())
       ON CONFLICT (id) DO UPDATE SET
         username = EXCLUDED.username, display_name = EXCLUDED.display_name, rank = EXCLUDED.rank,
         birthday = EXCLUDED.birthday, status = EXCLUDED.status, status_reason = EXCLUDED.status_reason,
         avatar_url = EXCLUDED.avatar_url, banner_url = EXCLUDED.banner_url, updated_at = NOW()`,
      [
        id, id, username, `${username}@pridehaven.gg`, discordId, username, displayName,
        avatar(displayName), banner(displayName), rank, birthday, status,
        status === "active" ? null : STATUS_REASON[status], status === "active" ? null : new Date().toISOString(),
        pw, status === "active" ? false : true,
      ],
    );
    written += 1;
  }
  const { rows } = await client.query("SELECT count(*)::int AS n FROM staff_accounts");
  console.log(`Seeded ${written} staff accounts (${rows[0].n} total in staff_accounts).`);
  console.log(`Default password for every seeded account: ${SEED_PASSWORD}`);
  console.log("Accounts must change their password at first sign-in.");
} finally {
  await client.end();
}
