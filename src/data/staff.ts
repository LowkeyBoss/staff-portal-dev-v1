import type { AccountStatus, Role, StaffMember, StaffStatus, Standing, StandingPoint } from "@/lib/types";
import { iso, mmdd, monthsAgo, yearsAgo } from "./dates";

const avatarUrl = (seed: string) =>
  `https://api.dicebear.com/9.x/notionists-neutral/svg?seed=${encodeURIComponent(seed)}&backgroundType=gradientLinear&backgroundColor=c0aede,b6e3f4,ffd5dc,d1d4f9,ffdfbf`;
const bannerUrl = (seed: string) => `https://api.dicebear.com/9.x/shapes/svg?seed=${encodeURIComponent(seed)}&backgroundColor=c0aede,b6e3f4,ffd5dc,d1d4f9,ffdfbf,ffedb8`;

/** Accounts that are not able to sign in — used to exercise the blocked-access screens. */
const ACCOUNT_OVERRIDES: Record<string, { status: AccountStatus; reason: string; since: number; mustChangePassword?: boolean }> = {
  "PH-0014": { status: "disabled", reason: "Temporarily disabled pending an administrator review of extended inactivity.", since: 55 },
  "PH-0020": { status: "terminated", reason: "Violation of the Staff Code of Conduct (section 3 — misuse of moderation permissions).", since: 200 },
  "PH-0019": { status: "active", reason: "", since: 0, mustChangePassword: true },
};

/** Administrators mentor the ranks below them. */
const MENTORS: Record<string, string> = {
  "PH-0005": "PH-0004", "PH-0006": "PH-0002", "PH-0007": "PH-0003", "PH-0008": "PH-0004",
  "PH-0009": "PH-0005", "PH-0010": "PH-0006", "PH-0011": "PH-0006", "PH-0012": "PH-0005",
  "PH-0013": "PH-0004", "PH-0014": "PH-0004", "PH-0015": "PH-0005", "PH-0016": "PH-0005",
  "PH-0017": "PH-0005", "PH-0018": "PH-0006", "PH-0019": "PH-0005",
};

interface Seed {
  id: string;
  username: string;
  displayName: string;
  pronouns: string;
  role: Role;
  status: StaffStatus;
  staffSince: string;
  birthday: string;
  birthYear: number | null;
  timezone: string;
  bio: string;
  standing: Standing;
  standingScore: number;
  history: number[];
  stats: [reports: number, tickets: number, moderations: number, messages: number, voice: number, activity: number, trend: number[]];
  training: number;
  birthdayVisible?: boolean;
}

function build(s: Seed): StaffMember {
  const standingHistory: StandingPoint[] = s.history.map((score, i) => ({
    date: iso(-(s.history.length - 1 - i) * 90),
    score,
  }));
  const [reportsHandled, ticketsHandled, moderations, messages30d, voiceHours30d, activityScore, activityTrend] = s.stats;
  const n = Number(s.id.replace("PH-", "")) || 1;
  const override = ACCOUNT_OVERRIDES[s.id];
  const hourly = Array.from({ length: 24 }, (_, h) => {
    const peak = (n * 5) % 24;
    const dist = Math.abs(((h - peak + 12) % 24) - 12);
    return Math.max(4, Math.round((activityScore / 100) * 100 * Math.exp(-dist / 5)));
  });
  return {
    id: s.id,
    modId: s.id,
    discordId: `1${String(n * 7919 * 1000003).padStart(17, "0")}`,
    discordUsername: s.username,
    username: s.username,
    displayName: s.displayName,
    email: `${s.username}@pridehaven.gg`,
    avatar: avatarUrl(s.displayName),
    banner: bannerUrl(s.displayName),
    mentorId: MENTORS[s.id] ?? null,
    account: {
      status: override?.status ?? "active",
      statusReason: override?.reason || null,
      statusSince: override ? iso(-override.since) : null,
      tokenVersion: 1,
      mustChangePassword: override?.mustChangePassword ?? false,
    },
    pronouns: s.pronouns,
    role: s.role,
    status: s.status,
    staffSince: s.staffSince,
    birthday: s.birthday,
    birthYear: s.birthYear,
    birthdayVisible: s.birthdayVisible ?? true,
    timezone: s.timezone,
    bio: s.bio,
    standing: s.standing,
    standingScore: s.standingScore,
    standingHistory,
    statistics: {
      reportsHandled,
      ticketsHandled,
      moderations,
      messages30d,
      voiceHours30d,
      activityScore,
      activityTrend,
      actionMix: {
        warnings: Math.round(moderations * 0.52),
        mutes: Math.round(moderations * 0.31),
        kicks: Math.round(moderations * 0.09),
        bans: Math.max(0, moderations - Math.round(moderations * 0.52) - Math.round(moderations * 0.31) - Math.round(moderations * 0.09)),
      },
      avgResponseMinutes: Math.max(6, Math.round(180 - activityScore * 1.5)),
      hourly,
    },
    trainingProgress: s.training,
    createdAt: s.staffSince,
    updatedAt: iso(-1),
  };
}

export const STAFF_SEED: StaffMember[] = [
  build({ id: "PH-0001", username: "carlos", displayName: "Carlos", pronouns: "he/him", role: "owner", status: "active", staffSince: yearsAgo(4, -12), birthday: mmdd(45), birthYear: 1996, timezone: "America/New_York", bio: "Founder of Pride Haven. Building the safest, warmest corner of Discord for LGBTQ+ folks and allies.", standing: "outstanding", standingScore: 9.6, history: [9.2, 9.4, 9.5, 9.6], stats: [412, 388, 265, 3120, 42, 96, [88, 92, 90, 95, 93, 97, 96, 98]], training: 92 }),
  build({ id: "PH-0002", username: "priya", displayName: "Priya Nair", pronouns: "she/her", role: "admin", status: "active", staffSince: yearsAgo(3, -40), birthday: mmdd(2), birthYear: 1998, timezone: "Asia/Kolkata", bio: "Head of staff operations. I run evaluations, onboarding and the training program.", standing: "outstanding", standingScore: 9.3, history: [8.8, 9.0, 9.2, 9.3], stats: [356, 402, 198, 2740, 31, 94, [90, 91, 93, 92, 95, 94, 96, 94]], training: 100 }),
  build({ id: "PH-0003", username: "elliot", displayName: "Elliot Brooks-Kane", pronouns: "he/they", role: "admin", status: "active", staffSince: yearsAgo(2, -110), birthday: mmdd(-40), birthYear: 1995, timezone: "Europe/London", bio: "Community & events admin. Ask me about server events, partnerships and the bot stack.", standing: "good", standingScore: 8.9, history: [8.4, 8.6, 8.8, 8.9], stats: [288, 310, 176, 2210, 58, 91, [84, 86, 88, 90, 89, 92, 91, 93]], training: 100 }),
  build({ id: "PH-0004", username: "dana", displayName: "Dana Whitfield", pronouns: "she/her", role: "admin", status: "away", staffSince: yearsAgo(2, -20), birthday: mmdd(20), birthYear: 1993, timezone: "America/Chicago", bio: "Safety & policy admin. I own the moderation guidelines and the appeals process.", standing: "good", standingScore: 8.6, history: [8.7, 8.5, 8.6, 8.6], stats: [301, 255, 221, 1680, 12, 82, [86, 84, 80, 83, 81, 79, 82, 84]], training: 100 }),
  build({ id: "PH-0005", username: "taylor", displayName: "Taylor Quinn", pronouns: "they/them", role: "senior_mod", status: "active", staffSince: yearsAgo(2, 25), birthday: mmdd(6), birthYear: 2000, timezone: "America/Los_Angeles", bio: "Senior mod on the west-coast shift. Mentor for the Junior Moderator Academy.", standing: "good", standingScore: 8.7, history: [8.1, 8.4, 8.7, 8.7], stats: [244, 198, 187, 2430, 27, 90, [80, 83, 85, 88, 87, 90, 91, 90]], training: 88 }),
  build({ id: "PH-0006", username: "jordan", displayName: "Jordan Ashby", pronouns: "he/him", role: "senior_mod", status: "active", staffSince: yearsAgo(1, -200), birthday: mmdd(70), birthYear: 1999, timezone: "Europe/Dublin", bio: "EU shift lead. Raid response and escalation specialist.", standing: "outstanding", standingScore: 9.1, history: [8.5, 8.8, 9.0, 9.1], stats: [231, 174, 203, 2100, 19, 93, [85, 88, 90, 91, 93, 92, 94, 93]], training: 95 }),
  build({ id: "PH-0007", username: "rio", displayName: "Rio Tanaka", pronouns: "she/they", role: "senior_mod", status: "on_leave", staffSince: yearsAgo(1, -150), birthday: mmdd(100), birthYear: 2001, timezone: "Asia/Tokyo", bio: "APAC coverage. Currently on leave for exams — back soon!", standing: "good", standingScore: 8.4, history: [8.2, 8.5, 8.6, 8.4], stats: [189, 160, 142, 640, 6, 41, [82, 84, 80, 60, 35, 20, 15, 12]], training: 90 }),
  build({ id: "PH-0008", username: "maya", displayName: "Maya Lindqvist", pronouns: "she/her", role: "senior_mod", status: "active", staffSince: yearsAgo(1, -120), birthday: mmdd(-10), birthYear: 1997, timezone: "Europe/Stockholm", bio: "Ticket queue tamer. If it's in the support inbox, I've probably read it.", standing: "satisfactory", standingScore: 7.6, history: [8.3, 8.0, 7.8, 7.6], stats: [176, 244, 119, 1490, 9, 74, [82, 80, 78, 76, 75, 73, 74, 72]], training: 85 }),
  build({ id: "PH-0009", username: "alex", displayName: "Alex Rivera", pronouns: "he/him", role: "moderator", status: "active", staffSince: monthsAgo(11), birthday: mmdd(3), birthYear: 2005, timezone: "America/Denver", bio: "Recently promoted to Moderator! Night-owl coverage for the Americas.", standing: "good", standingScore: 8.5, history: [7.4, 7.9, 8.2, 8.5], stats: [142, 96, 118, 2010, 22, 89, [70, 74, 78, 82, 85, 87, 88, 90]], training: 72 }),
  build({ id: "PH-0010", username: "jamie", displayName: "Jamie Chen", pronouns: "she/her", role: "moderator", status: "active", staffSince: monthsAgo(14), birthday: mmdd(12), birthYear: 2002, timezone: "America/Vancouver", bio: "Voice channel moderation and event support. Always down for game night.", standing: "good", standingScore: 8.8, history: [7.9, 8.3, 8.6, 8.8], stats: [158, 121, 134, 2310, 61, 92, [78, 82, 84, 86, 89, 90, 92, 92]], training: 80 }),
  build({ id: "PH-0011", username: "morgan", displayName: "Morgan Okafor", pronouns: "they/them", role: "moderator", status: "active", staffSince: monthsAgo(10), birthday: mmdd(28), birthYear: 2000, timezone: "Africa/Lagos", bio: "Handles the report queue during EU/Africa daytime. Loves a good suggestion thread.", standing: "satisfactory", standingScore: 7.9, history: [7.2, 7.6, 7.8, 7.9], stats: [121, 88, 97, 1560, 8, 78, [70, 72, 75, 74, 77, 78, 79, 78]], training: 64 }),
  build({ id: "PH-0012", username: "sam", displayName: "Sam Delacroix", pronouns: "he/him", role: "moderator", status: "away", staffSince: monthsAgo(9), birthday: mmdd(150), birthYear: 1998, timezone: "Europe/Paris", bio: "Bilingual FR/EN moderation. Currently travelling, replies may be slow.", standing: "good", standingScore: 8.2, history: [7.8, 8.0, 8.1, 8.2], stats: [104, 77, 86, 1120, 14, 70, [76, 78, 80, 79, 74, 68, 66, 70]], training: 68 }),
  build({ id: "PH-0013", username: "kai", displayName: "Kai Petrova", pronouns: "she/her", role: "moderator", status: "active", staffSince: monthsAgo(8), birthday: mmdd(200), birthYear: 2003, timezone: "Europe/Berlin", bio: "Design-minded mod. I keep the server branding tidy and the announcements pretty.", standing: "needs_improvement", standingScore: 6.4, history: [7.6, 7.1, 6.8, 6.4], stats: [64, 51, 40, 880, 5, 52, [72, 68, 64, 60, 58, 55, 54, 50]], training: 56 }),
  build({ id: "PH-0014", username: "lena", displayName: "Lena Marsh", pronouns: "she/her", role: "moderator", status: "inactive", staffSince: monthsAgo(16), birthday: mmdd(250), birthYear: 1999, timezone: "Australia/Sydney", bio: "Oceania coverage.", standing: "probation", standingScore: 5.8, history: [7.9, 7.2, 6.3, 5.8], stats: [98, 70, 61, 210, 1, 18, [60, 52, 44, 30, 22, 15, 10, 8]], training: 60 }),
  build({ id: "PH-0015", username: "ezra", displayName: "Ezra Coleman", pronouns: "he/him", role: "junior_mod", status: "active", staffSince: monthsAgo(4), birthday: mmdd(1), birthYear: 2004, timezone: "America/New_York", bio: "Junior mod in training. Fast learner, big fan of the welcome channel.", standing: "good", standingScore: 8.1, history: [7.5, 8.1], stats: [48, 32, 27, 1420, 17, 86, [55, 62, 70, 74, 80, 84, 86, 88]], training: 80 }),
  build({ id: "PH-0016", username: "robin", displayName: "Robin Vasquez", pronouns: "they/them", role: "junior_mod", status: "active", staffSince: monthsAgo(3), birthday: mmdd(35), birthYear: 2003, timezone: "America/Phoenix", bio: "Here to help keep Pride Haven a safe space. Ask me about the art channels.", standing: "satisfactory", standingScore: 7.4, history: [7.0, 7.4], stats: [36, 21, 19, 990, 11, 71, [50, 56, 60, 66, 68, 70, 72, 71]], training: 60 }),
  build({ id: "PH-0017", username: "noa", displayName: "Noa Feldman", pronouns: "she/her", role: "junior_mod", status: "active", staffSince: monthsAgo(2), birthday: mmdd(0), birthYear: 2002, timezone: "Asia/Jerusalem", bio: "Newest member of the team. Covering the quiet hours so nobody has to.", standing: "satisfactory", standingScore: 7.7, history: [7.7], stats: [22, 15, 12, 760, 4, 75, [40, 48, 55, 62, 68, 72, 74, 76]], training: 40 }),
  build({ id: "PH-0018", username: "theo", displayName: "Theo Bennett", pronouns: "he/him", role: "junior_mod", status: "active", staffSince: monthsAgo(2, -12), birthday: mmdd(90), birthYear: 2005, timezone: "Europe/London", bio: "Trainee moderator focused on the gaming channels and LFG.", standing: "good", standingScore: 8.0, history: [7.6, 8.0], stats: [31, 18, 20, 1130, 26, 83, [45, 55, 63, 70, 76, 80, 82, 84]], training: 60 }),
  build({ id: "PH-0019", username: "ivy", displayName: "Ivy Nakamura", pronouns: "she/her", role: "junior_mod", status: "away", staffSince: monthsAgo(1), birthday: mmdd(300), birthYear: 2004, timezone: "Pacific/Honolulu", bio: "Brand new junior mod. Still finding my way around the mod tools!", standing: "satisfactory", standingScore: 7.2, history: [7.2], stats: [9, 6, 4, 410, 3, 58, [20, 30, 42, 50, 55, 58, 60, 57]], training: 20, birthdayVisible: false }),
  /** Terminated account — kept so the blocked-access flow can be demonstrated. Hidden from the directory. */
  build({ id: "PH-0020", username: "riley", displayName: "Riley Vance", pronouns: "they/them", role: "moderator", status: "inactive", staffSince: monthsAgo(20), birthday: mmdd(180), birthYear: 2001, timezone: "America/Toronto", bio: "Former moderator.", standing: "unsatisfactory", standingScore: 4.2, history: [7.4, 6.1, 5.0, 4.2], stats: [112, 84, 76, 0, 0, 0, [40, 32, 24, 16, 8, 4, 2, 0]], training: 55 }),
];
