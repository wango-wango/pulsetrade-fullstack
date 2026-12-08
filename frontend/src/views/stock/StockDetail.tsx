import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import {
  dirClass,
  fmtChange,
  fmtCompact,
  fmtPct,
  fmtPrice,
  fmtTime,
  marketBadge,
  sourceBadge,
} from "../../lib/format";
import { quoteBuffer } from "../../lib/quoteBuffer";
import { useQuote, useStore } from "../../store/useStore";
import { ChartPanel } from "../../components/ChartPanel";
import { KeyMetrics } from "../../components/KeyMetrics";
import { OrderBook } from "../../components/OrderBook";

type DetailTab = "realtime" | "institutional" | "holders";

const DETAIL_TABS: { id: DetailTab; label: string }[] = [
  { id: "realtime", label: "即時 & K線" },
  { id: "institutional", label: "法人" },
  { id: "holders", label: "大戶" },
];

export function StockDetail() {
  const symbol = useStore((s) => s.selected);
  const stock = useStore((s) => s.stocks.find((x) => x.symbol === symbol));
  const quote = useQuote(symbol);
  const [subTab, setSubTab] = useState<DetailTab>("realtime");

  const scale = stock?.priceScale ?? 2;
  const mkt = marketBadge(stock?.market);
  const src = sourceBadge(quote?.source, quote?.stale);

  // Fetch on-demand quote whenever selected symbol changes and quote isn't cached yet
  useEffect(() => {
    if (!symbol) return;
    if (!useStore.getState().quotes[symbol]) {
      api
        .quote(symbol)
        .then((q) => quoteBuffer.push(q, { resetSeq: true }))
        .catch(() => undefined);
    }
  }, [symbol]);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-panel">
      {/* Stock Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-baseline gap-2">
            <h1 className="text-lg font-bold">{symbol}</h1>
            <span className="text-sm text-muted">{stock?.name ?? ""}</span>
          </div>
          {mkt && (
            <span className={`rounded px-1.5 py-0.5 text-[11px] ${mkt.cls}`}>
              {mkt.label}
            </span>
          )}
          {src && (
            <span className={`rounded px-1.5 py-0.5 text-[11px] ${src.cls}`}>
              {src.label}
            </span>
          )}
          {quote?.timestamp && (
            <span className="tabular text-[11px] text-muted">
              {fmtTime(quote.timestamp)}
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-baseline gap-3">
          <span
            className={`tabular font-mono text-2xl font-semibold ${dirClass(quote?.change)}`}
          >
            {fmtPrice(quote?.price, scale)}
          </span>
          <span
            className={`tabular font-mono text-sm ${dirClass(quote?.change)}`}
          >
            {quote ? fmtChange(quote.change, scale) : "--"}{" "}
            {fmtPct(quote?.changePercent)}
          </span>
          <span className="tabular text-xs text-muted">
            量 {fmtCompact(quote?.volume)}
          </span>
        </div>
      </div>

      {/* Sub-tabs: 即時 & K線 / 法人 / 大戶 */}
      <div className="flex items-center gap-1 border-b border-line px-4 py-1.5">
        {DETAIL_TABS.map((t) => {
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`rounded px-3 py-1 text-xs font-medium transition ${
                active
                  ? "bg-up/20 text-up"
                  : "text-muted hover:bg-white/5 hover:text-slate-200"
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Tab Content */}
      {subTab === "realtime" && (
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-px bg-line xl:grid-cols-[1fr_280px]">
          <div className="flex min-h-0 flex-col bg-panel">
            <ChartPanel hideHeader />
          </div>
          <aside className="flex min-h-0 flex-col gap-px bg-line">
            <KeyMetrics />
            <OrderBook />
          </aside>
        </div>
      )}

      {subTab === "institutional" && (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="max-w-md rounded-lg border border-line bg-bg p-6 text-center">
            <div className="mb-2 inline-block rounded bg-up/15 px-2.5 py-0.5 text-xs font-medium text-up">
              Phase 4C 即將推出
            </div>
            <h2 className="mb-2 text-base font-semibold">
              三大法人每日買賣超（{symbol}）
            </h2>
            <p className="text-xs leading-relaxed text-muted">
              將於 Phase 4C 整合 FinMind 與 TWSE T86 / TPEx
              資料，提供外資、投信、自營商每日買賣超明細與 K 線法人柱狀副圖。
            </p>
          </div>
        </div>
      )}

      {subTab === "holders" && (
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="max-w-md rounded-lg border border-line bg-bg p-6 text-center">
            <div className="mb-2 inline-block rounded bg-up/15 px-2.5 py-0.5 text-xs font-medium text-up">
              Phase 4C 即將推出
            </div>
            <h2 className="mb-2 text-base font-semibold">
              集保大戶持股比例（{symbol}）
            </h2>
            <p className="text-xs leading-relaxed text-muted">
              將於 Phase 4C 整合集保股權分散表每週資料，追蹤 400
              張以上大戶持股比例週走勢與散戶籌碼變化。
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
