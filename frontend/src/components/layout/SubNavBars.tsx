import { useMemo } from "react";
import { dirClass, fmtChange, fmtPct, fmtPrice } from "../../lib/format";
import { useQuote, useStore } from "../../store/useStore";
import type { ActiveTab } from "../../types";
import { Button } from "../ui";

export const MARKET_SUB_TABS: {
  id: ActiveTab;
  label: string;
  icon: string;
  badge?: string;
}[] = [
  { id: "market", label: "大盤指數", icon: "◉" },
  { id: "news", label: "最新消息", icon: "📰", badge: "AI" },
  { id: "reports", label: "AI 盤後分析", icon: "✦" },
  { id: "warroom", label: "即時戰情", icon: "⚔", badge: "LIVE" },
  { id: "weights", label: "權值股監控", icon: "⊞" },
  { id: "flows", label: "資金流向輪動", icon: "◎" },
];

export const STOCK_SUB_TABS: {
  id: ActiveTab;
  label: string;
  icon: string;
}[] = [
  { id: "live", label: "即時看盤", icon: "◷" },
  { id: "overview", label: "AI 總覽", icon: "◈" },
  { id: "workbench", label: "K線工作台", icon: "▤" },
  { id: "momentum", label: "主力動能", icon: "⚡" },
  { id: "fundamentals", label: "基本面", icon: "◫" },
  { id: "valuation", label: "財報估值", icon: "◎" },
  { id: "chips", label: "籌碼風險", icon: "❖" },
];

const RETURN_TAB_LABELS: Partial<Record<ActiveTab, string>> = {
  portfolio: "庫存股",
  watchlist: "自選股",
  market: "大盤",
  news: "大盤",
  reports: "大盤",
  warroom: "大盤",
  weights: "大盤",
  flows: "大盤",
  academy: "知識庫",
};

export const MarketSubNav = () => {
  const activeTab = useStore((s) => s.activeTab);
  const setActiveTab = useStore((s) => s.setActiveTab);

  return (
    <div
      role="tablist"
      aria-label="大盤功能子選單"
      className="card-surface flex flex-wrap items-center gap-1.5 px-3 py-2"
    >
      {MARKET_SUB_TABS.map((t) => {
        const active = activeTab === t.id;
        return (
          <Button
            key={t.id}
            role="tab"
            variant="ghost"
            size="sm"
            active={active}
            aria-selected={active}
            onClick={() => setActiveTab(t.id)}
          >
            <span>{t.icon}</span>
            <span>{t.label}</span>
            {t.badge && (
              <span
                className={`rounded px-1 py-0.5 font-mono text-[9px] ${
                  active ? "bg-white/20 text-white" : "bg-elevated text-muted"
                }`}
              >
                {t.badge}
              </span>
            )}
          </Button>
        );
      })}
    </div>
  );
};

export const StockDetailSubNav = () => {
  const activeTab = useStore((s) => s.activeTab);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const returnTab = useStore((s) => s.returnTab);
  const selected = useStore((s) => s.selected);
  const stocks = useStore((s) => s.stocks);
  const quote = useQuote(selected);

  const stock = useMemo(
    () => stocks.find((s) => s.symbol === selected),
    [stocks, selected],
  );
  const returnLabel = RETURN_TAB_LABELS[returnTab] ?? "大盤";

  return (
    <div className="card-surface flex flex-col gap-2.5 px-3.5 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            variant="secondary"
            size="xs"
            onClick={() => setActiveTab(returnTab)}
          >
            <span>←</span>
            <span>返回{returnLabel}</span>
          </Button>

          <div className="flex items-baseline gap-2">
            <span className="font-mono text-sm font-extrabold text-ink">
              {selected}
            </span>
            {stock?.name && (
              <span className="text-sm font-bold text-ink">{stock.name}</span>
            )}
          </div>

          {quote && (
            <div className="flex items-baseline gap-1.5">
              <span
                className={`tabular font-mono text-sm font-extrabold ${dirClass(quote.change)}`}
              >
                {fmtPrice(quote.price)}
              </span>
              <span
                className={`tabular font-mono text-xs font-semibold ${dirClass(quote.change)}`}
              >
                {fmtChange(quote.change)} ({fmtPct(quote.changePercent)})
              </span>
            </div>
          )}
        </div>
      </div>

      <div
        role="tablist"
        aria-label="個股分析子選單"
        className="flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2"
      >
        {STOCK_SUB_TABS.map((t) => {
          const active = activeTab === t.id;
          return (
            <Button
              key={t.id}
              role="tab"
              variant="ghost"
              size="sm"
              active={active}
              aria-selected={active}
              onClick={() => setActiveTab(t.id)}
            >
              <span>{t.icon}</span>
              <span>{t.label}</span>
            </Button>
          );
        })}
      </div>
    </div>
  );
};
