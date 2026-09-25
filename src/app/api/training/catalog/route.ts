import { NextResponse } from "next/server";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { requirePermission, audit } from "@/server/staff-service";
import {
  catalogFor, deleteTrack, loadTrack, moduleFor, reorderModules, reorderTracks, saveModule, saveTrack,
  setModuleStatus, setTrackStatus, type ModuleInput, type TrackInput,
} from "@/server/training-service";
import { isTrainingStatus } from "@/lib/training";
import type { TrainingContentStatus, TrainingModuleType, TrainingRequirement } from "@/lib/types";
import { isRole } from "@/lib/permissions";

export const dynamic = "force-dynamic";

const MODULE_TYPES: TrainingModuleType[] = ["lesson", "article", "quiz", "assessment"];

function text(value: unknown, label: string, min: number, max: number): string {
  if (typeof value !== "string") throw new AccessError(400, "invalid_input", `Provide ${label}.`);
  const trimmed = value.trim();
  if (trimmed.length < min) throw new AccessError(400, "invalid_input", `${label} must be at least ${min} character${min === 1 ? "" : "s"}.`);
  if (trimmed.length > max) throw new AccessError(400, "invalid_input", `${label} is too long (max ${max}).`);
  return trimmed;
}

function optionalText(value: unknown, max: number): string {
  if (value === undefined || value === null) return "";
  if (typeof value !== "string") throw new AccessError(400, "invalid_input", "Invalid text value.");
  return value.slice(0, max);
}

function requirementFrom(value: unknown): TrainingRequirement {
  if (!value || typeof value !== "object") return { kind: "everyone" };
  const raw = value as { kind?: unknown; role?: unknown };
  if (raw.kind === "rank") {
    if (!isRole(raw.role)) throw new AccessError(400, "invalid_input", "Pick a valid rank requirement.");
    return { kind: "rank", role: raw.role };
  }
  if (raw.kind === "everyone") return { kind: "everyone" };
  throw new AccessError(400, "invalid_input", "Unknown track requirement.");
}

function metadataFrom(value: unknown): Record<string, string> {
  if (value === undefined || value === null) return {};
  if (typeof value !== "object" || Array.isArray(value)) throw new AccessError(400, "invalid_input", "Metadata must be an object of short strings.");
  const entries = Object.entries(value as Record<string, unknown>).slice(0, 20);
  const out: Record<string, string> = {};
  for (const [key, raw] of entries) {
    if (typeof raw !== "string") throw new AccessError(400, "invalid_input", "Metadata values must be text.");
    out[key.slice(0, 40)] = raw.slice(0, 240);
  }
  return out;
}

function statusFrom(value: unknown): TrainingContentStatus | null {
  if (value === undefined || value === null) return null;
  if (!isTrainingStatus(value)) throw new AccessError(400, "invalid_input", "Unknown status.");
  return value;
}

function trackInput(body: Record<string, unknown>): TrackInput {
  const requirement = requirementFrom(body.requirement);
  const eligible = Array.isArray(body.eligibleStaffIds) ? body.eligibleStaffIds.filter((id): id is string => typeof id === "string").slice(0, 200) : [];
  return {
    id: typeof body.id === "string" ? body.id.slice(0, 64) : null,
    title: text(body.title, "a track title", 4, 120),
    description: optionalText(body.description, 600),
    icon: optionalText(body.icon, 40) || "graduation",
    accent: /^#[0-9a-fA-F]{6}$/.test(String(body.accent ?? "")) ? String(body.accent) : "#a78bfa",
    requirement,
    // Everyone-access tracks carry no eligibility list: a rank change or a
    // stale id must never silently grant access to a restricted track.
    eligibleStaffIds: requirement.kind === "rank" ? eligible : [],
    order: typeof body.order === "number" && Number.isFinite(body.order) ? Math.max(0, Math.round(body.order)) : null,
    metadata: metadataFrom(body.metadata),
    status: statusFrom(body.status),
    archived: typeof body.archived === "boolean" ? body.archived : null,
  };
}

function moduleInput(body: Record<string, unknown>): ModuleInput {
  const type = MODULE_TYPES.includes(body.type as TrainingModuleType) ? (body.type as TrainingModuleType) : "lesson";
  const sections = Array.isArray(body.sections)
    ? body.sections.slice(0, 60).map((raw, index) => {
        const section = (raw ?? {}) as { id?: unknown; heading?: unknown; body?: unknown };
        return {
          id: typeof section.id === "string" && section.id ? section.id.slice(0, 64) : `s${index + 1}`,
          heading: optionalText(section.heading, 160),
          body: optionalText(section.body, 20000),
        };
      })
    : [];
  const quiz = Array.isArray(body.quiz)
    ? body.quiz.slice(0, 50).flatMap((raw, index) => {
        const question = (raw ?? {}) as { id?: unknown; prompt?: unknown; options?: unknown; answerIndex?: unknown; explanation?: unknown };
        const options = Array.isArray(question.options) ? question.options.slice(0, 8).map((option) => optionalText(option, 500)) : [];
        const answerIndex = typeof question.answerIndex === "number" ? Math.max(0, Math.round(question.answerIndex)) : 0;
        return [{
          id: typeof question.id === "string" && question.id ? question.id.slice(0, 64) : `q${index + 1}`,
          prompt: optionalText(question.prompt, 500),
          options,
          answerIndex,
          explanation: optionalText(question.explanation, 1000),
        }];
      })
    : [];
  return {
    id: typeof body.id === "string" ? body.id.slice(0, 64) : null,
    trackId: text(body.trackId, "a track", 1, 64),
    title: text(body.title, "a module title", 4, 140),
    description: optionalText(body.description, 600),
    instructions: optionalText(body.instructions, 2000),
    type,
    sections,
    quiz,
    passingScore: typeof body.passingScore === "number" && Number.isFinite(body.passingScore) ? Math.min(100, Math.max(0, Math.round(body.passingScore))) : 70,
    completionRule: body.completionRule === "quiz" || body.completionRule === "manual" ? body.completionRule : "read",
    order: typeof body.order === "number" && Number.isFinite(body.order) ? Math.max(0, Math.round(body.order)) : null,
    metadata: metadataFrom(body.metadata),
    status: statusFrom(body.status),
    archived: typeof body.archived === "boolean" ? body.archived : null,
  };
}

/**
 * GET /api/training/catalog
 *   ?view=builder  — every track incl. drafts/archived (view:training_builder)
 *   ?moduleId=…    — one module plus its track
 * Default member view returns published content the caller is eligible for.
 */
export const GET = protectedEndpoint(async (request) => {
  const params = new URL(request.url).searchParams;
  const moduleId = params.get("moduleId");
  if (moduleId) {
    const auth = await authorize(request, "view:training", { passive: true });
    const found = await moduleFor(auth, moduleId.slice(0, 64));
    return NextResponse.json({ module: found });
  }
  if (params.get("view") === "builder") {
    const auth = await authorize(request, "view:training_builder", { passive: true });
    return NextResponse.json({ tracks: await catalogFor(auth, "builder") });
  }
  const auth = await authorize(request, "view:training", { passive: true });
  return NextResponse.json({ tracks: await catalogFor(auth, "member") });
});

/** POST /api/training/catalog — create or update a track or a module. */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  const entity = body.entity;
  if (entity === "track") {
    const input = trackInput(body);
    requirePermission(auth, input.id ? "edit:training_tracks" : "create:training_tracks");
    if (input.status === "published") requirePermission(auth, "publish:training_tracks");
    if (input.archived !== null) requirePermission(auth, "archive:training_tracks");
    const track = await saveTrack(auth, input);
    await audit(auth, input.id ? "training.track_updated" : "training.track_created", `${input.id ? "Updated" : "Created"} training track ${track.title}`, { id: auth.actor.id, displayName: auth.actor.displayName });
    return NextResponse.json({ track });
  }
  if (entity === "module") {
    const input = moduleInput(body);
    requirePermission(auth, input.id ? "edit:training_modules" : "create:training_modules");
    if (input.status === "published") requirePermission(auth, "publish:training_modules");
    if (input.archived !== null) requirePermission(auth, "archive:training_modules");
    const saved = await saveModule(auth, input);
    await audit(auth, input.id ? "training.module_updated" : "training.module_created", `${input.id ? "Updated" : "Created"} training module ${saved.title}`, { id: auth.actor.id, displayName: auth.actor.displayName });
    return NextResponse.json({ module: saved });
  }
  throw new AccessError(400, "invalid_input", "Unknown catalog entity.");
});

/** PATCH /api/training/catalog — lifecycle and ordering. */
export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  const entity = body.entity;
  const status = statusFrom(body.status);
  if (entity === "track" && typeof body.id === "string") {
    requirePermission(auth, status === "archived" ? "archive:training_tracks" : "publish:training_tracks");
    const track = await setTrackStatus(auth, body.id.slice(0, 64), status ?? "draft");
    await audit(auth, status === "archived" ? "training.track_archived" : status === "published" ? "training.track_published" : "training.track_unpublished", `${status === "archived" ? "Archived" : status === "published" ? "Published" : "Returned to draft"} track ${track.title}`, { id: auth.actor.id, displayName: auth.actor.displayName });
    return NextResponse.json({ track });
  }
  if (entity === "module" && typeof body.id === "string") {
    requirePermission(auth, status === "archived" ? "archive:training_modules" : "publish:training_modules");
    const updated = await setModuleStatus(auth, body.id.slice(0, 64), status ?? "draft");
    await audit(auth, status === "archived" ? "training.module_archived" : status === "published" ? "training.module_published" : "training.module_unpublished", `${status === "archived" ? "Archived" : status === "published" ? "Published" : "Returned to draft"} module ${updated.title}`, { id: auth.actor.id, displayName: auth.actor.displayName });
    return NextResponse.json({ module: updated });
  }
  if (entity === "track-order" && Array.isArray(body.ids)) {
    requirePermission(auth, "edit:training_tracks");
    const ids = body.ids.filter((id): id is string => typeof id === "string").slice(0, 200);
    const tracks = await reorderTracks(auth, ids);
    await audit(auth, "training.track_reordered", `Reordered ${ids.length} training tracks`, { id: auth.actor.id, displayName: auth.actor.displayName });
    return NextResponse.json({ tracks });
  }
  if (entity === "module-order" && typeof body.trackId === "string" && Array.isArray(body.ids)) {
    requirePermission(auth, "edit:training_modules");
    const ids = body.ids.filter((id): id is string => typeof id === "string").slice(0, 500);
    const modules = await reorderModules(auth, body.trackId.slice(0, 64), ids);
    await audit(auth, "training.module_reordered", `Reordered ${ids.length} modules`, { id: auth.actor.id, displayName: auth.actor.displayName });
    return NextResponse.json({ modules });
  }
  throw new AccessError(400, "invalid_input", "Unknown catalog update.");
});

/** DELETE /api/training/catalog — only tracks with no active assignments. */
export const DELETE = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  if (body.entity !== "track" || typeof body.id !== "string") throw new AccessError(400, "invalid_input", "Unknown catalog target.");
  requirePermission(auth, "archive:training_tracks");
  const { track } = await loadTrack(body.id.slice(0, 64));
  await deleteTrack(auth, body.id.slice(0, 64));
  await audit(auth, "training.track_deleted", `Deleted training track ${track.title}`, { id: auth.actor.id, displayName: auth.actor.displayName }, null, "warning");
  return NextResponse.json({ ok: true });
});
