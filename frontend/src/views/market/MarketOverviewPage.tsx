import { useEffect, useMemo, useState } from "react";
import { api } from "../../api";
import { ChartPanel } from "../../components/ChartPanel";
import { Badge, Button } from "../../components/ui";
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

const REGION_TABS: { id: MarketRegion; label: string }[] = [
  { id: "tw", label: "台灣指數" },
  { id: "us", label: "美股行情" },
  { id: "intl", label: "國際股市" },
];

const trendArrow = (change: number | undefined): string => {
  if (change === undefined || Number.isNaN(change) || change === 0) return "";
  return change > 0 ? "▲" : "▼";
};

export const MarketOverviewPage = () => {
  const marketsOverview = useStore((s) => s.marketsOverview);
  const setMarketsOverview = useStore((s) => s.setMarketsOverview);
  const [region, setRegion] = useState<MarketRegion>("tw");
  const [selectedSymbol, setSelectedSymbol] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (marketsOverview) return;
    let cancelled = false;

    const loadOverview = async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await api.marketsOverview();
        if (!cancelled) setMarketsOverview(data);
      } catch (e: unknown) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : "無法載入大盤資料");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    void loadOverview();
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

  const staleIndices = useMemo(
    () =>
      indices.filter(
        (idx) =>
          Boolean(idx.stale) || idx.source === "CACHE" || idx.source === "DB",
      ),
    [indices],
  );

  return (
    <div className="card-surface flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Sub-tabs: 台灣指數 / 美股行情 / 國際股市 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-1.5">
          {REGION_TABS.map((t) => {
            const active = region === t.id;
            return (
              <Button
                key={t.id}
                variant="ghost"
                size="sm"
                active={active}
                onClick={() => {
                  setRegion(t.id);
                  setSelectedSymbol(null);
                }}
              >
                {t.label}
              </Button>
            );
          })}
        </div>
        {marketsOverview?.timestamp && (
          <span className="tabular text-xs text-muted">
            資料時間 {fmtTime(marketsOverview.timestamp)}
          </span>
        )}
      </div>

      {/* Main scrollable content: cards + historical K-line chart */}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
        {staleIndices.length > 0 && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200"
          >
            <span>
              ⚠ 目前有 {staleIndices.length} 項指數為延遲／快取降級資料（
              {staleIndices.map((i) => i.name).join("、")}）
            </span>
            {marketsOverview?.timestamp && (
              <span className="tabular font-mono text-[11px] text-amber-300/90">
                最後更新 {fmtTime(marketsOverview.timestamp)}
              </span>
            )}
          </div>
        )}

        {loading && indices.length === 0 && (
          <div className="py-8 text-center text-sm text-muted">
            載入大盤指數中…
          </div>
        )}
        {error && (
          <div
            role="alert"
            className="rounded border border-down/40 bg-down/10 px-3 py-2 text-xs text-down"
          >
            {error}
          </div>
        )}

        {indices.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {indices.map((idx) => {
              const isSelected = selectedIndex?.symbol === idx.symbol;
              const src = sourceBadge(idx.source, idx.stale);
              const arrow = trendArrow(idx.change);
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
                    <div className="flex shrink-0 items-center gap-1">
                      {src && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] ${src.cls}`}
                        >
                          {src.label}
                        </span>
                      )}
                      {idx.stale && !src?.label.includes("延遲") && (
                        <Badge variant="warn">延遲</Badge>
                      )}
                    </div>
                  </div>

                  <div
                    className={`tabular font-mono text-xl font-bold ${dirClass(idx.change)}`}
                  >
                    {fmtPrice(idx.price, 2)}
                  </div>

                  <div className="mt-1 flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`tabular inline-flex items-center gap-0.5 font-mono font-semibold ${dirClass(idx.change)}`}
                    >
                      {arrow && <span aria-hidden="true">{arrow}</span>}
                      <span>
                        {fmtChange(idx.change, 2)} ({fmtPct(idx.changePercent)})
                      </span>
                    </span>
                    <span className="tabular text-[11px] text-muted">
                      資料時間 {fmtTime(idx.timestamp)}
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
};
