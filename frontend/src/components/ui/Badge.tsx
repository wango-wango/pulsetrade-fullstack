import type { ReactNode } from "react";

export type BadgeVariant = "accent" | "up" | "down" | "neutral" | "warn";

export interface BadgeProps {
  variant?: BadgeVariant;
  className?: string;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  accent: "border-accent/30 bg-accent/15 text-accent",
  up: "border-up/30 bg-up/15 text-up",
  down: "border-down/30 bg-down/15 text-down",
  neutral: "border-line bg-elevated text-muted",
  warn: "border-amber-400/40 bg-amber-500/15 text-amber-300",
};

export const Badge = ({
  variant = "neutral",
  className = "",
  children,
}: BadgeProps) => (
  <span
    className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold ${VARIANT_CLASSES[variant]} ${className}`}
  >
    {children}
  </span>
);
