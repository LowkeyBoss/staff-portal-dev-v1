import type { LucideIcon } from "lucide-react";
import {
  Activity, AlertTriangle, ArrowUpRight, Award, BadgeCheck, Ban, BarChart3, BookOpen, Cake, CalendarClock, CalendarDays,
  Camera, Check, CheckCheck, CheckCircle2, ClipboardCheck, ClipboardList, Clock, Compass, Crown, FileText, Flag, Gauge,
  Gem, GraduationCap, Hammer, Heart, HelpCircle, Hourglass, Inbox, KeyRound, LifeBuoy, Lightbulb, LogIn, Mail, Megaphone,
  MessagesSquare, MicOff, Moon, Palmtree, PartyPopper, Pin, Presentation, Scale, Search, Shield, ShieldCheck, Siren,
  Sparkles, Sprout, Star, Swords, Ticket, TrendingDown, TrendingUp, UserMinus, UserPlus, Wrench, X, Zap,
} from "lucide-react";

/**
 * Single icon registry. Every piece of domain metadata references an icon by key
 * so that (a) no emojis are used anywhere in the UI and (b) a custom Discord emoji
 * or uploaded image can replace any icon from `RANK_ICON_OVERRIDES` / the tools page.
 */
export const ICONS = {
  // ranks
  rankJunior: Sprout,
  rankModerator: Shield,
  rankSenior: Swords,
  rankAdmin: Crown,
  rankOwner: Gem,
  // standings
  standingOutstanding: Star,
  standingGood: CheckCircle2,
  standingSatisfactory: BadgeCheck,
  standingNeedsImprovement: AlertTriangle,
  standingProbation: Hourglass,
  standingUnsatisfactory: Ban,
  // status
  statusActive: Zap,
  statusAway: Clock,
  statusOnLeave: Palmtree,
  statusInactive: Moon,
  // calendar
  eventMeeting: CalendarDays,
  eventEvaluation: ClipboardList,
  eventBirthday: Cake,
  eventTraining: GraduationCap,
  eventServer: PartyPopper,
  eventImportant: Pin,
  eventMaintenance: Wrench,
  // requests
  requestLeave: Palmtree,
  requestSchedule: CalendarClock,
  requestPromotion: TrendingUp,
  requestConcern: LifeBuoy,
  requestSuggestion: Lightbulb,
  requestTechnical: Wrench,
  requestOther: Mail,
  statusPending: Clock,
  statusUnderReview: Search,
  statusApproved: Check,
  statusDenied: X,
  statusResolved: CheckCheck,
  // suggestions
  suggestionConsidering: Lightbulb,
  suggestionReview: Search,
  suggestionDevelopment: Hammer,
  suggestionApproved: Check,
  suggestionImplemented: PartyPopper,
  suggestionDeclined: X,
  // history / audit
  historyPromotion: TrendingUp,
  historyDemotion: TrendingDown,
  historyAdded: UserPlus,
  historyRemoved: UserMinus,
  historyStanding: Gauge,
  historyLeave: Palmtree,
  historyReturn: LogIn,
  historyMilestone: Award,
  // knowledge
  categoryHandbook: BookOpen,
  categoryTemplates: FileText,
  categoryGuides: Compass,
  categoryPolicies: Scale,
  moduleLesson: Presentation,
  moduleArticle: FileText,
  moduleQuiz: HelpCircle,
  moduleAssessment: ClipboardCheck,
  // moderation procedures
  procedureWarning: AlertTriangle,
  procedureMute: MicOff,
  procedureBan: Ban,
  procedureEvidence: Camera,
  procedureReports: Flag,
  procedureTickets: Ticket,
  procedureEscalation: ArrowUpRight,
  procedureEmergency: Siren,
  // misc
  activity: Activity,
  chart: BarChart3,
  sparkle: Sparkles,
  heart: Heart,
  shieldCheck: ShieldCheck,
  key: KeyRound,
  inbox: Inbox,
  megaphone: Megaphone,
} as const satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

/** Custom image overrides (Discord CDN emoji URLs or uploaded assets) keyed by icon name. */
export const ICON_OVERRIDES: Partial<Record<IconName, string>> = {
  // e.g. rankJunior: "https://cdn.discordapp.com/emojis/1234567890.png?size=64",
};
