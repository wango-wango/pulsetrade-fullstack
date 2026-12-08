import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { api } from "../../lib/api";
import type { DailyReport, ReportGenerator, ReportMarket } from "../../types";

function renderInline(text: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(text.slice(lastIndex, match.index));
    }
    const token = match[0];
    if (token.startsWith("**") && token.endsWith("**")) {
      nodes.push(
        <strong key={`b-${keyIdx++}`} className="font-bold text-ink">
          {token.slice(2, -2)}
        </strong>,
      );
    } else if (token.startsWith("`") && token.endsWith("`")) {
      nodes.push(
        <code
          key={`c-${keyIdx++}`}
          className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[11px] text-accent"
        >
          {token.slice(1, -1)}
        </code>,
      );
    }
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    nodes.push(text.slice(lastIndex));
  }
  return nodes;
}

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  return trimmed.split("|").map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes("|")) return false;
  const cells = splitTableRow(trimmed);
  return (
    cells.length > 0 &&
    cells.every((cell) => /^:?-{3,}:?$/.test(cell.replace(/\s+/g, "")))
  );
}

function MarkdownView({ content }: { content: string }) {
  const blocks = useMemo(() => {
    const lines = content.replace(/\r\n/g, "\n").split("\n");
    const elements: ReactNode[] = [];
    let i = 0;
    let blockKey = 0;

    while (i < lines.length) {
      const rawLine = lines[i];
      const line = rawLine.trim();

      if (!line) {
        i += 1;
        continue;
      }

      // Horizontal rule
      if (/^(?:---|\*\*\*|___)$/.test(line)) {
        elements.push(
          <hr key={`hr-${blockKey++}`} className="my-4 border-line/80" />,
        );
        i += 1;
        continue;
      }

      // Headings
      const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const text = headingMatch[2];
        if (level === 1) {
          elements.push(
            <h1
              key={`h1-${blockKey++}`}
              className="mt-2 mb-3 border-b border-line pb-2 text-lg font-extrabold text-ink"
            >
              {renderInline(text)}
            </h1>,
          );
        } else if (level === 2) {
          elements.push(
            <h2
              key={`h2-${blockKey++}`}
              className="mt-5 mb-2 flex items-center gap-2 text-sm font-bold text-accent"
            >
              <span className="inline-block h-3.5 w-1 rounded-full bg-accent" />
              <span>{renderInline(text)}</span>
            </h2>,
          );
        } else {
          elements.push(
            <h3
              key={`h3-${blockKey++}`}
              className="mt-3.5 mb-1.5 text-xs font-bold text-ink"
            >
              {renderInline(text)}
            </h3>,
          );
        }
        i += 1;
        continue;
      }

      // Blockquote
      if (line.startsWith(">")) {
        const quoteLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          quoteLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i += 1;
        }
        elements.push(
          <blockquote
            key={`bq-${blockKey++}`}
            className="my-3 rounded-r-xl border-l-2 border-accent bg-accent/10 px-3.5 py-2 text-xs leading-relaxed text-ink"
          >
            {quoteLines.map((ql, idx) => (
              <p key={idx} className={idx > 0 ? "mt-1" : ""}>
                {renderInline(ql)}
              </p>
            ))}
          </blockquote>,
        );
        continue;
      }

      // Markdown table
      if (
        line.includes("|") &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      ) {
        const headers = splitTableRow(line);
        i += 2; // skip header & separator
        const rows: string[][] = [];
        while (
          i < lines.length &&
          lines[i].trim().includes("|") &&
          lines[i].trim() !== ""
        ) {
          rows.push(splitTableRow(lines[i]));
          i += 1;
        }
        elements.push(
          <div
            key={`tbl-${blockKey++}`}
            className="my-3 overflow-x-auto rounded-xl border border-line"
          >
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-elevated/70 text-[11px] text-muted">
                <tr>
                  {headers.map((h, hIdx) => (
                    <th key={hIdx} className="px-3 py-2 font-semibold">
                      {renderInline(h)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60">
                {rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-elevated/40">
                    {headers.map((_, cIdx) => (
                      <td key={cIdx} className="tabular px-3 py-2 text-ink/95">
                        {renderInline(row[cIdx] ?? "")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>,
        );
        continue;
      }

      // Unordered list
      if (/^[-*+]\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^[-*+]\s+/, ""));
          i += 1;
        }
        elements.push(
          <ul
            key={`ul-${blockKey++}`}
            className="my-2.5 list-disc space-y-1.5 pl-5 text-xs leading-relaxed text-ink/95"
          >
            {items.map((item, idx) => (
              <li key={idx}>{renderInline(item)}</li>
            ))}
          </ul>,
        );
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(line)) {
        const items: string[] = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^\d+\.\s+/, ""));
          i += 1;
        }
        elements.push(
          <ol
            key={`ol-${blockKey++}`}
            className="my-2.5 list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-ink/95"
          >
            {items.map((item, idx) => (
              <li key={idx}>{renderInline(item)}</li>
            ))}
          </ol>,
        );
        continue;
      }

      // Paragraph (accumulate consecutive plain lines)
      const paraLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() !== "" &&
        !/^(#{1,3}\s+|[-*+]\s+|\d+\.\s+|>\s?|---|\*\*\*|___)/.test(
          lines[i].trim(),
        ) &&
        !(
          lines[i].trim().includes("|") &&
          i + 1 < lines.length &&
          isTableSeparator(lines[i + 1])
        )
      ) {
        paraLines.push(lines[i].trim());
        i += 1;
      }
      elements.push(
        <p
          key={`p-${blockKey++}`}
          className="my-2 text-xs leading-relaxed text-ink/90"
        >
          {paraLines.map((pl, idx) => (
            <Fragment key={idx}>
              {idx > 0 && <br />}
              {renderInline(pl)}
            </Fragment>
          ))}
        </p>,
      );
    }

    return elements;
  }, [content]);

  return <div className="space-y-1">{blocks}</div>;
}

function generatorBadge(gen: ReportGenerator) {
  if (gen === "GEMINI") {
    return {
      label: "Gemini AI",
      cls: "bg-accent/20 text-accent ring-1 ring-accent/30",
    };
  }
  return {
    label: "模板備援",
    cls: "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/30",
  };
}

function fmtCreatedAt(iso: string | undefined): string {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ReportsPage() {
  const [market, setMarket] = useState<ReportMarket>("TW");
  const [reports, setReports] = useState<DailyReport[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showSnapshot, setShowSnapshot] = useState(false);

  const loadReports = useCallback(async (targetMarket: ReportMarket) => {
    setLoading(true);
    setError(null);
    setShowSnapshot(false);
    try {
      const list = await api.reports(targetMarket, 30);
      setReports(list);
      setSelectedId(list[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "無法載入每日報告列表");
      setReports([]);
      setSelectedId(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReports(market);
  }, [market, loadReports]);

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const fresh = await api.generateReport(market);
      setReports((prev) => {
        const filtered = prev.filter((r) => r.id !== fresh.id);
        return [fresh, ...filtered];
      });
      setSelectedId(fresh.id);
      setShowSnapshot(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "產生最新報告失敗");
    } finally {
      setGenerating(false);
    }
  };

  const selectedReport = useMemo(
    () => reports.find((r) => r.id === selectedId) ?? reports[0] ?? null,
    [reports, selectedId],
  );

  const snapshotJson = useMemo(() => {
    if (!selectedReport || selectedReport.dataSnapshot === undefined) return "";
    try {
      return JSON.stringify(selectedReport.dataSnapshot, null, 2);
    } catch {
      return String(selectedReport.dataSnapshot);
    }
  }, [selectedReport]);

  return (
    <div className="flex flex-col gap-4">
      {/* Header & Market Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-extrabold tracking-tight text-ink">
              AI 每日總結算報告
            </h1>
            <span className="rounded-full border border-line bg-elevated px-2.5 py-0.5 text-[11px] font-medium text-muted">
              自動排程：台股 16:35 · 美股 08:00（台北時間）
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted">
            每日收盤彙整大盤指數、法人籌碼與庫存影響，自動生成結構化分析
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleGenerate()}
          disabled={generating}
          className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-accentSoft disabled:cursor-not-allowed disabled:opacity-60"
        >
          {generating ? (
            <>
              <span
                className="inline-block h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/30 border-t-white"
                aria-hidden="true"
              />
              <span>報告產生中...</span>
            </>
          ) : (
            <span>✨ 立即產生最新報告</span>
          )}
        </button>
      </div>

      {/* Market Switch Tabs */}
      <div
        className="flex flex-wrap items-center gap-2"
        role="tablist"
        aria-label="市場報告切換"
      >
        <button
          type="button"
          role="tab"
          aria-selected={market === "TW"}
          onClick={() => setMarket("TW")}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            market === "TW"
              ? "bg-accent/15 text-accent ring-1 ring-accent/40"
              : "border border-line bg-panel text-muted hover:bg-elevated hover:text-ink"
          }`}
        >
          🇹🇼 每日台股總結算報告
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={market === "US"}
          onClick={() => setMarket("US")}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            market === "US"
              ? "bg-accent/15 text-accent ring-1 ring-accent/40"
              : "border border-line bg-panel text-muted hover:bg-elevated hover:text-ink"
          }`}
        >
          🇺🇸 每日美股總結算報告
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-down/40 bg-down/10 px-4 py-2.5 text-xs text-ink"
        >
          {error}
        </div>
      )}

      {/* Two-Column Layout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_1fr]">
        {/* Left: Historical Reports List */}
        <aside className="card-surface flex flex-col overflow-hidden">
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <h2 className="text-xs font-bold text-ink">
              歷史報告（{market === "TW" ? "台股" : "美股"}）
            </h2>
            <span className="font-mono text-[11px] text-muted">
              {reports.length} 份
            </span>
          </div>

          <div className="max-h-[560px] divide-y divide-line/60 overflow-y-auto">
            {loading && (
              <div className="px-4 py-8 text-center text-xs text-muted">
                載入報告列表中...
              </div>
            )}
            {!loading && reports.length === 0 && (
              <div className="px-4 py-8 text-center text-xs text-muted">
                尚無{market === "TW" ? "台股" : "美股"}報告
              </div>
            )}
            {!loading &&
              reports.map((rep) => {
                const active = selectedReport?.id === rep.id;
                const badge = generatorBadge(rep.generatedBy);
                return (
                  <button
                    key={rep.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(rep.id);
                      setShowSnapshot(false);
                    }}
                    className={`flex w-full items-center justify-between px-4 py-3 text-left transition ${
                      active
                        ? "bg-accent/15 text-ink"
                        : "text-muted hover:bg-elevated/60 hover:text-ink"
                    }`}
                  >
                    <div>
                      <div
                        className={`tabular font-mono text-xs font-bold ${
                          active ? "text-accent" : "text-ink"
                        }`}
                      >
                        {rep.reportDate}
                      </div>
                      <div className="mt-0.5 text-[10px] text-muted">
                        {rep.market === "TW" ? "台股收盤總結" : "美股收盤總結"}
                      </div>
                    </div>
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                    >
                      {badge.label}
                    </span>
                  </button>
                );
              })}
          </div>
        </aside>

        {/* Right: Report Viewer */}
        <article className="card-surface flex min-h-[460px] flex-col p-5">
          {loading ? (
            <div className="flex flex-1 items-center justify-center text-xs text-muted">
              載入報告內容中...
            </div>
          ) : !selectedReport ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 py-12 text-center">
              <div className="text-sm font-bold text-ink">
                尚未產生{market === "TW" ? "台股" : "美股"}總結算報告
              </div>
              <p className="max-w-sm text-xs text-muted">
                點擊下方或右上角「立即產生最新報告」，系統將即時彙整最新收盤行情並呼叫
                Gemini 產生分析報告。
              </p>
              <button
                type="button"
                disabled={generating}
                onClick={() => void handleGenerate()}
                className="rounded-xl bg-accent/15 px-4 py-2 text-xs font-semibold text-accent hover:bg-accent hover:text-white disabled:opacity-50"
              >
                ✨ 立即產生最新報告
              </button>
            </div>
          ) : (
            <>
              {/* Report Meta Header */}
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="tabular font-mono text-sm font-extrabold text-ink">
                    {selectedReport.reportDate}
                  </span>
                  <span className="rounded-md bg-elevated px-2 py-0.5 text-[11px] font-semibold text-ink">
                    {selectedReport.market === "TW"
                      ? "🇹🇼 台股總結算"
                      : "🇺🇸 美股總結算"}
                  </span>
                  {(() => {
                    const badge = generatorBadge(selectedReport.generatedBy);
                    return (
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    );
                  })()}
                </div>
                <span className="tabular font-mono text-[11px] text-muted">
                  產生於 {fmtCreatedAt(selectedReport.createdAt)}
                </span>
              </div>

              {/* Rendered Markdown */}
              <div className="flex-1">
                <MarkdownView content={selectedReport.contentMd} />
              </div>

              {/* Collapsible JSON Data Snapshot */}
              {selectedReport.dataSnapshot !== undefined &&
                selectedReport.dataSnapshot !== null && (
                  <div className="mt-5 border-t border-line pt-3">
                    <button
                      type="button"
                      onClick={() => setShowSnapshot((prev) => !prev)}
                      aria-expanded={showSnapshot}
                      className="flex items-center gap-2 rounded-lg border border-line bg-elevated px-3 py-1.5 text-[11px] font-semibold text-muted transition hover:border-accent/50 hover:text-ink"
                    >
                      <span>{showSnapshot ? "▾" : "▸"}</span>
                      <span>檢視資料快照 (JSON)</span>
                    </button>
                    {showSnapshot && (
                      <pre className="mt-2 max-h-72 overflow-auto rounded-xl border border-line bg-bg p-3 font-mono text-[11px] leading-relaxed text-ink/90">
                        {snapshotJson}
                      </pre>
                    )}
                  </div>
                )}

              {/* Disclaimer */}
              <div className="mt-4 rounded-xl border border-line/70 bg-elevated/40 px-3.5 py-2 text-[11px] text-muted">
                本報告由 AI 依公開市場資料彙整，僅供參考，不構成投資建議。
              </div>
            </>
          )}
        </article>
      </div>
    </div>
  );
}
