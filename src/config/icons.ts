import type { LucideIcon } from "lucide-react";
import {
  Activity, AlertTriangle, ArrowDownCircle, ArrowUpCircle, ArrowUpRight, Award, BadgeCheck, Ban, BarChart3, BookOpen,
  Archive, Cake, CalendarClock, CalendarDays, Camera, Check, CheckCheck, CheckCircle2, ClipboardCheck, ClipboardList,
  Clock, Compass, Crown, DoorOpen, FileText, FileWarning, Flag, Gauge, Gavel, Gem, GraduationCap, Hammer, Heart,
  HelpCircle, Hourglass, Inbox, KeyRound, Layers, LifeBuoy, Lightbulb, LogIn, LogOut, Mail, Medal, Megaphone,
  MessagesSquare, MicOff, MinusCircle, Moon, Palmtree, PartyPopper, Pin, PlusCircle, Presentation, RefreshCw, Ribbon,
  Scale, ScrollText, Search, Shield, ShieldAlert, ShieldCheck, Siren, Sparkles, Sprout, Star, StickyNote, Swords, Ticket,
  TrendingDown, TrendingUp, Trophy, UserCheck, UserCog, UserMinus, UserPlus, UserRoundX, Wrench, X, Zap,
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
  // staff records (disciplinary / administrative)
  recordVerbal: MessagesSquare,
  recordFormal: FileText,
  recordWritten: FileWarning,
  recordFinal: AlertTriangle,
  recordOther: StickyNote,
  concernPerformance: TrendingDown,
  concernConduct: ShieldAlert,
  concernPolicy: Gavel,
  concernAttendance: Clock,
  actionCoaching: GraduationCap,
  actionProbation: Hourglass,
  actionSuspension: Ban,
  actionDemotion: ArrowDownCircle,
  actionRestriction: ShieldAlert,
  actionAdministrative: ScrollText,
  // staff history
  historyApplication: FileText,
  historyAppliedModerator: ClipboardList,
  historyAppliedStaff: ClipboardList,
  historyJoinedStaff: UserPlus,
  historyJoinedServer: DoorOpen,
  historyLeftServer: LogOut,
  historyRejoinedServer: LogIn,
  historyRemovedServer: UserRoundX,
  historyLeftStaff: UserMinus,
  historyRejoinedStaff: UserCheck,
  historyTerminated: UserRoundX,
  historyResigned: LogOut,
  historyAward: Award,
  historyModOfMonth: Trophy,
  historyRecognition: Medal,
  historyMilestone2: Ribbon,
  historyTraining: GraduationCap,
  historyJuniorGraduation: GraduationCap,
  historyRoleChange: UserCog,
  historyPromotion2: ArrowUpCircle,
  historyDemotion2: ArrowDownCircle,
  // changelog semantic categories
  changeAdded: PlusCircle,
  changeChanged: RefreshCw,
  changeImproved: Sparkles,
  changeFixed: Wrench,
  changeSecurity: ShieldCheck,
  changeDeprecated: MinusCircle,
  changeRemoved: Archive,
  changeInfrastructure: Layers,
} as const satisfies Record<string, LucideIcon>;

export type IconName = keyof typeof ICONS;

/** Custom image overrides (Discord CDN emoji URLs or uploaded assets) keyed by icon name. */
export const ICON_OVERRIDES: Partial<Record<IconName, string>> = {
  // e.g. rankJunior: "https://cdn.discordapp.com/emojis/1234567890.png?size=64",
};
