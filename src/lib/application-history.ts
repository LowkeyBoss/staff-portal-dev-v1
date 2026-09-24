import type { ApplicationQuestion } from "./applications";

/** Present stored answer values against the immutable question snapshot, equally in demo and production. */
export function presentApplicationAnswer(question: Pick<ApplicationQuestion, "type" | "options">, value: unknown): unknown {
  const options = Array.isArray(question.options) ? question.options : [];
  if (question.type === "yes_no" && typeof value === "boolean") return value ? "Yes" : "No";
  if ((question.type === "single_choice" || question.type === "select") && typeof value === "string") {
    return options.find((option) => option.id === value)?.label ?? value;
  }
  if (question.type === "multiple_choice" && Array.isArray(value)) {
    return value.map((answer) => typeof answer === "string"
      ? options.find((option) => option.id === answer)?.label ?? answer
      : answer);
  }
  return value;
}

/** Number of non-empty answer values captured on a canonical or imported submission. */
export function countApplicationResponses(answers: Record<string, unknown>): number {
  return Object.values(answers).filter((value) => {
    if (value === null || value === undefined) return false;
    if (typeof value === "string") return value.trim().length > 0;
    if (Array.isArray(value)) return value.length > 0;
    return true;
  }).length;
}
