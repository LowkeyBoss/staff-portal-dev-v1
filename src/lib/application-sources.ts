import {
  APPLICATION_SOURCE_NAMES,
  type ApplicationForm,
  type ApplicationFormInput,
  type ApplicationSource,
  type ApplicationSourceMetadata,
  type ApplicationSubmitInput,
} from "./applications";

export interface AdaptedApplicationForm {
  source: ApplicationSource;
  input: ApplicationFormInput;
  sourceMetadata: ApplicationSourceMetadata;
}

export interface AdaptedApplicationSubmission {
  source: ApplicationSource;
  input: ApplicationSubmitInput;
  sourceMetadata: ApplicationSourceMetadata;
  /** Preserve the source's actual submission timestamp when importing history. */
  submittedAt?: string;
}

/**
 * Integration contract for converting a source's original form and submission
 * records into the canonical portal schema. Adapters must keep source IDs,
 * source versions, timestamps, links, import metadata and original payloads in
 * `sourceMetadata`; the canonical snapshot is not a replacement for history.
 *
 * The registry ships only the dashboard-builder and public-website adapters.
 * Google Forms and legacy imports are intentionally not implemented here.
 */
export interface ApplicationSourceAdapter {
  source: ApplicationSource;
  adaptForm?(original: unknown): AdaptedApplicationForm;
  adaptSubmission?(original: unknown, canonicalForm: ApplicationForm): AdaptedApplicationSubmission;
}

export class ApplicationSourceAdapterRegistry {
  private readonly adapters = new Map<string, ApplicationSourceAdapter>();

  constructor(adapters: readonly ApplicationSourceAdapter[] = []) {
    for (const adapter of adapters) this.register(adapter);
  }

  register(adapter: ApplicationSourceAdapter): void {
    const source = adapter.source.trim();
    if (!source) throw new Error("An application source adapter needs a source ID.");
    if (this.adapters.has(source)) throw new Error(`An application source adapter is already registered for ${source}.`);
    this.adapters.set(source, { ...adapter, source });
  }

  has(source: string): boolean {
    return this.adapters.has(source);
  }

  adaptForm(source: ApplicationSource, original: unknown): AdaptedApplicationForm {
    const adapter = this.require(source);
    if (!adapter.adaptForm) throw new Error(`Form import is not available for application source ${source}.`);
    const adapted = adapter.adaptForm(original);
    if (adapted.source !== source) throw new Error(`The ${source} form adapter returned mismatched provenance.`);
    return { ...adapted, source, sourceMetadata: cloneApplicationSourceMetadata(adapted.sourceMetadata) };
  }

  adaptSubmission(source: ApplicationSource, original: unknown, canonicalForm: ApplicationForm): AdaptedApplicationSubmission {
    const adapter = this.require(source);
    if (!adapter.adaptSubmission) throw new Error(`Submission import is not available for application source ${source}.`);
    const adapted = adapter.adaptSubmission(original, canonicalForm);
    if (adapted.source !== source) throw new Error(`The ${source} submission adapter returned mismatched provenance.`);
    return { ...adapted, source, sourceMetadata: cloneApplicationSourceMetadata(adapted.sourceMetadata) };
  }

  private require(source: ApplicationSource): ApplicationSourceAdapter {
    const adapter = this.adapters.get(source);
    if (!adapter) throw new Error(`No application source adapter is registered for ${source}.`);
    return adapter;
  }
}

/** JSONB-compatible copy that preserves unknown future-source metadata fields. */
export function cloneApplicationSourceMetadata(value: unknown): ApplicationSourceMetadata {
  if (value === null || value === undefined) return {};
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("Application source metadata must be an object.");
  try {
    const copy: unknown = JSON.parse(JSON.stringify(value));
    return copy && typeof copy === "object" && !Array.isArray(copy) ? copy as ApplicationSourceMetadata : {};
  } catch {
    throw new Error("Application source metadata must be JSON serializable.");
  }
}

export function applicationSourceLabel(source: string): string {
  const known: Record<(typeof APPLICATION_SOURCE_NAMES)[number], string> = {
    dashboard_builder: "Dashboard builder",
    google_forms: "Google Forms",
    custom_website: "Custom website",
    legacy: "Legacy import",
  };
  if (source in known) return known[source as keyof typeof known];
  return source.split(/[._-]+/).filter(Boolean).map((word) => word[0]?.toUpperCase() + word.slice(1)).join(" ") || "Unknown source";
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Application source record must be an object.");
  return value as Record<string, unknown>;
}

/** Safe defaults for the current canonical form editor. The server validates again. */
export const applicationSourceAdapterRegistry = new ApplicationSourceAdapterRegistry([
  {
    source: "dashboard_builder",
    adaptForm(original) {
      const raw = record(original);
      return {
        source: "dashboard_builder",
        sourceMetadata: {},
        input: {
          versionLabel: raw.versionLabel as string,
          title: raw.title as string,
          description: raw.description as string,
          questions: raw.questions as ApplicationFormInput["questions"],
          settings: raw.settings as ApplicationFormInput["settings"],
          updatedAt: raw.updatedAt as string | undefined,
        },
      };
    },
  },
  {
    source: "custom_website",
    adaptSubmission(original) {
      const raw = record(original);
      return {
        source: "custom_website",
        sourceMetadata: {},
        input: {
          applicantName: raw.applicantName as string,
          applicantEmail: raw.applicantEmail as string,
          answers: raw.answers as Record<string, unknown>,
          companyWebsite: raw.companyWebsite as string | undefined,
        },
      };
    },
  },
]);
