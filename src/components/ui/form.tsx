"use client";

import { forwardRef, useId, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";

export const inputClasses = (invalid?: boolean, className?: string) =>
  cn(
    "w-full rounded-xl border bg-surface-2/70 px-3.5 text-sm text-fg placeholder:text-subtle transition focus:bg-surface focus:outline-none focus:ring-2",
    invalid ? "border-danger/60 focus:border-danger focus:ring-danger/20" : "border-border hover:border-border-strong focus:border-accent/60 focus:ring-accent/20",
    className,
  );

export function Field({ label, hint, error, required, children, htmlFor, className }: { label?: ReactNode; hint?: ReactNode; error?: string | null; required?: boolean; children: ReactNode; htmlFor?: string; className?: string }) {
  return (
    <div className={cn("space-y-1.5", className)}>
      {label && (
        <label htmlFor={htmlFor} className="block text-[13px] font-medium text-fg">
          {label}
          {required && <span className="ml-0.5 text-danger" aria-hidden>*</span>}
        </label>
      )}
      {children}
      {error ? <p className="text-xs text-danger" role="alert">{error}</p> : hint ? <p className="text-xs text-subtle">{hint}</p> : null}
    </div>
  );
}

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  invalid?: boolean;
  leftIcon?: ReactNode;
  rightSlot?: ReactNode;
}
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ className, invalid, leftIcon, rightSlot, ...rest }, ref) {
  return (
    <div className="relative">
      {leftIcon && <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-subtle">{leftIcon}</span>}
      <input ref={ref} aria-invalid={invalid || undefined} className={inputClasses(invalid, cn("h-10", leftIcon && "pl-10", rightSlot && "pr-11", className))} {...rest} />
      {rightSlot && <span className="absolute inset-y-0 right-1.5 flex items-center">{rightSlot}</span>}
    </div>
  );
});

interface TextareaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
}
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaProps>(function Textarea({ className, invalid, rows = 4, ...rest }, ref) {
  return <textarea ref={ref} rows={rows} aria-invalid={invalid || undefined} className={inputClasses(invalid, cn("resize-y py-2.5 leading-6", className))} {...rest} />;
});

interface SelectProps extends SelectHTMLAttributes<HTMLSelectElement> {
  invalid?: boolean;
}
export const Select = forwardRef<HTMLSelectElement, SelectProps>(function Select({ className, invalid, children, ...rest }, ref) {
  return (
    <div className="relative">
      <select ref={ref} aria-invalid={invalid || undefined} className={inputClasses(invalid, cn("h-10 cursor-pointer appearance-none pr-10 transition-colors hover:border-border-strong", className))} {...rest}>
        {children}
      </select>
      <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
    </div>
  );
});

export function Switch({ checked, onChange, label, description, disabled, className }: { checked: boolean; onChange(v: boolean): void; label: ReactNode; description?: ReactNode; disabled?: boolean; className?: string }) {
  const id = useId();
  return (
    <div className={cn("flex items-start justify-between gap-4", className)}>
      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-sm font-medium text-fg">{label}</span>
        {description && <span className="mt-0.5 block text-[13px] text-muted">{description}</span>}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn("relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 disabled:opacity-50", checked ? "bg-brand" : "bg-surface-3 ring-1 ring-inset ring-border-strong")}
      >
        <span className={cn("absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform", checked && "translate-x-5")} />
      </button>
    </div>
  );
}

export function Checkbox({ checked, onChange, label, className, id: givenId }: { checked: boolean; onChange(v: boolean): void; label: ReactNode; className?: string; id?: string }) {
  const autoId = useId();
  const id = givenId ?? autoId;
  return (
    <label htmlFor={id} className={cn("inline-flex cursor-pointer select-none items-center gap-2.5 text-sm text-fg", className)}>
      <span className="relative inline-flex">
        <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} className="peer sr-only" />
        <span className="grid h-5 w-5 place-items-center rounded-md border border-border-strong bg-surface-2 transition peer-checked:border-transparent peer-checked:bg-brand peer-focus-visible:ring-2 peer-focus-visible:ring-accent/60">
          <Check className={cn("h-3.5 w-3.5 text-white transition-opacity", checked ? "opacity-100" : "opacity-0")} />
        </span>
      </span>
      {label}
    </label>
  );
}

export function ScoreSlider({ label, value, onChange }: { label: string; value: number; onChange(v: number): void }) {
  const id = useId();
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-sm">
        <label htmlFor={id} className="font-medium text-fg">{label}</label>
        <span className="font-display text-base font-semibold tabular-nums text-accent">{value.toFixed(1)}</span>
      </div>
      <input id={id} type="range" min={1} max={10} step={0.5} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full" />
    </div>
  );
}
