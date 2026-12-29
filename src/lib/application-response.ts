import type { ApplicationForm, ApplicationFormSnapshot, ApplicationFormSettings, ApplicationQuestion } from './applications';
import { wireFields, wireQuestion } from './application-wire';

export function publicSnapshotFields(form: Partial<ApplicationFormSnapshot>): ApplicationFormSnapshot {
  return {
    ...wireFields(form,['id','historyKey','versionLabel','title','description','source']), sourceMetadata: {},
    questions: (Array.isArray(form.questions) ? form.questions.map(wireQuestion) : []) as unknown as ApplicationQuestion[],
    settings: wireFields(form.settings,['introMessage','confirmationMessage','allowMultipleSubmissions']) as unknown as ApplicationFormSettings,
  } as ApplicationFormSnapshot;
}
export function managerForm(form: ApplicationForm): ApplicationForm {
  return { ...publicSnapshotFields(form), status:form.status,isDemo:form.isDemo,createdBy:form.createdBy,createdAt:form.createdAt,updatedAt:form.updatedAt,publishedAt:form.publishedAt,archivedAt:form.archivedAt };
}
