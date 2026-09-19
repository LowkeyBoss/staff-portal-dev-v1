/**
 * Service registry — the single integration boundary between the UI and data.
 *
 * The UI imports services from here only. Authentication and account/session
 * administration swap to the real API automatically in production
 * (`NEXT_PUBLIC_APP_ENV=production`); every other service still runs on the mock layer
 * until its `/api/*` counterpart exists. To finish the migration, implement the
 * interfaces in `./types.ts` against the API and swap the assignments below — no
 * component changes required.
 */
import { IS_PRODUCTION } from "@/config/app.config";
import type {
  AnalyticsService, AnnouncementService, ApplicationsService, AuditService, AuthService, CalendarService, DashboardService,
  EvaluationService, HandbookService, MentorshipService, ModerationService, NotificationService, PermissionsService,
  RequestService, ResourceService, SearchService, SessionService, SettingsService, StaffService, SuggestionService,
  TeamService, TrainingService, UploadService,
} from "./types";
import { apiAuthService } from "./api/auth";
import { apiSessionService } from "./api/sessions";
import { mockAuthService } from "./mock/auth";
import { mockStaffService } from "./mock/staff";
import { mockEvaluationService } from "./mock/performance";
import { mockHandbookService, mockModerationService, mockResourceService, mockSearchService } from "./mock/knowledge";
import { mockTrainingService } from "./mock/training";
import { mockAnnouncementService, mockCalendarService, mockDashboardService, mockNotificationService } from "./mock/feed";
import { mockRequestService, mockSuggestionService } from "./mock/community";
import { mockAnalyticsService, mockAuditService, mockMentorshipService, mockPermissionsService, mockSessionService } from "./mock/governance";
import { mockSettingsService, mockUploadService } from "./mock/settings";
import { mockApplicationsService, mockTeamService } from "./mock/teams";
import { resetState, subscribe } from "./mock/store";

export const authService: AuthService = IS_PRODUCTION ? apiAuthService : mockAuthService;
export const staffService: StaffService = mockStaffService;
export const evaluationService: EvaluationService = mockEvaluationService;
export const resourceService: ResourceService = mockResourceService;
export const handbookService: HandbookService = mockHandbookService;
export const moderationService: ModerationService = mockModerationService;
export const searchService: SearchService = mockSearchService;
export const trainingService: TrainingService = mockTrainingService;
export const announcementService: AnnouncementService = mockAnnouncementService;
export const notificationService: NotificationService = mockNotificationService;
export const calendarService: CalendarService = mockCalendarService;
export const dashboardService: DashboardService = mockDashboardService;
export const requestService: RequestService = mockRequestService;
export const suggestionService: SuggestionService = mockSuggestionService;
export const auditService: AuditService = mockAuditService;
export const permissionsService: PermissionsService = mockPermissionsService;
export const sessionService: SessionService = IS_PRODUCTION ? apiSessionService : mockSessionService;
export const mentorshipService: MentorshipService = mockMentorshipService;
export const analyticsService: AnalyticsService = mockAnalyticsService;
export const settingsService: SettingsService = mockSettingsService;
export const uploadService: UploadService = mockUploadService;
export const teamService: TeamService = mockTeamService;
export const applicationsService: ApplicationsService = mockApplicationsService;

/** Notifies listeners whenever data changes (would map to websockets/polling with a real API). */
export const subscribeToChanges = subscribe;

/** Demo-only helper to restore the sample dataset. */
export const resetDemoData = resetState;

export type * from "./types";
