"use client";

import Link from "next/link";
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

export type ButtonVariant = "primary" | "secondary" | "outline" | "ghost" | "subtle" | "danger";
export type ButtonSize = "xs" | "sm" | "md" | "lg" | "icon" | "icon-sm";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-brand text-white shadow-glow hover:brightness-110 hover:shadow-pop",
  secondary: "border border-border bg-surface-2 text-fg hover:border-border-strong hover:bg-surface-3",
  outline: "border border-border-strong bg-transparent text-fg hover:bg-surface-2",
  ghost: "bg-transparent text-muted hover:bg-surface-2 hover:text-fg",
  subtle: "bg-accent/10 text-accent hover:bg-accent/15",
  danger: "bg-danger text-white hover:brightness-110",
};
const SIZES: Record<ButtonSize, string> = {
  xs: "h-8 gap-1.5 rounded-lg px-2.5 text-xs",
  sm: "h-9 gap-1.5 px-3 text-sm",
  md: "h-10 gap-2 px-4 text-sm",
  lg: "h-12 gap-2 px-6 text-base",
  icon: "h-10 w-10",
  "icon-sm": "h-9 w-9",
};

export function buttonClasses(variant: ButtonVariant = "primary", size: ButtonSize = "md", className?: string) {
  return cn(
    "inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-xl font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50",
    VARIANTS[variant],
    SIZES[size],
    className,
  );
}

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: ReactNode;
  rightIcon?: ReactNode;
  fullWidth?: boolean;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading = false, leftIcon, rightIcon, fullWidth, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button ref={ref} type={type} disabled={disabled || loading} aria-busy={loading || undefined} className={cn(buttonClasses(variant, size), fullWidth && "w-full", className)} {...rest}>
      {loading ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : leftIcon}
      {children}
      {!loading && rightIcon}
    </button>
  );
});

export function LinkButton({ href, variant = "secondary", size = "md", className, children, leftIcon, rightIcon }: { href: string; variant?: ButtonVariant; size?: ButtonSize; className?: string; children?: ReactNode; leftIcon?: ReactNode; rightIcon?: ReactNode }) {
  return (
    <Link href={href} className={buttonClasses(variant, size, className)}>
      {leftIcon}
      {children}
      {rightIcon}
    </Link>
  );
}
