"use client";
import {canonicalDate,dayKey} from "@/lib/dates";

import { useState, type FormEvent } from "react";
import type { ApplicationQuestion, ApplicationSubmitInput } from "@/lib/applications";
import { validateApplicationAnswers } from "@/lib/applications";
import { Field, inputClasses } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { SelectMenu } from "@/components/ui/select-menu";
import { cn } from "@/lib/utils";

export interface RenderableApplicationForm {
  id: string;
  versionLabel: string;
  title: string;
  description: string;
  questions: ApplicationQuestion[];
  settings: { introMessage: string; confirmationMessage: string; allowMultipleSubmissions: boolean };
}

export function ApplicationFormRenderer({
  form,
  onSubmit,
  submitting = false,
  submitLabel = "Submit application",
  disabled = false,
}: {
  form: RenderableApplicationForm;
  onSubmit(input: ApplicationSubmitInput): void | Promise<void>;
  submitting?: boolean;
  submitLabel?: string;
  disabled?: boolean;
}) {
  const [applicantName, setApplicantName] = useState("");
  const [applicantEmail, setApplicantEmail] = useState("");
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [trap, setTrap] = useState("");

  const setAnswer = (questionId: string, value: unknown) => {
    setAnswers((previous) => ({ ...previous, [questionId]: value }));
    setErrors((previous) => { const next = { ...previous }; delete next[questionId]; return next; });
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const nextErrors: Record<string, string> = {};
    if (!applicantName.trim()) nextErrors.applicantName = "Enter your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(applicantEmail.trim())) nextErrors.applicantEmail = "Enter a valid email address.";
    Object.assign(nextErrors, validateApplicationAnswers(form.questions, answers));
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length || disabled) return;
    await onSubmit({ applicantName: applicantName.trim(), applicantEmail: applicantEmail.trim(), answers, companyWebsite: trap });
  };

  const textClass = inputClasses(false, "py-2.5");

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="space-y-5">
      <div className="rounded-2xl border border-border bg-surface-2/50 p-4 sm:p-5">
        <h2 className="text-xl font-semibold text-fg">{form.title}</h2>
        {form.description ? <p className="mt-1 text-sm leading-6 text-muted">{form.description}</p> : null}
        {form.settings.introMessage ? <p className="mt-3 whitespace-pre-line text-sm leading-6 text-fg">{form.settings.introMessage}</p> : null}
      </div>

      {/* Quiet honeypot: kept out of the visual and keyboard order. */}
      <label className="absolute -left-[10000px] top-auto h-px w-px overflow-hidden" aria-hidden="true">
        Website <input tabIndex={-1} autoComplete="off" value={trap} onChange={(event) => setTrap(event.target.value)} />
      </label>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your name" htmlFor="application-applicant-name" required error={errors.applicantName}>
          <input id="application-applicant-name" value={applicantName} onChange={(event) => setApplicantName(event.target.value)} maxLength={120} autoComplete="name" className={textClass} aria-invalid={!!errors.applicantName} disabled={disabled || submitting} />
        </Field>
        <Field label="Email address" htmlFor="application-applicant-email" required error={errors.applicantEmail}>
          <input id="application-applicant-email" type="email" value={applicantEmail} onChange={(event) => setApplicantEmail(event.target.value)} maxLength={254} autoComplete="email" className={textClass} aria-invalid={!!errors.applicantEmail} disabled={disabled || submitting} />
        </Field>
      </div>

      {form.questions.map((question, index) => (
        <QuestionControl
          key={question.id}
          question={question}
          number={index + 1}
          value={answers[question.id]}
          error={errors[question.id]}
          disabled={disabled || submitting}
          onChange={(value) => setAnswer(question.id, value)}
        />
      ))}

      {errors._form ? <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{errors._form}</p> : null}
      <div className="flex flex-col gap-3 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-xs leading-5 text-muted">Your application is stored securely and reviewed by authorized staff. We will not publish your answers.</p>
        <Button type="submit" variant="primary" loading={submitting} disabled={disabled || submitting}>{submitLabel}</Button>
      </div>
    </form>
  );
}

function QuestionControl({ question, number, value, error, disabled, onChange }: {
  question: ApplicationQuestion;
  number: number;
  value: unknown;
  error?: string;
  disabled: boolean;
  onChange(value: unknown): void;
}) {
  const id = `application-question-${question.id}`;
  const textClass = inputClasses(!!error, "py-2.5");
  const errorId = `${id}-error`;
  const describedBy = [question.helpText ? `${id}-help` : null, error ? errorId : null].filter(Boolean).join(" ") || undefined;

  return (
    <fieldset className="min-w-0 rounded-2xl border border-border bg-surface p-4 sm:p-5" aria-describedby={describedBy}>
      <legend className="sr-only">Question {number}: {question.prompt}</legend>
      <div className="mb-3 flex items-start gap-2">
        <span className="mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-lg bg-accent/10 text-[11px] font-semibold text-accent">{number}</span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-fg">{question.prompt}{question.required ? <span className="ml-1 text-danger" aria-label="required">*</span> : <span className="ml-2 text-xs font-normal text-subtle">Optional</span>}</p>
          {question.helpText ? <p id={`${id}-help`} className="mt-1 text-xs leading-5 text-muted">{question.helpText}</p> : null}
        </div>
      </div>
      {question.type === "short_text" ? (
        <input id={id} value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value)} maxLength={question.maxLength ?? 12000} minLength={question.minLength} placeholder={question.placeholder} className={textClass} aria-invalid={!!error} aria-describedby={describedBy} disabled={disabled} />
      ) : question.type === "long_text" ? (
        <textarea id={id} value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value)} rows={5} maxLength={question.maxLength ?? 12000} minLength={question.minLength} placeholder={question.placeholder} className={cn(textClass, "min-h-28 resize-y")} aria-invalid={!!error} aria-describedby={describedBy} disabled={disabled} />
      ) : question.type === "single_choice" ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {question.options.map((option) => (
            <label key={option.id} className={cn("flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-sm transition", value === option.id ? "border-accent/50 bg-accent/8" : "border-border hover:bg-surface-2", disabled && "cursor-not-allowed opacity-60")}>
              <input type="radio" name={id} value={option.id} checked={value === option.id} onChange={() => onChange(option.id)} className="mt-0.5 accent-[var(--accent)]" disabled={disabled} />
              <span><span className="block text-fg">{option.label}</span>{option.description ? <span className="mt-0.5 block text-xs text-muted">{option.description}</span> : null}</span>
            </label>
          ))}
        </div>
      ) : question.type === "select" ? (
        <SelectMenu
          id={id}
          value={typeof value === "string" ? value : ""}
          onChange={onChange}
          options={question.options.map((option) => ({ value: option.id, label: option.label, description: option.description }))}
          placeholder={question.placeholder?.trim() || "Select an option"}
          ariaLabel={question.prompt}
          invalid={!!error}
          disabled={disabled}
        />
      ) : question.type === "multiple_choice" ? (
        <div className="grid gap-2 sm:grid-cols-2">
          {question.options.map((option) => {
            const values = Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
            const checked = values.includes(option.id);
            return (
              <label key={option.id} className={cn("flex cursor-pointer items-start gap-2.5 rounded-xl border px-3 py-2.5 text-sm transition", checked ? "border-accent/50 bg-accent/8" : "border-border hover:bg-surface-2", disabled && "cursor-not-allowed opacity-60")}>
                <input type="checkbox" checked={checked} onChange={() => onChange(checked ? values.filter((item) => item !== option.id) : [...values, option.id])} className="mt-0.5 accent-[var(--accent)]" disabled={disabled} />
                <span><span className="block text-fg">{option.label}</span>{option.description ? <span className="mt-0.5 block text-xs text-muted">{option.description}</span> : null}</span>
              </label>
            );
          })}
        </div>
      ) : question.type === "yes_no" ? (
        <div className="flex flex-wrap gap-2">
          {[{ value: true, label: "Yes" }, { value: false, label: "No" }].map((option) => (
            <label key={String(option.value)} className={cn("inline-flex cursor-pointer items-center gap-2 rounded-xl border px-4 py-2.5 text-sm", value === option.value ? "border-accent/50 bg-accent/8 text-fg" : "border-border text-muted hover:bg-surface-2", disabled && "cursor-not-allowed opacity-60")}>
              <input type="radio" name={id} checked={value === option.value} onChange={() => onChange(option.value)} className="accent-[var(--accent)]" disabled={disabled} />{option.label}
            </label>
          ))}
        </div>
      ) : question.type === "date" ? (
        <input id={id} type="date" value={typeof value === "string" ? dayKey(value) : ""} onChange={(event) => onChange(canonicalDate(event.target.value,"YYYY-MM-DD")??"")} className={textClass} aria-invalid={!!error} aria-describedby={describedBy} disabled={disabled} />
      ) : (
        <input id={id} type="number" value={typeof value === "number" ? value : ""} min={question.min} max={question.max} step="any" onChange={(event) => onChange(event.target.value === "" ? undefined : Number(event.target.value))} className={textClass} aria-invalid={!!error} aria-describedby={describedBy} disabled={disabled} />
      )}
      {error ? <p id={errorId} role="alert" className="mt-2 text-xs font-medium text-danger">{error}</p> : null}
    </fieldset>
  );
}
