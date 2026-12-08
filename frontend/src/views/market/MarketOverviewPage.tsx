import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import {
  dirClass,
  fmtChange,
  fmtPct,
  fmtPrice,
  fmtTime,
  sourceBadge,
} from "../../lib/format";
import { useStore } from "../../store/useStore";
import type { MarketIndex, MarketRegion } from "../../types";
import { ChartPanel } from "../../components/ChartPanel";

const REGION_TABS: { id: MarketRegion; label: string }[] = [
  { id: "tw", label: "台灣指數" },
  { id: "us", label: "美股行情" },
  { id: "intl", label: "國際股市" },
];

export function MarketOverviewPage() {
  const marketsOverview = useStore((s) => s.marketsOverview);
  const setMarketsOverview = useStore((s) => s.setMarketsOverview);
  const [region, setRegion] = useState<MarketRegion>("tw");
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (marketsOverview) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    api
      .marketsOverview()
      .then((data) => {
        if (!cancelled) setMarketsOverview(data);
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "無法載入大盤資料");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [marketsOverview, setMarketsOverview]);

  const indices: MarketIndex[] = useMemo(() => {
    if (!marketsOverview) return [];
    return marketsOverview[region] ?? [];
  }, [marketsOverview, region]);

  const selectedIndex = useMemo(() => {
    if (!indices.length) return null;
    return indices.find((i) => i.symbol === selectedSymbol) ?? indices[0];
  }, [indices, selectedSymbol]);

  return (
    <div className="card-surface flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Sub-tabs: 台灣指數 / 美股行情 / 國際股市 */}
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          {REGION_TABS.map((t) => {
            const active = region === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  setRegion(t.id);
                  setSelectedSymbol(null);
                }}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                  active
                    ? "bg-accent text-white"
                    : "text-muted hover:bg-elevated hover:text-ink"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        {marketsOverview?.timestamp && (
          <span className="tabular text-xs text-muted">
            更新時間 {fmtTime(marketsOverview.timestamp)}
          </span>
        )}
      </div>

      {/* Main scrollable content: cards + historical K-line chart */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {loading && indices.length === 0 && (
          <div className="py-8 text-center text-sm text-muted">
            載入大盤指數中…
          </div>
        )}
        {error && (
          <div className="rounded border border-down/40 bg-down/10 px-3 py-2 text-xs text-down">
            {error}
          </div>
        )}

        {indices.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {indices.map((idx) => {
              const isSelected = selectedIndex?.symbol === idx.symbol;
              const src = sourceBadge(idx.source, idx.stale);
              return (
                <button
                  key={idx.symbol}
                  type="button"
                  onClick={() => setSelectedSymbol(idx.symbol)}
                  className={`flex flex-col rounded-2xl border p-3.5 text-left transition ${
                    isSelected
                      ? "border-accent bg-accent/10 shadow-sm"
                      : "border-line bg-elevated/50 hover:border-accent/50 hover:bg-elevated"
                  }`}
                >
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold">
                        {idx.name}
                      </div>
                      <div className="font-mono text-[11px] text-muted">
                        {idx.symbol}
                      </div>
                    </div>
                    {src && (
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] ${src.cls}`}
                      >
                        {src.label}
                      </span>
                    )}
                  </div>

                  <div
                    className={`tabular font-mono text-xl font-bold ${dirClass(idx.change)}`}
                  >
                    {fmtPrice(idx.price, 2)}
                  </div>

                  <div className="mt-1 flex items-center justify-between text-xs">
                    <span
                      className={`tabular font-mono ${dirClass(idx.change)}`}
                    >
                      {fmtChange(idx.change, 2)} ({fmtPct(idx.changePercent)})
                    </span>
                    <span className="tabular text-[11px] text-muted">
                      {fmtTime(idx.timestamp)}
                    </span>
                  </div>

                  <div className="mt-2 flex justify-between border-t border-line/60 pt-1.5 text-[11px] text-muted">
                    <span>高 {fmtPrice(idx.high, 2)}</span>
                    <span>低 {fmtPrice(idx.low, 2)}</span>
                    <span>昨 {fmtPrice(idx.prevClose, 2)}</span>
                  </div>
                </button>
              );
            })}
          </div>
        )}

        {!loading && !error && indices.length === 0 && (
          <div className="py-8 text-center text-sm text-muted">
            尚無此區域的指數資料
          </div>
        )}

        {/* Selected Index Historical K-line Chart */}
        {selectedIndex && (
          <div className="flex min-h-[340px] flex-1 flex-col overflow-hidden rounded-lg border border-line bg-panel">
            <ChartPanel
              symbolOverride={selectedIndex.symbol}
              titleOverride={selectedIndex.name}
              priceScaleOverride={2}
              quoteOverride={{
                price: selectedIndex.price,
                change: selectedIndex.change,
                changePercent: selectedIndex.changePercent,
                source: selectedIndex.source,
                stale: selectedIndex.stale,
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
