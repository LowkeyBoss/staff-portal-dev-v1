import type { ApplicationQuestion } from "./applications";

/** Present stored answer values against the immutable question snapshot, equally in demo and production. */
export function presentApplicationAnswer(question: Pick<ApplicationQuestion, "type" | "options">, value: unknown): unknown {
  const options = Array.isArray(question.options) ? question.options : [];
  if (question.type === "yes_no" && typeof value === "boolean") return value ? "Yes" : "No";
  if (question.type === "single_choice" && typeof value === "string") {
    return options.find((option) => option.id === value)?.label ?? value;
  }
  if (question.type === "multiple_choice" && Array.isArray(value)) {
    return value.map((answer) => typeof answer === "string"
      ? options.find((option) => option.id === answer)?.label ?? answer
      : answer);
  }
  return value;
}
