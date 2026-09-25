import type { QuizQuestion, Role, TrainingModule, TrainingModuleType, TrainingProgressRecord, TrainingTrack } from "@/lib/types";
import { estimateModuleMinutes, trainingModuleTypeMeta } from "@/lib/training";
import { iso } from "./dates";

const q = (id: string, prompt: string, options: string[], answerIndex: number, explanation: string): QuizQuestion => ({ id, prompt, options, answerIndex, explanation });

/** Seeded curriculum is authored content: published, attributed to the demo system. */
const SEEDED_AT = iso(-260, 9);

function mod(
  trackId: string,
  order: number,
  title: string,
  description: string,
  type: TrainingModuleType,
  sections: Array<[string, string]>,
  quiz: QuizQuestion[] = [],
): TrainingModule {
  const id = `${trackId}-m${order}`;
  const draft: TrainingModule = {
    id, trackId, order, title, description, instructions: "",
    type, durationMinutes: 1, passingScore: 70,
    completionRule: trainingModuleTypeMeta(type).completionRule,
    status: "published",
    metadata: { source: "Seeded curriculum" },
    createdAt: SEEDED_AT, createdBy: "DEMO-SYSTEM", updatedAt: SEEDED_AT, updatedBy: "DEMO-SYSTEM", archivedAt: null,
    quiz,
    sections: sections.map(([heading, body], i) => ({ id: `${id}-s${i + 1}`, heading, body })),
  };
  // Duration is always derived from the authored content, never hand-typed.
  return { ...draft, durationMinutes: estimateModuleMinutes(draft) };
}

function track(input: { id: string; rank: Role; order: number; icon: string; accent: string; title: string; description: string; modules: TrainingModule[] }): TrainingTrack {
  return {
    id: input.id,
    title: input.title,
    icon: input.icon,
    accent: input.accent,
    description: input.description,
    requirement: { kind: "rank", role: input.rank },
    eligibleStaffIds: [],
    status: "published",
    order: input.order,
    metadata: { seeded: "true" },
    createdAt: SEEDED_AT, createdBy: "DEMO-SYSTEM", updatedAt: SEEDED_AT, updatedBy: "DEMO-SYSTEM", archivedAt: null,
    modules: input.modules,
  };
}

export const TRAINING_TRACKS: TrainingTrack[] = [
  track({
    id: "junior",
    rank: "junior_mod",
    order: 1,
    icon: "rankJunior",
    accent: "#a78bfa",
    title: "Junior Moderator Academy",
    description: "Everything a new moderator needs in their first month: values, tools, warnings and when to ask for help.",
    modules: [
      mod("junior", 1, "Welcome to Pride Haven", "Our mission, values and what makes this community different.", "lesson", [
        ["Why we exist", "Pride Haven was founded to give LGBTQ+ people and allies a place that feels like home. Every moderation decision should protect that feeling of safety and warmth."],
        ["What staff do", "Staff keep the peace, support members through tickets and reports, run events and help the community grow. Junior Moderators focus on learning the tools and handling routine reports with mentor support."],
        ["Your mentor", "Every junior moderator is paired with a Senior Moderator mentor. Ask them anything — there are no silly questions in your first month."],
      ]),
      mod("junior", 2, "Rules & Values", "Deep dive into the server rules and the reasoning behind each one.", "article", [
        ["The rules are about people", "Each rule exists to protect someone. Rule 1 (respect) protects everyone's dignity; rule 4 (no outing) protects people who are not safe to be out elsewhere. Understanding *who* a rule protects helps you apply it fairly."],
        ["Reclaimed language", "Community members may use reclaimed terms about themselves. Context matters — the same word from an outsider aimed at someone else is hate speech. When unsure, ask in #mod-chat before acting."],
        ["Grey areas", "Dark humour, venting and heated debate are all part of a living community. Intervene when someone is being harmed, not when someone is merely uncomfortable."],
      ], [
        q("j2q1", "A member uses a reclaimed term to describe themselves. What should you do?", ["Warn them immediately", "Nothing — reclaimed self-description is allowed", "Mute them for 1 hour", "Ban them"], 1, "Reclaimed language about oneself is allowed. The same term aimed at another person is different."),
        q("j2q2", "Which rule primarily protects members who are not safe to be out elsewhere?", ["No spam", "No outing or deadnaming", "No advertising", "English only in general"], 1, "Outing can cause real-world harm, which is why it results in a ban on first offense."),
        q("j2q3", "You are unsure whether a message crosses a line. The best first step is:", ["Ban to be safe", "Ignore it", "Ask in #mod-chat", "DM the member a warning"], 2, "Asking for a second opinion is always encouraged for grey-area cases."),
      ]),
      mod("junior", 3, "Moderation Tools", "Hands-on with /warn, /timeout, /history and the report bot.", "lesson", [
        ["The essentials", "- `/history @member` — always check first.\n- `/warn @member reason` — logged formal warning.\n- `/timeout @member duration reason` — up to 24h for junior moderators.\n- React on a report to claim it."],
        ["Logging", "Every action beyond a verbal reminder is logged automatically when you use the slash commands. Add the evidence link in the reason field so the log is complete."],
        ["What you cannot do yet", "Kicks, bans and timeouts over 24 hours require a Moderator or above. That is not a lack of trust — it is a guardrail while you build judgment."],
      ], [
        q("j3q1", "Before taking action on a report, you should always run:", ["/ban", "/dashboard/history", "/lockdown", "/massban"], 1, "Checking history tells you whether this is a first offense or a pattern."),
        q("j3q2", "What is the maximum timeout a Junior Moderator may issue?", ["1 hour", "24 hours", "7 days", "30 days"], 1, "Junior Moderators may timeout up to 24 hours; longer mutes need a Moderator."),
      ]),
      mod("junior", 4, "Warnings & Communication", "How to deliver warnings that change behaviour without escalating.", "article", [
        ["Tone", "Warnings work when they feel fair. Use the Warning Template, name the behaviour, cite the rule and offer a path forward. Never sarcasm, never public call-outs."],
        ["When they push back", "You do not need to win the argument. State the rule once, point to the appeal route and disengage. If they continue, a short timeout is appropriate."],
        ["Documenting", "Add one line to the log with what happened and the evidence link. Future staff will thank you."],
      ], [
        q("j4q1", "A warned member replies with a long angry message. You should:", ["Argue each point", "State the rule once, mention the appeal route, disengage", "Ban them for arguing", "Screenshot it to the public channel"], 1, "Disengaging calmly is the professional response."),
        q("j4q2", "Where should formal warnings be delivered?", ["In the public channel", "By DM using the template", "In #announcements", "Nowhere — just log it"], 1, "Warnings are private and use the template so tone and content are consistent."),
      ]),
      mod("junior", 5, "Academy Assessment", "Scenario-based assessment covering everything in the Academy.", "assessment", [
        ["Before you begin", "This assessment covers modules 1–4. You need 70% to pass. You can retake it as many times as you need — the goal is understanding, not gatekeeping."],
      ], [
        q("j5q1", "A new account posts the same link in six channels within a minute. Best action?", ["Verbal reminder", "Formal warning", "Timeout and escalate as possible raid/scam", "Ignore"], 2, "Rapid cross-posting by a new account is scam or raid behaviour; contain and escalate."),
        q("j5q2", "A member reports that someone shared their deadname. This is:", ["A grey area", "A ban on first offense", "A 1h mute", "Not a rule violation"], 1, "Outing and deadnaming are a ban on first offense."),
        q("j5q3", "You feel personally attacked by a member you are moderating. You should:", ["Continue — you're the mod", "Hand off to another staff member", "Ban them", "Publicly respond"], 1, "Never moderate situations you are personally involved in."),
        q("j5q4", "A report needs a mute of 3 days. As a Junior Moderator you:", ["Apply it yourself", "Apply 24h and ask a Moderator to extend", "Ban instead", "Do nothing"], 1, "Apply what you can, then escalate for the remainder."),
        q("j5q5", "Which of the following belongs in every log entry?", ["Your personal opinion of the member", "Evidence link and rule", "A meme", "The member's real name"], 1, "Evidence and the rule make logs consistent and appeal-proof."),
      ]),
    ],
  }),
  track({
    id: "moderator",
    rank: "moderator",
    order: 2,
    icon: "rankModerator",
    accent: "#60a5fa",
    title: "Moderator Training",
    description: "Advanced enforcement, tickets, evidence and the judgment calls that come with full moderator tools.",
    modules: [
      mod("moderator", 1, "Advanced Enforcement", "Kicks, longer mutes and bans — proportionality in practice.", "lesson", [
        ["Proportionality", "The question is always: what is the *smallest* action that stops the harm? Escalate durations only when a previous action has failed."],
        ["Bans", "Bans up to 30 days are within your authority. Longer or permanent bans require Senior Moderator approval unless the case is an emergency (doxxing, threats, predatory behaviour)."],
        ["Message deletion", "Delete message history only for spam, NSFW or doxxing. For other cases, leaving history helps the appeal reviewer."],
      ], [
        q("m1q1", "A member on their 3rd disrespect offense should receive:", ["Warning", "12h mute", "3d mute", "Permanent ban"], 2, "Per the punishment ladder: warning 12h 3d."),
        q("m1q2", "A 60-day ban requires approval from:", ["Nobody", "Another Moderator", "A Senior Moderator or above", "The Owner only"], 2, "Bans over 30 days need Senior Moderator approval."),
      ]),
      mod("moderator", 2, "Ticket Mastery", "Owning a ticket from first reply to close.", "article", [
        ["One owner", "Every ticket has exactly one owner. If you go offline, hand off explicitly in the ticket thread."],
        ["Response times", "First reply within 48 hours; holding updates every 24 hours after that. Members forgive slow answers far more than silence."],
        ["Closing well", "Summarise what was decided in a closing note. It helps the next staff member who opens a ticket with the same person."],
      ], [
        q("m2q1", "You need to go offline with an open ticket. You should:", ["Close it", "Leave it — someone will notice", "Hand off explicitly in the thread", "Delete it"], 2, "Explicit hand-off keeps the member from being forgotten."),
      ]),
      mod("moderator", 3, "Evidence & Appeals", "Building cases that hold up and handling appeals with integrity.", "lesson", [
        ["Evidence standards", "Context screenshots (20+ messages), message links and the member ID. Store in the case thread, never only on your device."],
        ["Appeals", "You never review an appeal for your own action. When reviewing others' appeals, ask: would a reasonable staff member have reached the same conclusion from this evidence?"],
        ["Overturning", "If evidence is missing or the action was disproportionate, overturn it and talk to the original moderator privately. It is about the standard, not about them."],
      ], [
        q("m3q1", "Who reviews the appeal of a ban you issued?", ["You", "A different staff member", "The banned member's friend", "Nobody — bans are final"], 1, "Appeals are always reviewed by someone not involved in the original action."),
        q("m3q2", "Minimum context for a screenshot is roughly:", ["1 message", "5 messages", "20+ messages", "The whole channel"], 2, "Around 20 messages of context prevents misreading a situation."),
      ]),
      mod("moderator", 4, "Moderator Assessment", "Scenario assessment for full moderator tools.", "assessment", [
        ["Before you begin", "Covers modules 1–3. 70% to pass."],
      ], [
        q("m4q1", "A regular member posts NSFW in #general for the first time. Action?", ["Warning", "24h mute", "7d mute", "Ban"], 1, "NSFW outside allowed channels: 24h mute on first offense."),
        q("m4q2", "You suspect a moderator's ban was too harsh. You should:", ["Unban silently", "Publicly criticise them", "Discuss privately, escalate to a Senior if unresolved", "Do nothing"], 2, "Address concerns privately and escalate through the proper chain."),
        q("m4q3", "A member reports a threat of violence. Your first move is:", ["Warn the sender", "Contain (delete/timeout) and escalate immediately", "Wait for more evidence", "Close the report"], 1, "Threats are an immediate escalation after containment."),
        q("m4q4", "Delete message history on ban when:", ["Always", "Never", "For spam, NSFW or doxxing", "Only for regulars"], 2, "History deletion is reserved for harmful content."),
      ]),
    ],
  }),
  track({
    id: "senior",
    rank: "senior_mod",
    order: 3,
    icon: "rankSenior",
    accent: "#34d399",
    title: "Senior Moderator Training",
    description: "Leading shifts, mentoring junior staff, running raid response and handling sensitive cases.",
    modules: [
      mod("senior", 1, "Mentoring Junior Staff", "Coaching, feedback and building confidence in new moderators.", "lesson", [
        ["Your role", "Junior moderators learn far more from watching you than from reading the handbook. Narrate your decisions in #mod-chat so they can see how you think."],
        ["Feedback", "Give feedback privately, quickly and specifically. Praise in public, correct in private."],
        ["Letting them act", "Resist taking over. Let juniors handle routine reports and step in only when harm is at stake."],
      ], [
        q("s1q1", "Correcting a junior moderator's mistake should happen:", ["In #general", "Privately and promptly", "At their next evaluation only", "Never"], 1, "Private, prompt, specific feedback builds confidence."),
      ]),
      mod("senior", 2, "Raid Response Leadership", "Running the room when the server is under attack.", "lesson", [
        ["Command", "One person leads a raid response. If you arrive first, you lead until an administrator takes over. Say so explicitly in #escalations."],
        ["Playbook", "1. `/lockdown`\n2. Assign: one person on massban, one purging, one on member comms.\n3. Lift lockdown only after 15 quiet minutes.\n4. Post an incident summary."],
        ["Aftercare", "Check on the moderators who were in the thick of it. Raids are stressful; a quick 'you did great' matters."],
      ], [
        q("s2q1", "Who lifts a lockdown?", ["Anyone", "The first mod online", "A Senior Moderator or above after 15 quiet minutes", "The bot automatically"], 2, "Only Senior Moderators and above lift lockdown."),
        q("s2q2", "During a raid, roles should be:", ["Everyone does everything", "Explicitly assigned by the lead", "Decided by vote", "Left to admins"], 1, "Explicit assignment prevents duplicated effort and gaps."),
      ]),
      mod("senior", 3, "Sensitive Cases", "Minors, abuse disclosures, outing and crisis situations.", "article", [
        ["Who handles what", "Only Senior Moderators and above handle cases involving minors or abuse. Move the conversation to a private ticket, limit who can see it and document carefully."],
        ["Crisis disclosures", "Respond as a human first. Share the pinned crisis resources, do not attempt to counsel, and notify an administrator privately."],
        ["Confidentiality", "Sensitive case details are never posted in general staff channels. Summaries in #escalations should be minimal."],
      ], [
        q("s3q1", "A member discloses they are in crisis. You should:", ["Give them advice as a counsellor", "Respond warmly, share resources, notify an admin privately", "Ignore it as off-topic", "Post it in #mod-chat for opinions"], 1, "Warmth, resources, private escalation."),
      ]),
      mod("senior", 4, "Senior Assessment", "Assessment for shift leads and mentors.", "assessment", [
        ["Before you begin", "Covers modules 1–3. 70% to pass."],
      ], [
        q("s4q1", "A junior moderator issued a 24h mute where a warning would do. Best response?", ["Overturn publicly", "Discuss privately, coach on proportionality", "Report to admins", "Ignore"], 1, "Coach privately; this is a learning moment."),
        q("s4q2", "A report involves a minor. Who handles it?", ["Any staff member", "Senior Moderator or above", "The reporter", "A bot"], 1, "Only Senior Moderators and above handle cases involving minors."),
        q("s4q3", "You are first to respond to a raid. You:", ["Wait for an admin", "Take command, say so, run the playbook", "Ban one raider and leave", "Post in #general"], 1, "The first senior staff member on scene leads until relieved."),
      ]),
    ],
  }),
  track({
    id: "admin",
    rank: "admin",
    order: 4,
    icon: "rankAdmin",
    accent: "#fbbf24",
    title: "Administrator Training",
    description: "Staff management, evaluations, policy stewardship and crisis leadership for the leadership team.",
    modules: [
      mod("admin", 1, "Running Evaluations", "Writing fair, evidence-based evaluations that people can act on.", "lesson", [
        ["Preparation", "Pull the staff member's activity data, previous evaluations and any peer feedback before you write a word. Never evaluate from memory alone."],
        ["Scoring", "Anchor scores to behaviour: 9–10 exceptional and rare, 8 solid, 7 baseline, 6 and below requires a concrete plan."],
        ["Delivery", "Share the evaluation privately, walk through it live if possible, and end with the next steps. Nobody should be surprised by their standing."],
      ], [
        q("a1q1", "A score below 6 must include:", ["A public notice", "A concrete improvement plan", "An immediate demotion", "Nothing extra"], 1, "Low scores need a plan so the person can recover."),
      ]),
      mod("admin", 2, "Staff Lifecycle", "Recruiting, onboarding, promoting, demoting and removing staff humanely.", "article", [
        ["Promotions", "Decided as a group, informed by evaluations and standing. Announce with the template — celebrate loudly."],
        ["Demotions & removals", "Never a surprise. The person has already received a lower standing and clear goals. Inform them privately before any role change; announce minimally."],
        ["Leave", "Approve leave generously. A rested moderator is a good moderator."],
      ], [
        q("a2q1", "Before demoting someone, they must already have:", ["A public warning", "A lower standing with clear goals", "Ten complaints", "No requirement"], 1, "Demotions follow a documented standing and goals."),
      ]),
      mod("admin", 3, "Policy & Crisis Leadership", "Owning the handbook, versioning policy and leading through incidents.", "lesson", [
        ["Policy stewardship", "Every handbook change bumps the version and gets an announcement. Staff have 7 days to re-read. Keep a changelog in the article notes."],
        ["Incident leadership", "During a major incident, administrators set direction, protect the moderators doing the work, and communicate with the community. Decide fast, document later."],
        ["After-action reviews", "Within 72 hours of any major incident, run a blameless review: what happened, what worked, what we change."],
      ], [
        q("a3q1", "After a major incident, an after-action review should be:", ["Skipped if things went fine", "Blameless and within 72 hours", "Public in #general", "Only for failures"], 1, "Blameless, prompt reviews are how the team improves."),
        q("a3q2", "A handbook change requires:", ["Nothing", "A version bump and announcement", "Owner approval only", "A server-wide vote"], 1, "Versioning plus announcement keeps everyone aligned."),
      ]),
    ],
  }),
];

export const ALL_MODULES: TrainingModule[] = TRAINING_TRACKS.flatMap((t) => t.modules);

/* ------------------------------------------------------------------ */
/*  Progress records                                                   */
/* ------------------------------------------------------------------ */
const rec = (staffId: string, moduleId: string, status: TrainingProgressRecord["status"], daysAgo: number, score: number | null = null, dueInDays: number | null = null, assignedBy: string | null = null): TrainingProgressRecord => ({
  id: `TP-${staffId}-${moduleId}`,
  staffId,
  moduleId,
  status,
  score,
  startedAt: iso(-daysAgo - 2),
  completedAt: status === "completed" ? iso(-daysAgo) : null,
  assignedBy,
  dueDate: dueInDays === null ? null : iso(dueInDays),
});

const completeTrack = (staffId: string, trackId: string, baseDaysAgo: number) =>
  TRAINING_TRACKS.find((t) => t.id === trackId)!.modules.map((m, i) => rec(staffId, m.id, "completed", baseDaysAgo - i * 3, m.quiz.length ? 80 + ((i * 7) % 20) : null));

export const TRAINING_PROGRESS_SEED: TrainingProgressRecord[] = [
  // Carlos — everything but the last admin module
  ...completeTrack("PH-0001", "junior", 900),
  ...completeTrack("PH-0001", "moderator", 700),
  ...completeTrack("PH-0001", "senior", 500),
  rec("PH-0001", "admin-m1", "completed", 60, 100),
  rec("PH-0001", "admin-m2", "completed", 30, 100),
  rec("PH-0001", "admin-m3", "in_progress", 4, null, 12, "PH-0002"),
  // Amai, Hydra, Sab — complete
  ...completeTrack("PH-0002", "junior", 800), ...completeTrack("PH-0002", "moderator", 600), ...completeTrack("PH-0002", "senior", 400), ...completeTrack("PH-0002", "admin", 200),
  ...completeTrack("PH-0003", "junior", 600), ...completeTrack("PH-0003", "moderator", 450), ...completeTrack("PH-0003", "senior", 300), ...completeTrack("PH-0003", "admin", 150),
  ...completeTrack("PH-0004", "junior", 600), ...completeTrack("PH-0004", "moderator", 450), ...completeTrack("PH-0004", "senior", 300), ...completeTrack("PH-0004", "admin", 120),
  // Seniors
  ...completeTrack("PH-0005", "junior", 500), ...completeTrack("PH-0005", "moderator", 300), rec("PH-0005", "senior-m1", "completed", 80, 90), rec("PH-0005", "senior-m2", "completed", 60, 95), rec("PH-0005", "senior-m3", "completed", 40, 85), rec("PH-0005", "senior-m4", "in_progress", 3, null, 9, "PH-0002"),
  ...completeTrack("PH-0006", "junior", 450), ...completeTrack("PH-0006", "moderator", 300), ...completeTrack("PH-0006", "senior", 100), rec("PH-0006", "admin-m1", "in_progress", 2, null, 20, "PH-0002"),
  ...completeTrack("PH-0007", "junior", 400), ...completeTrack("PH-0007", "moderator", 250), ...completeTrack("PH-0007", "senior", 90),
  ...completeTrack("PH-0008", "junior", 400), ...completeTrack("PH-0008", "moderator", 250), rec("PH-0008", "senior-m1", "completed", 70, 80), rec("PH-0008", "senior-m2", "completed", 50, 75),
  // Moderators
  ...completeTrack("PH-0009", "junior", 200), rec("PH-0009", "moderator-m1", "completed", 20, 85), rec("PH-0009", "moderator-m2", "in_progress", 2, null, 14, "PH-0005"),
  ...completeTrack("PH-0010", "junior", 300), rec("PH-0010", "moderator-m1", "completed", 60, 95), rec("PH-0010", "moderator-m2", "completed", 40, 90), rec("PH-0010", "moderator-m3", "completed", 15, 85),
  ...completeTrack("PH-0011", "junior", 250), rec("PH-0011", "moderator-m1", "completed", 50, 80), rec("PH-0011", "moderator-m2", "completed", 30, 75), rec("PH-0011", "moderator-m3", "not_started", 0, null, 7, "PH-0006"),
  ...completeTrack("PH-0014", "junior", 400), rec("PH-0014", "moderator-m1", "completed", 200, 75),
  // Juniors
  rec("PH-0015", "junior-m1", "completed", 100, null), rec("PH-0015", "junior-m2", "completed", 80, 90), rec("PH-0015", "junior-m3", "completed", 50, 85), rec("PH-0015", "junior-m4", "completed", 10, 95), rec("PH-0015", "junior-m5", "not_started", 0, null, 10, "PH-0005"),
  rec("PH-0019", "junior-m1", "completed", 20, null), rec("PH-0019", "junior-m2", "not_started", 0, null, 10, "PH-0005"),
];
