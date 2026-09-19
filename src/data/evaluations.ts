import type { Evaluation, EvaluationScores } from "@/lib/types";
import { standingFromScore } from "@/lib/permissions";
import { round1 } from "@/lib/utils";
import { iso } from "./dates";

interface Seed {
  id: string;
  staffId: string;
  evaluatorId: string;
  daysAgo: number;
  period: string;
  scores: EvaluationScores;
  strengths: string[];
  improvements: string[];
  notes: string;
  acknowledged?: boolean;
  status?: Evaluation["status"];
}

export const overallFromScores = (s: EvaluationScores) =>
  round1((s.moderation + s.communication + s.teamwork + s.activity + s.judgment) / 5);

function build(s: Seed): Evaluation {
  const overallScore = overallFromScores(s.scores);
  return {
    id: s.id,
    staffId: s.staffId,
    evaluatorId: s.evaluatorId,
    evaluationDate: iso(-s.daysAgo, 15),
    period: s.period,
    status: s.status ?? "completed",
    scores: s.scores,
    overallScore,
    standing: standingFromScore(overallScore),
    strengths: s.strengths,
    improvements: s.improvements,
    notes: s.notes,
    nextEvaluationDate: iso(90 - s.daysAgo, 15),
    acknowledged: s.acknowledged ?? true,
    createdAt: iso(-s.daysAgo, 15),
    updatedAt: iso(-s.daysAgo, 15),
  };
}

export const EVALUATIONS_SEED: Evaluation[] = [
  // Carlos — leadership reviews conducted by Priya
  build({ id: "EV-1001", staffId: "PH-0001", evaluatorId: "PH-0002", daysAgo: 12, period: "Q2 Leadership Review", scores: { moderation: 9.5, communication: 9.8, teamwork: 9.6, activity: 9.4, judgment: 9.7 }, strengths: ["Clear, calm direction during incidents", "Keeps the staff team aligned with the mission", "Transparent decision-making"], improvements: ["Delegate more routine approvals to admins", "Protect personal time — fewer 3am responses"], notes: "Peer leadership review conducted by the admin team. Carlos continues to set the tone for the whole staff culture.", acknowledged: false }),
  build({ id: "EV-1002", staffId: "PH-0001", evaluatorId: "PH-0002", daysAgo: 102, period: "Q1 Leadership Review", scores: { moderation: 9.3, communication: 9.6, teamwork: 9.5, activity: 9.4, judgment: 9.6 }, strengths: ["Excellent communication with the community", "Handled the January raid wave decisively"], improvements: ["Formalize the appeals process documentation"], notes: "Strong quarter. Appeals documentation has since been completed with Dana." }),

  // Taylor — 8.1 8.4 8.7 8.7
  build({ id: "EV-1010", staffId: "PH-0005", evaluatorId: "PH-0002", daysAgo: 9, period: "Q2 Review", scores: { moderation: 8.9, communication: 8.6, teamwork: 9.0, activity: 8.4, judgment: 8.6 }, strengths: ["Outstanding mentor to junior moderators", "Consistent, fair punishments", "Great documentation in mod logs"], improvements: ["Activity dipped slightly during finals — plan coverage ahead", "Escalate complex tickets a little earlier"], notes: "Taylor remains one of the most dependable senior moderators. Recommended to lead the next Academy cohort.", acknowledged: false }),
  build({ id: "EV-1011", staffId: "PH-0005", evaluatorId: "PH-0002", daysAgo: 99, period: "Q1 Review", scores: { moderation: 8.8, communication: 8.5, teamwork: 8.9, activity: 8.6, judgment: 8.7 }, strengths: ["Quick raid response", "Thoughtful handling of sensitive reports"], improvements: ["Share more context in escalation notes"], notes: "Promoted to Senior Moderator following this review." }),
  build({ id: "EV-1012", staffId: "PH-0005", evaluatorId: "PH-0003", daysAgo: 189, period: "Q4 Review", scores: { moderation: 8.5, communication: 8.2, teamwork: 8.6, activity: 8.3, judgment: 8.4 }, strengths: ["Excellent ticket etiquette", "Proactive in staff chat"], improvements: ["Confidence when disagreeing with senior staff"], notes: "Steady improvement across the board." }),
  build({ id: "EV-1013", staffId: "PH-0005", evaluatorId: "PH-0003", daysAgo: 279, period: "Q3 Review", scores: { moderation: 8.2, communication: 7.9, teamwork: 8.3, activity: 8.0, judgment: 8.1 }, strengths: ["Reliable coverage", "Warm with new members"], improvements: ["Evidence collection consistency", "Use the escalation template"], notes: "Good first evaluation as a full moderator." }),

  // Alex — recently promoted
  build({ id: "EV-1020", staffId: "PH-0009", evaluatorId: "PH-0005", daysAgo: 21, period: "Q2 Review", scores: { moderation: 8.6, communication: 8.3, teamwork: 8.8, activity: 8.7, judgment: 8.1 }, strengths: ["Huge activity growth", "Calm in heated situations", "Team player on the night shift"], improvements: ["Double-check punishment durations against the guidelines", "Ask for a second opinion on borderline cases"], notes: "Alex has grown quickly. Promotion to Moderator approved.", acknowledged: false }),
  build({ id: "EV-1021", staffId: "PH-0009", evaluatorId: "PH-0005", daysAgo: 111, period: "Q1 Review", scores: { moderation: 8.0, communication: 7.9, teamwork: 8.5, activity: 8.6, judgment: 7.8 }, strengths: ["Enthusiastic learner", "Great activity"], improvements: ["Warning template usage", "Judgment on grey-area cases"], notes: "Solid junior moderator, ready for more responsibility soon." }),

  // Jamie
  build({ id: "EV-1030", staffId: "PH-0010", evaluatorId: "PH-0006", daysAgo: 17, period: "Q2 Review", scores: { moderation: 8.7, communication: 9.0, teamwork: 9.1, activity: 8.8, judgment: 8.5 }, strengths: ["Best voice-channel moderator on the team", "Fantastic event support"], improvements: ["Written report summaries could be more detailed"], notes: "Jamie is a candidate for Senior Moderator in the next cycle." }),
  // Morgan
  build({ id: "EV-1040", staffId: "PH-0011", evaluatorId: "PH-0006", daysAgo: 33, period: "Q2 Review", scores: { moderation: 7.9, communication: 8.2, teamwork: 8.0, activity: 7.5, judgment: 7.9 }, strengths: ["Great community rapport", "Thoughtful suggestions"], improvements: ["Response time on reports", "Complete Moderator Training module 3"], notes: "Morgan is doing well; a bit more consistency in report handling will push them into Good Standing." }),
  // Maya — declining
  build({ id: "EV-1050", staffId: "PH-0008", evaluatorId: "PH-0004", daysAgo: 27, period: "Q2 Review", scores: { moderation: 7.8, communication: 7.4, teamwork: 7.6, activity: 7.5, judgment: 7.7 }, strengths: ["Unmatched ticket throughput", "Deep knowledge of policy"], improvements: ["Tone in tickets has become curt", "Burnout risk — consider a short leave"], notes: "Maya has been carrying the ticket queue alone. We discussed redistributing load and a possible break." }),
  // Kai — needs improvement
  build({ id: "EV-1060", staffId: "PH-0013", evaluatorId: "PH-0004", daysAgo: 40, period: "Q2 Review", scores: { moderation: 6.2, communication: 7.0, teamwork: 6.8, activity: 5.6, judgment: 6.4 }, strengths: ["Excellent design contributions", "Positive attitude"], improvements: ["Activity well below the moderator minimum", "Report queue participation", "Complete overdue training"], notes: "Improvement plan agreed: 15 report actions per week and complete Moderator Training by the next review." }),
  // Lena — probation
  build({ id: "EV-1070", staffId: "PH-0014", evaluatorId: "PH-0004", daysAgo: 55, period: "Q2 Review", scores: { moderation: 6.0, communication: 5.5, teamwork: 6.0, activity: 4.8, judgment: 6.7 }, strengths: ["Historically strong Oceania coverage"], improvements: ["No activity in 5 weeks without notice", "Unresponsive to staff pings"], notes: "Placed on probation. Removal will be considered if no contact is made before the review date." }),
  // Ezra — first eval
  build({ id: "EV-1080", staffId: "PH-0015", evaluatorId: "PH-0005", daysAgo: 14, period: "Probationary Review", scores: { moderation: 7.9, communication: 8.4, teamwork: 8.5, activity: 8.3, judgment: 7.6 }, strengths: ["Warm welcome-channel presence", "Excellent progress in the Academy"], improvements: ["Judgment on spam vs. enthusiasm", "Use the evidence checklist"], notes: "Passed probationary review. Great start!", acknowledged: false }),
  // Jordan
  build({ id: "EV-1090", staffId: "PH-0006", evaluatorId: "PH-0003", daysAgo: 24, period: "Q2 Review", scores: { moderation: 9.3, communication: 8.9, teamwork: 9.0, activity: 9.1, judgment: 9.2 }, strengths: ["Textbook raid response", "Excellent shift leadership"], improvements: ["Delegate more during EU peak hours"], notes: "Jordan is ready for administrator training." }),

  // Scheduled evaluations
  build({ id: "EV-2001", staffId: "PH-0016", evaluatorId: "PH-0005", daysAgo: -5, period: "Probationary Review", status: "scheduled", scores: { moderation: 0, communication: 0, teamwork: 0, activity: 0, judgment: 0 }, strengths: [], improvements: [], notes: "" }),
  build({ id: "EV-2002", staffId: "PH-0011", evaluatorId: "PH-0006", daysAgo: -9, period: "Q3 Check-in", status: "scheduled", scores: { moderation: 0, communication: 0, teamwork: 0, activity: 0, judgment: 0 }, strengths: [], improvements: [], notes: "" }),
  build({ id: "EV-2003", staffId: "PH-0013", evaluatorId: "PH-0004", daysAgo: -16, period: "Improvement Plan Review", status: "scheduled", scores: { moderation: 0, communication: 0, teamwork: 0, activity: 0, judgment: 0 }, strengths: [], improvements: [], notes: "" }),
  build({ id: "EV-2004", staffId: "PH-0017", evaluatorId: "PH-0005", daysAgo: -22, period: "Probationary Review", status: "scheduled", scores: { moderation: 0, communication: 0, teamwork: 0, activity: 0, judgment: 0 }, strengths: [], improvements: [], notes: "" }),
];
