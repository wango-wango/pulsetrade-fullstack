import type { ReactNode } from "react";

export interface CardProps {
  code?: string;
  title?: string;
  subtitle?: string;
  headerRight?: ReactNode;
  className?: string;
  children: ReactNode;
}

export const Card = ({
  code,
  title,
  subtitle,
  headerRight,
  className = "",
  children,
}: CardProps) => {
  const hasHeader = Boolean(code || title || subtitle || headerRight);

  return (
    <section className={`card-surface flex flex-col p-4 ${className}`}>
      {hasHeader && (
        <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {code && (
                <span className="inline-flex h-5 items-center rounded-md bg-accent/15 px-1.5 font-mono text-[11px] font-semibold text-accent">
                  {code}
                </span>
              )}
              {title && (
                <h2 className="truncate text-sm font-bold text-ink">{title}</h2>
              )}
            </div>
            {subtitle && (
              <p className="mt-0.5 text-[11px] text-muted">{subtitle}</p>
            )}
          </div>
          {headerRight && (
            <div className="flex shrink-0 items-center gap-2">
              {headerRight}
            </div>
          )}
        </div>
      )}

      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
};
