import type { ReactNode } from "react";
import {
  KNOWLEDGE_BASE,
  type KnowledgeId,
  type LiveKnowledgeContext,
} from "../../lib/knowledge";
import { useStore } from "../../store/useStore";
import { InfoBadge } from "../InfoBadge";

export interface CardProps {
  code?: string;
  title?: string;
  subtitle?: string;
  conceptId?: KnowledgeId;
  knowledgeCtx?: LiveKnowledgeContext;
  headerRight?: ReactNode;
  className?: string;
  children: ReactNode;
}

export const Card = ({
  code,
  title,
  subtitle,
  conceptId,
  knowledgeCtx,
  headerRight,
  className = "",
  children,
}: CardProps) => {
  const learnMode = useStore((s) => s.learnMode);
  const entry = conceptId ? KNOWLEDGE_BASE[conceptId] : undefined;
  const hasHeader = Boolean(
    code || title || subtitle || headerRight || conceptId,
  );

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
          <div className="flex shrink-0 items-center gap-2">
            {headerRight}
            {conceptId && (
              <InfoBadge conceptId={conceptId} context={knowledgeCtx} />
            )}
          </div>
        </div>
      )}

      {learnMode && entry && (
        <div className="mb-3 rounded-xl border border-accent/25 bg-accent/10 px-3 py-1.5 text-[11px] leading-relaxed text-ink">
          <span className="mr-1.5 font-semibold text-accent">💡 教學提示</span>
          {entry.shortHint}
        </div>
      )}

      <div className="min-h-0 flex-1">{children}</div>
    </section>
  );
};
