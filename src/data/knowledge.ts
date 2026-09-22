import type { HandbookArticle, ModerationProcedure, PunishmentGuideline, Resource, ResourceCategory } from "@/lib/types";
import type { IconName } from "@/config/icons";
import { iso } from "./dates";

/* ------------------------------------------------------------------ */
/*  Handbook                                                           */
/* ------------------------------------------------------------------ */
const article = (
  slug: string,
  title: string,
  description: string,
  authorId: string,
  version: string,
  daysAgo: number,
  sections: Array<[heading: string, body: string]>,
): HandbookArticle => ({
  id: `HB-${slug}`,
  slug,
  title,
  description,
  authorId,
  version,
  updatedAt: iso(-daysAgo),
  sections: sections.map(([heading, body], i) => ({ id: `${slug}-${i + 1}`, heading, body })),
});

export const HANDBOOK: HandbookArticle[] = [
  article("introduction", "Introduction", "Welcome to the Pride Haven staff team — what this handbook is and how to use it.", "PH-0001", "3.2", 6, [
    ["Welcome to the team", "Pride Haven exists to be the safest, warmest LGBTQ+ community on Discord. As staff, you are the people who make that promise real every day.\n\nThis handbook is the **single source of truth** for how we operate. If a guide, template or message in staff chat ever conflicts with the handbook, the handbook wins — and please tell an administrator so we can fix the conflict."],
    ["How to use this handbook", "- Read **Staff Expectations** and **Staff Conduct** first.\n- Bookmark the **Moderation Guide** for day-to-day reference.\n- Every article has a version number. When a version changes, an announcement is posted and you are expected to re-read the article within 7 days.\n\n> Nobody expects you to memorise everything. We expect you to know where to look."],
    ["Our values", "1. **Safety first** — protect vulnerable members before anything else.\n2. **Warmth** — moderation should feel like care, not policing.\n3. **Consistency** — the same behaviour gets the same response, regardless of who did it.\n4. **Transparency** — document your actions so the team can back you up."],
  ]),
  article("staff-expectations", "Staff Expectations", "Activity minimums, responsiveness, and what 'showing up' means for each rank.", "PH-0001", "2.6", 11, [
    ["Activity minimums", "| Rank | Weekly minimum | Report/ticket actions |\n|---|---|---|\n| Junior Moderator | 4 active days | 10 |\n| Moderator | 4 active days | 15 |\n| Senior Moderator | 5 active days | 20 + mentoring |\n| Administrator | 5 active days | Oversight duties |\n\nAn *active day* means meaningful presence: handling reports, answering tickets, engaging with members, or participating in staff discussions."],
    ["Responsiveness", "- Acknowledge staff pings within **24 hours**.\n- Reply to assigned tickets within **48 hours**.\n- If you will be unavailable for more than 3 days, submit a **Leave Request** *before* you go quiet."],
    ["Professionalism", "You represent Pride Haven whenever your staff role is visible. Keep disagreements in staff channels, never in public. Treat every member — including the ones you are moderating — with dignity."],
  ]),
  article("moderation", "Moderation", "Core moderation philosophy, the punishment ladder, and how to decide what action to take.", "PH-0001", "4.1", 4, [
    ["Philosophy", "Our goal is **behaviour change, not punishment**. Most members who break a rule do so once. A clear, kind warning solves the majority of situations. Escalate only when a warning fails or when harm is severe."],
    ["The punishment ladder", "1. **Verbal reminder** — informal, in-channel, no log entry required.\n2. **Formal warning** — logged with the warning template.\n3. **Timeout / mute** — 1h, 12h, 24h, 3d or 7d depending on severity.\n4. **Kick** — for members who need a hard reset but not a permanent removal.\n5. **Ban** — for severe or repeated harm. Bans over 30 days require Senior Moderator approval.\n\nYou may skip rungs for severe cases (hate speech, doxxing, predatory behaviour). Document *why* you skipped."],
    ["Deciding on an action", "Ask yourself:\n- What harm was caused, and to whom?\n- Is this a pattern? Check the member's mod log first.\n- Would another staff member reach the same decision from the evidence?\n\n> If you are unsure, ask in **#mod-chat**. Asking is never a weakness."],
  ]),
  article("member-reports", "Member Reports", "How to triage, investigate and close reports submitted by community members.", "PH-0001", "2.3", 19, [
    ["Triage", "Reports arrive in **#reports** via the report bot. Claim a report by reacting with the claim emoji so the team knows it is handled. Prioritise:\n1. Active harm (harassment happening now, raids, self-harm mentions)\n2. Safety concerns (doxxing, predatory behaviour)\n3. Rule violations (spam, NSFW, off-topic)"],
    ["Investigation", "- Read the full context — at least 20 messages around the reported one.\n- Collect evidence **before** acting (screenshots with timestamps and message links).\n- Check the reported member's history in the mod log."],
    ["Closing a report", "Every report must be closed with an outcome: *actioned*, *no action*, or *escalated*. Thank the reporter using the **Report Response** template even if no action was taken — people who report once will report again if they feel heard."],
  ]),
  article("punishments", "Punishments", "Durations, logging requirements and appeal rights for every moderation action.", "PH-0001", "3.0", 9, [
    ["Standard durations", "| Offense | 1st | 2nd | 3rd |\n|---|---|---|---|\n| Spam / flooding | Warning | 1h mute | 24h mute |\n| Disrespect / insults | Warning | 12h mute | 3d mute |\n| NSFW outside allowed channels | 24h mute | 7d mute | Ban |\n| Slurs / hate speech | 7d mute or ban | Ban | — |\n| Doxxing / threats | Ban | — | — |\n| Ban evasion | Ban | — | — |"],
    ["Logging", "Every action beyond a verbal reminder must be logged with: the member ID, the rule broken, evidence links, the action taken and its duration. Use the templates — they exist so logs are consistent and searchable."],
    ["Appeals", "Members may appeal any mute over 24 hours and any ban. Appeals are handled by a **different** staff member than the one who issued the punishment. Administrators review contested appeals."],
  ]),
  article("escalation", "Escalation", "When and how to hand a situation to a more senior staff member.", "PH-0001", "2.1", 14, [
    ["When to escalate", "Escalate immediately for:\n- Threats of violence or self-harm\n- Doxxing, blackmail or predatory behaviour\n- Anything involving another staff member\n- Raids or coordinated attacks\n- Situations where you feel personally targeted"],
    ["How to escalate", "1. Contain the immediate harm (delete, timeout, lock the channel).\n2. Post in **#escalations** using the escalation template with links to evidence.\n3. Ping the on-duty Senior Moderator. If none respond within 10 minutes, ping an Administrator.\n4. Stay available — the person taking over will have questions."],
    ["After escalation", "You are not 'in trouble' for escalating. Escalating early and often is a sign of good judgment, and it is reflected positively in evaluations."],
  ]),
  article("staff-conduct", "Staff Conduct", "The code of conduct that applies to every staff member, in and out of the server.", "PH-0001", "3.4", 8, [
    ["Core rules", "- Never abuse staff permissions for personal disputes.\n- Never share private member information, mod logs or staff discussions outside staff channels.\n- Never moderate a situation you are personally involved in — hand it off.\n- Never make promises about punishments, promotions or policy on behalf of the team."],
    ["Conflicts between staff", "Disagreements happen. Take them to DMs or **#staff-lounge**, never to public channels. If you cannot resolve it, ask an Administrator to mediate. Retaliation of any kind results in removal."],
    ["Off-server behaviour", "Conduct in other communities that would violate our rules — harassment, bigotry, predatory behaviour — is grounds for removal from staff, even if it happened elsewhere."],
  ]),
  article("promotions", "Promotions", "How promotions are decided, what each rank requires and how to express interest.", "PH-0001", "2.2", 26, [
    ["How promotions work", "Promotions are decided by administrators, informed by evaluations, peer feedback and your standing. There is no fixed timeline — some staff move up in three months, others in a year. You may submit a **Promotion Request** at any time; it will be reviewed at the next evaluation cycle."],
    ["Requirements by rank", "- **Moderator** — complete the Junior Moderator Academy, one passing evaluation, Good Standing or better.\n- **Senior Moderator** — complete Moderator Training, two consecutive evaluations of 8.5+, demonstrated mentorship.\n- **Administrator** — complete Senior Moderator Training, Outstanding standing, nomination by an existing administrator."],
    ["What we look for", "Judgment over volume. A moderator who handles 20 reports thoughtfully is more valuable than one who handles 60 carelessly. We also weigh how you treat the newest staff members."],
  ]),
  article("demotions", "Demotions", "Circumstances that lead to demotion, the process, and how to recover.", "PH-0001", "1.8", 30, [
    ["Grounds for demotion", "- Two consecutive evaluations below 6.0\n- Failure to complete an improvement plan\n- Conduct violations that do not warrant removal\n- Extended inactivity without an approved leave"],
    ["Process", "A demotion is never a surprise. You will have received a *Needs Improvement* or *Probation* standing with clear goals first. Administrators discuss every demotion as a group and inform you privately before any role change is made."],
    ["Recovery", "Demotion is not the end. Many of our best senior staff were demoted once. Rebuild through consistent activity and a passing evaluation; you may request a re-review after 60 days."],
  ]),
  article("leave-and-inactivity", "Leave & Inactivity", "How to take a break properly, and what happens when someone goes quiet.", "PH-0001", "2.0", 22, [
    ["Requesting leave", "Submit a **Leave Request** through the portal with your expected return date. Leave is almost always approved — we would much rather you rest than burn out. During approved leave, activity minimums do not apply and your standing is frozen."],
    ["Extended leave", "Leave longer than 60 days may result in a temporary role change to keep the active roster accurate. Your rank is restored on return."],
    ["Unannounced inactivity", "- **7 days** silent — a friendly check-in DM.\n- **14 days** — standing review and a second check-in.\n- **30 days** — marked *Inactive*; removal is considered if there is still no response."],
  ]),
  article("emergency-procedures", "Emergency Procedures", "Step-by-step responses for raids, doxxing, self-harm disclosures and compromised accounts.", "PH-0001", "3.1", 3, [
    ["Raids", "1. Enable **Raid Mode** with `/lockdown` (locks all public channels).\n2. Ping `@Senior Moderator` and `@Administrator` in #escalations.\n3. Ban raiders with the `/massban` tool — do not warn individually.\n4. Only Senior Moderators or above lift the lockdown, after a 15-minute quiet period."],
    ["Self-harm or crisis disclosures", "1. Respond with warmth, not procedure. Acknowledge them.\n2. Share the crisis resources pinned in **#support** (hotlines by region).\n3. Do not attempt to counsel — you are not expected to be a professional.\n4. Notify an Administrator privately. Never discuss the member publicly."],
    ["Doxxing", "1. Delete the content immediately and ban the poster.\n2. Screenshot for evidence, then purge any copies.\n3. DM the affected member to let them know it was removed.\n4. Escalate to an Administrator — repeat offenders are reported to Discord Trust & Safety."],
    ["Compromised staff account", "If a staff account posts scam links or behaves erratically, **remove their roles immediately** — ask questions later. Contact them through another platform to verify."],
  ]),
  article("faq", "FAQ", "Quick answers to the questions new staff ask most often.", "PH-0001", "2.9", 5, [
    ["Common questions", "**Can I moderate my friends?**\nNo — hand it off. Even the appearance of favouritism damages trust.\n\n**A member is being rude to me personally. What do I do?**\nStep back and let another staff member handle it. Screenshot everything.\n\n**How do I know my current standing?**\nYour standing and score are always visible on the **My Standing** page in this portal.\n\n**What if I disagree with my evaluation?**\nReply to the evaluation with your perspective, or submit a **Concern** request. Administrators review every disputed evaluation."],
    ["Tools", "**Where are the bot commands documented?**\nIn the Resources library under *Guides > Moderation Tooling*.\n\n**Do I need to use the templates?**\nYes for warnings, bans and report responses. They keep our logs consistent and our tone kind."],
  ]),
];

/* ------------------------------------------------------------------ */
/*  Resources                                                          */
/* ------------------------------------------------------------------ */
export const RESOURCE_CATEGORY_META: Record<ResourceCategory, { label: string; icon: IconName; hex: string; description: string }> = {
  handbook: { label: "Handbook", icon: "categoryHandbook", hex: "#a78bfa", description: "Core policies every staff member must know." },
  templates: { label: "Templates", icon: "categoryTemplates", hex: "#60a5fa", description: "Copy-ready messages for common staff actions." },
  guides: { label: "Guides", icon: "categoryGuides", hex: "#34d399", description: "Practical walkthroughs for tricky situations." },
  policies: { label: "Policies", icon: "categoryPolicies", hex: "#fbbf24", description: "Formal rules governing the staff team." },
};

const resource = (
  slug: string,
  title: string,
  category: ResourceCategory,
  description: string,
  authorId: string,
  version: string,
  daysAgo: number,
  readTime: number,
  tags: string[],
  content: string,
): Resource => ({ id: `RS-${slug}`, slug, title, category, description, authorId, version, readTime, tags, content, createdAt: iso(-daysAgo - 120), updatedAt: iso(-daysAgo) });

export const RESOURCES: Resource[] = [
  resource("staff-handbook", "Staff Handbook", "handbook", "The complete handbook in one place — start here if you are new.", "PH-0001", "3.2", 6, 25, ["essential", "onboarding"], "## Overview\nThe Staff Handbook is available as a full documentation experience in the **Handbook** section of this portal.\n\n- Introduction and values\n- Staff expectations and conduct\n- Moderation, punishments and escalation\n- Promotions, demotions, leave and emergencies\n\n> Every staff member is expected to have read the handbook within their first week."),
  resource("staff-expectations", "Staff Expectations", "handbook", "Activity minimums, responsiveness standards and professionalism.", "PH-0002", "2.6", 11, 6, ["essential", "activity"], "## Activity minimums\n| Rank | Weekly minimum | Actions |\n|---|---|---|\n| Junior Moderator | 4 active days | 10 |\n| Moderator | 4 active days | 15 |\n| Senior Moderator | 5 active days | 20 + mentoring |\n\n## Responsiveness\n- Staff pings: **24 hours**\n- Assigned tickets: **48 hours**\n- Absences over 3 days require a leave request."),
  resource("promotion-guidelines", "Promotion Guidelines", "handbook", "What each rank requires and how promotion decisions are made.", "PH-0002", "2.2", 26, 5, ["promotion", "career"], "## Requirements\n1. **Moderator** — Academy complete, one passing evaluation, Good Standing.\n2. **Senior Moderator** — Moderator Training complete, two evaluations of 8.5+, mentorship.\n3. **Administrator** — Senior Training complete, Outstanding standing, admin nomination.\n\n## Philosophy\nJudgment over volume. We promote people the rest of the team already turns to."),
  resource("moderation-guidelines", "Moderation Guidelines", "handbook", "The punishment ladder and how to choose a proportional response.", "PH-0004", "4.1", 4, 8, ["essential", "moderation"], "## The ladder\n1. Verbal reminder\n2. Formal warning (logged)\n3. Timeout / mute — 1h, 12h, 24h, 3d, 7d\n4. Kick\n5. Ban (30d+ needs Senior approval)\n\n## Skipping rungs\nAllowed for severe harm — hate speech, doxxing, predatory behaviour. Always document why."),

  resource("warning-template", "Warning Template", "templates", "Kind, clear and consistent wording for formal warnings.", "PH-0004", "1.4", 15, 2, ["template", "warning"], "## DM to member\n```\nHi {name} — this is a formal warning from the Pride Haven staff team.\n\nWhat happened: {brief description}\nRule: {rule number & name}\n\nWe want you to stay part of the community, so please take a moment to review #rules. Repeated issues can lead to a mute or removal.\n\nIf you think this was a mistake, reply to this message and a different staff member will take a look.\n```\n## Log entry\n```\n/warn user:{id} reason:{rule} — {evidence link}\n```"),
  resource("ban-template", "Ban Template", "templates", "Ban message and log format, including appeal instructions.", "PH-0004", "1.5", 15, 2, ["template", "ban"], "## DM to member (send before banning when possible)\n```\nYou have been banned from Pride Haven.\n\nReason: {reason}\nDuration: {permanent / X days}\n\nYou may appeal at {appeal link}. Appeals are reviewed by a staff member who was not involved in this decision.\n```\n## Log entry\n```\n/ban user:{id} reason:{rule} — evidence: {links} — approved by: {senior/admin if 30d+}\n```"),
  resource("report-response", "Report Response", "templates", "Thank reporters and close the loop, whatever the outcome.", "PH-0006", "1.2", 33, 2, ["template", "reports"], "## Actioned\n```\nThanks for the report! We've reviewed it and taken action. We can't share details about other members, but please know it made a difference. \n```\n## No action\n```\nThanks for the report — we looked into it carefully. In this case it didn't cross a rule, but we're keeping an eye on things. Please keep reporting anything that feels off.\n```"),
  resource("ticket-response", "Ticket Response", "templates", "Opening, holding and closing lines for support tickets.", "PH-0008", "1.6", 21, 3, ["template", "tickets"], "## Opening\n```\nHey {name}! Thanks for reaching out. I'm {your name} from the staff team — I'll help with this. Can you tell me a little more about what happened?\n```\n## Holding\n```\nQuick update: I'm still looking into this and have asked the team for a second opinion. I'll get back to you within 24 hours.\n```\n## Closing\n```\nI'm going to close this ticket now — feel free to open a new one any time. Take care! \n```"),
  resource("promotion-announcement", "Promotion Announcement", "templates", "Celebrate promotions consistently in #staff-announcements.", "PH-0002", "1.1", 41, 1, ["template", "promotion"], "```\n **Staff Promotion**\n\nPlease join us in congratulating {name}, who has been promoted from {old rank} to {new rank}!\n\n{One or two sentences about what they've done well.}\n\nCongratulations, {name} — well deserved. \n```"),
  resource("demotion-announcement", "Demotion Announcement", "templates", "Respectful, minimal wording for role changes downward.", "PH-0002", "1.0", 41, 1, ["template", "demotion"], "```\n**Staff Update**\n\n{name} is moving from {old rank} to {new rank}. This was discussed with them directly and we'd ask everyone to treat it as a normal part of the staff process.\n```\n> Never include reasons in a public or staff-wide announcement."),
  resource("evaluation-template", "Evaluation Template", "templates", "Structure for writing a fair, useful staff evaluation.", "PH-0002", "2.0", 12, 4, ["template", "evaluation"], "## Scores (1–10)\n- Moderation\n- Communication\n- Teamwork\n- Activity\n- Judgment & Responsibility\n\n## Written sections\n1. **Strengths** — at least two, specific and evidenced.\n2. **Areas for improvement** — at least one, phrased as a goal.\n3. **Notes** — context the next evaluator needs.\n\n> Scores below 6 must include a concrete improvement plan."),
  resource("leave-request", "Leave Request", "templates", "What to include when requesting time away.", "PH-0003", "1.1", 50, 1, ["template", "leave"], "Submit through the **Requests** page with:\n- Start and expected return dates\n- Whether you can be pinged for emergencies\n- Anything you're currently responsible for that needs cover"),

  resource("difficult-members", "Handling Difficult Members", "guides", "De-escalation techniques for members who push back, argue or bait staff.", "PH-0005", "1.7", 18, 7, ["guide", "de-escalation"], "## Principles\n1. **Slow down.** Nothing in text needs an instant reply.\n2. **Name the behaviour, not the person.** \"That message broke rule 3\" rather than \"you're being toxic\".\n3. **Offer an exit.** Most people escalate because they feel cornered.\n\n## When they bait you\nBaiters want a reaction. Give them a boring, procedural one. If you feel yourself getting heated, tag another mod and step away — that is *good* moderation, not weakness."),
  resource("staff-conflicts", "Staff Conflicts", "guides", "Resolving disagreements between staff members constructively.", "PH-0001", "1.3", 44, 5, ["guide", "team"], "## Steps\n1. Talk directly and privately first.\n2. Assume good intent — most conflicts are misunderstandings about tone.\n3. If unresolved after one honest conversation, ask an Administrator to mediate.\n\n## What is never OK\n- Arguing in public channels\n- Reverting another staff member's action without talking to them\n- Recruiting other staff to 'your side'"),
  resource("raids", "Raid Response", "guides", "Minute-by-minute playbook for coordinated raids.", "PH-0006", "2.4", 3, 6, ["guide", "emergency"], "## First 60 seconds\n- `/lockdown` — locks all public channels\n- Ping `@Senior Moderator` in #escalations\n\n## Next 10 minutes\n- `/massban` on accounts created in the last 7 days that posted during the raid\n- Purge raid messages channel by channel\n- Post a short calm message in #announcements: \"We're handling a raid — channels will reopen shortly.\"\n\n## Afterwards\n- Senior Mod lifts lockdown after 15 quiet minutes\n- File an incident summary in #escalations"),
  resource("sensitive-reports", "Sensitive Reports", "guides", "Handling reports involving self-harm, abuse, minors or outing.", "PH-0004", "2.1", 9, 8, ["guide", "safety"], "## Ground rules\n- Move the conversation to a private ticket immediately.\n- Only Senior Moderators and above handle reports involving minors or abuse.\n- Never share screenshots of sensitive reports in general staff channels.\n\n## Outing\nSharing someone's identity, orientation or deadname without consent is a **ban on first offense**. Support the affected member privately and remove the content everywhere it appeared."),
  resource("evidence-collection", "Evidence Collection", "guides", "How to capture evidence that holds up in appeals.", "PH-0006", "1.5", 27, 4, ["guide", "moderation"], "## Checklist\n- Full-context screenshot (20+ messages) with timestamps visible\n- Message link(s) — right-click Copy Message Link\n- Member ID (not just username)\n- Note the channel and time zone\n\n## Storage\nUpload to the evidence thread for the case in #mod-logs. Never store evidence only on your device."),
  resource("escalation-guide", "Escalation Guide", "guides", "Who to contact, when, and what to include.", "PH-0006", "2.1", 14, 3, ["guide", "escalation"], "## Include\n- One-line summary\n- Evidence links\n- What you have already done\n- What you need (decision, second opinion, take-over)\n\n## Chain\nJunior Moderator > Moderator > Senior Moderator > Administrator > Owner. Skip levels only in emergencies."),
  resource("moderation-tooling", "Moderation Tooling", "guides", "Bot command reference for the tools staff use daily.", "PH-0003", "3.0", 7, 6, ["guide", "tools"], "## Commands\n| Command | Purpose | Min rank |\n|---|---|---|\n| `/warn` | Formal warning | Junior Mod |\n| `/timeout` | Mute up to 7d | Junior Mod (≤24h) / Mod |\n| `/kick` | Remove member | Moderator |\n| `/ban` | Ban member | Moderator (≤30d) / Senior |\n| `/lockdown` | Raid mode | Moderator |\n| `/massban` | Bulk ban | Senior Mod |\n| `/dashboard/history` | View mod log | Junior Mod |"),

  resource("code-of-conduct", "Staff Code of Conduct", "policies", "Binding conduct rules for every member of the staff team.", "PH-0001", "3.4", 8, 5, ["policy", "essential"], "## Rules\n- No abuse of permissions.\n- No sharing of private information or staff discussions.\n- No moderating situations you are personally involved in.\n- No promises on behalf of the team.\n\n## Enforcement\nViolations are reviewed by administrators. Outcomes range from a documented warning to immediate removal."),
  resource("activity-policy", "Activity Policy", "policies", "Formal definition of activity requirements and how they are measured.", "PH-0002", "2.0", 20, 4, ["policy", "activity"], "## Measurement\nActivity is measured weekly from mod actions, ticket replies, and presence in staff channels. Your **Activity** page shows the exact figures used in evaluations.\n\n## Minimums\nSee Staff Expectations. Falling below the minimum for 2 consecutive weeks triggers a check-in; 4 weeks triggers a standing review."),
  resource("inactivity-policy", "Inactivity Policy", "policies", "What happens at 7, 14 and 30 days of unannounced silence.", "PH-0003", "2.0", 22, 3, ["policy", "leave"], "- **Day 7** — friendly check-in DM from a Senior Moderator.\n- **Day 14** — standing review; status set to *Away*.\n- **Day 30** — status set to *Inactive*; administrators vote on removal.\n\nApproved leave pauses this timeline entirely."),
  resource("disciplinary-policy", "Disciplinary Policy", "policies", "Progressive discipline for staff: warnings, probation, demotion and removal.", "PH-0004", "1.9", 35, 5, ["policy", "conduct"], "## Ladder\n1. Documented conversation\n2. Formal staff warning\n3. Probation with an improvement plan (30–60 days)\n4. Demotion\n5. Removal\n\nSevere conduct violations may skip directly to removal by administrator vote."),
  resource("privacy-guidelines", "Privacy Guidelines", "policies", "Handling member data, evidence and staff information responsibly.", "PH-0001", "1.6", 16, 4, ["policy", "privacy"], "## Member data\n- Never store evidence outside the designated staff channels.\n- Delete personal screenshots after a case is closed.\n- Never confirm a member's identity, location or orientation to anyone.\n\n## Staff data\nBirthdays, time zones and evaluations in this portal are confidential to the staff team. Do not share them outside it."),
];

/* ------------------------------------------------------------------ */
/*  Moderation quick reference                                         */
/* ------------------------------------------------------------------ */
export const PUNISHMENT_GUIDELINES: PunishmentGuideline[] = [
  { offense: "Spam / flooding", first: "Warning", second: "1h mute", third: "24h mute", notes: "Bots and obvious raid accounts: ban immediately." },
  { offense: "Disrespect / insults", first: "Warning", second: "12h mute", third: "3d mute", notes: "Targeted harassment skips to 7d mute." },
  { offense: "NSFW outside allowed channels", first: "24h mute", second: "7d mute", third: "Ban", notes: "Involving minors: permanent ban + report to Discord." },
  { offense: "Slurs / hate speech", first: "7d mute or ban", second: "Ban", third: "—", notes: "Reclaimed language by community members is contextual — ask if unsure." },
  { offense: "Outing / deadnaming", first: "Ban", second: "—", third: "—", notes: "Support the affected member privately." },
  { offense: "Doxxing / threats", first: "Ban", second: "—", third: "—", notes: "Escalate to Administrator; report to Trust & Safety." },
  { offense: "Advertising / DM ads", first: "Warning", second: "3d mute", third: "Ban", notes: "Scam links: ban + purge immediately." },
  { offense: "Ban evasion", first: "Ban", second: "—", third: "—", notes: "Extend the original ban." },
];

export const MODERATION_PROCEDURES: ModerationProcedure[] = [
  { id: "warning", icon: "procedureWarning", title: "Warning", severity: "low", summary: "First formal step for most rule breaks.", steps: ["Collect evidence (message link + screenshot).", "Check the member's history with /history.", "Send the Warning Template by DM.", "Log with /warn including the evidence link."], tips: ["Keep it short and kind — most people only need one.", "Never argue in DMs; point to the appeal route."] },
  { id: "mute", icon: "procedureMute", title: "Mute / Timeout", severity: "medium", summary: "Temporary removal of speaking ability.", steps: ["Choose a duration from the ladder (1h to 7d).", "Apply with /timeout and a reason.", "DM the member with the reason and end time.", "Log the action with evidence."], tips: ["Junior Moderators may issue up to 24h.", "Mutes over 3 days should be mentioned in #mod-chat."] },
  { id: "ban", icon: "procedureBan", title: "Ban", severity: "high", summary: "Removal from the server, temporary or permanent.", steps: ["Confirm the offense meets ban criteria.", "Bans over 30 days: get Senior Moderator approval.", "DM the Ban Template (if possible) with appeal info.", "Apply /ban with reason and evidence link.", "Log and close any related reports."], tips: ["Delete message history only for spam/NSFW.", "Never ban in anger — wait five minutes if you need to."] },
  { id: "evidence", icon: "procedureEvidence", title: "Evidence", severity: "low", summary: "Capture context that survives an appeal.", steps: ["Screenshot 20+ messages of context with timestamps.", "Copy message links and the member ID.", "Upload to the case thread in #mod-logs.", "Delete copies from your device once filed."], tips: ["Evidence first, action second — unless harm is active."] },
  { id: "reports", icon: "procedureReports", title: "Member Reports", severity: "medium", summary: "Triage and resolve community reports.", steps: ["Claim the report with a reaction.", "Prioritise active harm and safety issues.", "Investigate full context and history.", "Take action or escalate.", "Close with the Report Response template."], tips: ["Always thank the reporter, even for no-action outcomes."] },
  { id: "tickets", icon: "procedureTickets", title: "Tickets", severity: "low", summary: "Support conversations with members.", steps: ["Claim the ticket and use the opening line.", "Resolve or escalate within 48 hours.", "Post holding updates if it takes longer.", "Close with the closing line and a summary note."], tips: ["One ticket, one owner — hand off explicitly if you go offline."] },
  { id: "escalation", icon: "procedureEscalation", title: "Escalation", severity: "high", summary: "Hand a case to more senior staff.", steps: ["Contain immediate harm (delete, timeout, lock).", "Post in #escalations with the template.", "Ping on-duty Senior Moderator (Admin if no reply in 10 min).", "Stay available for questions."], tips: ["Escalating early is a sign of good judgment."] },
  { id: "emergency", icon: "procedureEmergency", title: "Emergency", severity: "critical", summary: "Raids, crisis disclosures, doxxing, compromised accounts.", steps: ["Raid: /lockdown, then ping Senior + Admin, then /massban.", "Crisis: respond with warmth, share #support resources, notify an Admin.", "Doxxing: delete, ban, purge copies, DM the affected member.", "Compromised staff account: remove roles immediately."], tips: ["Read the full Emergency Procedures article in the handbook."] },
];
