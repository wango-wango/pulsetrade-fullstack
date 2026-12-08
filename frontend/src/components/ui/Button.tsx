import type { ButtonHTMLAttributes, ReactNode } from "react";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "xs" | "sm" | "md";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  active?: boolean;
  children: ReactNode;
}

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-white shadow-sm hover:bg-accentSoft border border-transparent",
  secondary:
    "border border-line bg-elevated text-ink hover:border-accent/60 hover:text-accent",
  ghost:
    "border border-transparent bg-transparent text-muted hover:bg-elevated hover:text-ink",
  danger:
    "border border-down/40 bg-down/10 text-down hover:bg-down hover:text-white",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  xs: "rounded-lg px-2.5 py-1 text-[11px]",
  sm: "rounded-xl px-3 py-1.5 text-xs",
  md: "rounded-xl px-4 py-2 text-xs",
};

export const Button = ({
  variant = "secondary",
  size = "sm",
  active = false,
  type = "button",
  className = "",
  children,
  ...rest
}: ButtonProps) => {
  const activeClass = active
    ? "bg-accent text-white shadow-sm border-transparent hover:bg-accentSoft hover:text-white"
    : VARIANT_CLASSES[variant];

  return (
    <button
      type={type}
      className={`inline-flex items-center justify-center gap-1.5 font-semibold transition disabled:cursor-not-allowed disabled:opacity-50 ${SIZE_CLASSES[size]} ${activeClass} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
};
