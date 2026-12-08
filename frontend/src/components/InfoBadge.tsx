import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  KNOWLEDGE_BASE,
  type KnowledgeId,
  type LiveKnowledgeContext,
} from "../lib/knowledge";
import { useStore } from "../store/useStore";

export interface InfoBadgeProps {
  conceptId: KnowledgeId;
  context?: LiveKnowledgeContext;
  label?: string;
}

export function InfoBadge({ conceptId, context, label }: InfoBadgeProps) {
  const [open, setOpen] = useState(false);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const entry = KNOWLEDGE_BASE[conceptId];

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!entry) return null;
  const liveReading =
    context && entry.interpret ? entry.interpret(context) : null;

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        title={`學習：${entry.title}`}
        aria-label={label ?? `查看 ${entry.title} 教學說明`}
        className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-line bg-elevated text-xs font-bold text-accent transition hover:border-accent hover:bg-accent/20"
      >
        ?
      </button>

      {open &&
        typeof document !== "undefined" &&
        createPortal(
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
            onClick={() => setOpen(false)}
          >
            <div
              className="card-surface max-h-[85vh] w-full max-w-lg overflow-y-auto p-5 text-ink"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                  <span className="mb-1 inline-block rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-medium text-accent">
                    看盤知識 · {entry.category}
                  </span>
                  <h3 className="text-base font-bold text-ink">
                    {entry.title}
                  </h3>
                  <p className="text-xs text-muted">{entry.subtitle}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="關閉視窗"
                  className="rounded-lg px-2 py-1 text-sm text-muted hover:bg-elevated hover:text-ink"
                >
                  ✕
                </button>
              </div>

              {liveReading && (
                <div className="mb-4 rounded-xl border border-accent/35 bg-accent/10 px-3.5 py-2.5 text-xs leading-relaxed text-ink">
                  <div className="mb-0.5 font-semibold text-accent">
                    ⚡ 當前個股即時解讀
                  </div>
                  <div>{liveReading}</div>
                </div>
              )}

              <div className="space-y-3.5 text-xs leading-relaxed">
                <div>
                  <div className="mb-1 font-semibold text-ink">這是什麼？</div>
                  <p className="text-muted">{entry.whatIsIt}</p>
                </div>

                <div>
                  <div className="mb-1 font-semibold text-ink">怎麼判讀？</div>
                  <ul className="space-y-1 text-muted">
                    {entry.howToRead.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <span className="mt-0.5 text-accent">•</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-3">
                  <div className="mb-1 font-semibold text-amber-400">
                    ⚠ 新手常見誤區
                  </div>
                  <ul className="space-y-1 text-muted">
                    {entry.pitfalls.map((item) => (
                      <li key={item} className="flex items-start gap-2">
                        <span className="mt-0.5 text-amber-400">!</span>
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-line pt-3">
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setActiveTab("academy");
                  }}
                  className="text-xs font-medium text-accent hover:underline"
                >
                  前往「看盤知識庫」閱讀更多 →
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-lg bg-accent px-3.5 py-1.5 text-xs font-medium text-white hover:bg-accentSoft"
                >
                  我懂了
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
