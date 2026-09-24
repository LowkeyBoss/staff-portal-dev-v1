/**
 * Service registry — the single integration boundary between the UI and data.
 *
 * The UI imports services from here only. Authentication and account/session
 * administration swap to the real API automatically in production
 * (`NEXT_PUBLIC_APP_ENV=production`); unmigrated services fail explicitly in production
 * until their `/api/*` counterparts exist. Demo services never back real accounts. To finish the migration, implement the
 * interfaces in `./types.ts` against the API and swap the assignments below — no
 * component changes required.
 */
import { IS_PRODUCTION } from "@/config/app.config";
import type {
  AnalyticsService, AnnouncementService, ApplicationsService, AuditService, AuthService, CalendarService, DashboardService,
  ChangelogService, DocumentsAdminService, EvaluationService, HandbookService, MentorshipService, ModerationService, NotificationService,
  LoginHistoryService, PermissionsService, RecordsService, RequestService, ResourceService, SearchService, SessionService, SettingsService,
  StaffHistoryAdminService, StaffRecordsAdminService, StaffService, SuggestionService, TeamService, TrainingService, UploadService,
} from "./types";
import { apiPermissionsService } from "./api/permissions";
import { apiAuditService } from "./api/audit";
import { unavailableService } from "./unavailable";
import { apiAuthService } from "./api/auth";
import {
  apiChangelogService, apiEvaluationService, apiMentorshipService, apiRecordsService, apiStaffHistoryService, apiStaffRecordsService,
  apiStaffService, apiTrainingService,
} from "./api/staff";
import { apiSettingsService } from "./api/settings";
import { apiDocumentsAdminService, apiHandbookService, apiResourceService } from "./api/documents";
import { apiCalendarService } from "./api/calendar";
import { apiNotificationService } from "./api/notifications";
import { apiApplicationsService } from "./api/applications";
import { mockDocumentsAdminService } from "./mock/documents";
import { mockApplicationsService } from "./mock/applications";
import { apiLoginHistoryService, apiSessionService } from "./api/sessions";
import { mockAuthService } from "./mock/auth";
import { mockStaffService } from "./mock/staff";
import { mockEvaluationService } from "./mock/performance";
import { mockHandbookService, mockModerationService, mockResourceService, mockSearchService } from "./mock/knowledge";
import { mockTrainingService } from "./mock/training";
import { mockAnnouncementService, mockCalendarService, mockDashboardService, mockNotificationService } from "./mock/feed";
import { mockRequestService, mockSuggestionService } from "./mock/community";
import { mockAnalyticsService, mockAuditService, mockMentorshipService, mockPermissionsService, mockSessionService } from "./mock/governance";
import { mockLoginHistoryService } from "./mock/security";
import { mockChangelogService } from "./mock/changelog";
import { mockSettingsService, mockUploadService } from "./mock/settings";
import { mockStaffHistoryService } from "./mock/staff-history";
import { mockStaffRecordsService } from "./mock/records";
import { mockTeamService } from "./mock/teams";
import { resetState, subscribe } from "./mock/store";

export const authService: AuthService = IS_PRODUCTION ? apiAuthService : mockAuthService;
export const staffService: StaffService = IS_PRODUCTION ? apiStaffService : mockStaffService;
export const evaluationService: EvaluationService = IS_PRODUCTION ? apiEvaluationService : mockEvaluationService;
export const resourceService: ResourceService = IS_PRODUCTION ? apiResourceService : mockResourceService;
export const handbookService: HandbookService = IS_PRODUCTION ? apiHandbookService : mockHandbookService;
/**
 * Management surface behind the Handbook, Resource and Article manager tools.
 * Production enforces authorization in `/api/documents*`; the demo re-runs the
 * same rules against the mock store.
 */
export const documentsAdminService: DocumentsAdminService = IS_PRODUCTION ? apiDocumentsAdminService : mockDocumentsAdminService;
export const moderationService: ModerationService = IS_PRODUCTION ? unavailableService<ModerationService>("moderationService") : mockModerationService;
export const searchService: SearchService = IS_PRODUCTION ? unavailableService<SearchService>("searchService") : mockSearchService;
export const trainingService: TrainingService = IS_PRODUCTION ? apiTrainingService : mockTrainingService;
export const announcementService: AnnouncementService = IS_PRODUCTION ? unavailableService<AnnouncementService>("announcementService") : mockAnnouncementService;
export const notificationService: NotificationService = IS_PRODUCTION ? apiNotificationService : mockNotificationService;
export const calendarService: CalendarService = IS_PRODUCTION ? apiCalendarService : mockCalendarService;
export const dashboardService: DashboardService = IS_PRODUCTION ? unavailableService<DashboardService>("dashboardService") : mockDashboardService;
export const requestService: RequestService = IS_PRODUCTION ? unavailableService<RequestService>("requestService") : mockRequestService;
export const suggestionService: SuggestionService = IS_PRODUCTION ? unavailableService<SuggestionService>("suggestionService") : mockSuggestionService;
export const auditService: AuditService = IS_PRODUCTION ? apiAuditService : mockAuditService;
export const permissionsService: PermissionsService = IS_PRODUCTION ? apiPermissionsService : mockPermissionsService;
export const sessionService: SessionService = IS_PRODUCTION ? apiSessionService : mockSessionService;
/** Dedicated login-history security tool (separate from the audit log). */
export const loginHistoryService: LoginHistoryService = IS_PRODUCTION ? apiLoginHistoryService : mockLoginHistoryService;
export const mentorshipService: MentorshipService = IS_PRODUCTION ? apiMentorshipService : mockMentorshipService;
export const analyticsService: AnalyticsService = IS_PRODUCTION ? unavailableService<AnalyticsService>("analyticsService") : mockAnalyticsService;
export const settingsService: SettingsService = IS_PRODUCTION ? apiSettingsService : mockSettingsService;
export const uploadService: UploadService = IS_PRODUCTION ? unavailableService<UploadService>("uploadService") : mockUploadService;
export const teamService: TeamService = IS_PRODUCTION ? unavailableService<TeamService>("teamService") : mockTeamService;
export const applicationsService: ApplicationsService = IS_PRODUCTION ? apiApplicationsService : mockApplicationsService;
export const recordsService: RecordsService = IS_PRODUCTION ? apiRecordsService : unavailableService<RecordsService>("recordsService");
export const changelogService: ChangelogService = IS_PRODUCTION ? apiChangelogService : mockChangelogService;
/**
 * Staff Records — the formal disciplinary/administrative file. Authorized staff
 * only; both implementations enforce the Global Permissions Manager.
 */
export const staffRecordsService: StaffRecordsAdminService = IS_PRODUCTION ? apiStaffRecordsService : mockStaffRecordsService;
/** Staff History — the chronological profile timeline (always newest → oldest). */
export const staffHistoryService: StaffHistoryAdminService = IS_PRODUCTION ? apiStaffHistoryService : mockStaffHistoryService;

/** Notifies listeners whenever data changes (would map to websockets/polling with a real API). */
export const subscribeToChanges: typeof subscribe = IS_PRODUCTION ? () => () => undefined : subscribe;

/** Demo-only helper to restore the sample dataset. */
export const resetDemoData = () => { if (IS_PRODUCTION) throw new Error("Demo reset is disabled in production."); return resetState(); };

export type * from "./types";
