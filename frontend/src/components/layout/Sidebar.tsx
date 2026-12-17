import { useMemo } from "react";
import { useStore } from "../../store/useStore";
import type { ActiveTab } from "../../types";

const MARKET_TABS: Set<ActiveTab> = new Set([
  "market",
  "news",
  "reports",
  "warroom",
  "weights",
  "flows",
]);

const STOCK_DETAIL_TABS: Set<ActiveTab> = new Set([
  "live",
  "overview",
  "workbench",
  "momentum",
  "fundamentals",
  "valuation",
  "chips",
]);

interface MainNavItem {
  id: ActiveTab;
  label: string;
  desc: string;
  icon: string;
  match: (tab: ActiveTab) => boolean;
}

const MAIN_NAV: MainNavItem[] = [
  {
    id: "market",
    label: "大盤",
    desc: "指數・AI 分析・戰情",
    icon: "◉",
    match: (tab) => MARKET_TABS.has(tab),
  },
  {
    id: "portfolio",
    label: "庫存股",
    desc: "持股損益・健檢動態",
    icon: "◧",
    match: (tab) => tab === "portfolio",
  },
  {
    id: "watchlist",
    label: "自選股",
    desc: "自選清單・即時報價",
    icon: "★",
    match: (tab) => tab === "watchlist",
  },
  {
    id: "academy",
    label: "看盤知識庫",
    desc: "指標與籌碼教學",
    icon: "🎓",
    match: (tab) => tab === "academy",
  },
];

export interface SidebarProps {
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({ mobileOpen, onCloseMobile }: SidebarProps) {
  const activeTab = useStore((s) => s.activeTab);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const selected = useStore((s) => s.selected);
  const stocks = useStore((s) => s.stocks);
  const colorMode = useStore((s) => s.colorMode);
  const toggleColorMode = useStore((s) => s.toggleColorMode);
  const learnMode = useStore((s) => s.learnMode);
  const toggleLearnMode = useStore((s) => s.toggleLearnMode);

  const inStockDetail = STOCK_DETAIL_TABS.has(activeTab);
  const selectedStock = useMemo(
    () => stocks.find((s) => s.symbol === selected),
    [stocks, selected],
  );

  const handleNav = (id: ActiveTab) => {
    setActiveTab(id);
    onCloseMobile();
  };

  const content = (
    <div className="flex h-full w-[220px] flex-col border-r border-line bg-sidebar">
      {/* Brand header */}
      <div className="flex items-center justify-between border-b border-line px-4 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-accent to-accentSoft text-sm font-black text-white shadow-md">
            PT
          </div>
          <div>
            <div className="text-sm font-extrabold tracking-tight text-ink">
              PulseTrade AI
            </div>
            <div className="text-[10px] font-semibold tracking-wider text-accent">
              全球即時看盤台 · 台股・美股
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="關閉側邊欄"
          className="rounded-lg p-1 text-muted hover:bg-elevated lg:hidden"
        >
          ✕
        </button>
      </div>

      {/* Main 4 categories */}
      <nav
        aria-label="主導覽選單"
        className="min-h-0 flex-1 space-y-2 overflow-y-auto px-3 py-4"
      >
        <div className="mb-1.5 px-2.5 text-[10px] font-semibold tracking-wider text-muted">
          主要功能
        </div>
        <ul className="space-y-1.5">
          {MAIN_NAV.map((item) => {
            const active = item.match(activeTab);
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => handleNav(item.id)}
                  aria-current={active ? "page" : undefined}
                  className={`flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                    active
                      ? "bg-accent/15 text-accent shadow-sm ring-1 ring-accent/30"
                      : "text-muted hover:bg-elevated hover:text-ink"
                  }`}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-elevated/80 text-sm leading-none">
                    {item.icon}
                  </span>
                  <div className="min-w-0">
                    <div
                      className={`text-xs font-bold ${
                        active ? "text-accent" : "text-ink"
                      }`}
                    >
                      {item.label}
                    </div>
                    <div className="truncate text-[10px] text-muted">
                      {item.desc}
                    </div>
                  </div>
                </button>
              </li>
            );
          })}
        </ul>

        {/* Contextual indicator only when inspecting a single stock */}
        {inStockDetail && (
          <div className="mt-4 rounded-xl border border-accent/30 bg-accent/10 p-3">
            <div className="text-[10px] font-semibold tracking-wider text-accent">
              目前檢視個股
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="font-mono text-xs font-bold text-ink">
                {selected}
              </span>
              <span className="truncate text-xs text-muted">
                {selectedStock?.name ?? ""}
              </span>
            </div>
            <div className="mt-1.5 text-[10px] text-muted">
              上方頁籤可切換即時、K線、基本面與籌碼
            </div>
          </div>
        )}
      </nav>

      {/* Bottom utilities */}
      <div className="space-y-2 border-t border-line p-3">
        <button
          type="button"
          onClick={toggleColorMode}
          className="flex w-full items-center justify-between rounded-xl border border-line bg-elevated px-3 py-2 text-xs font-medium text-ink transition hover:border-accent/50"
        >
          <span>切換配色</span>
          <span
            className={`rounded-md px-1.5 py-0.5 text-[10px] font-semibold ${
              colorMode === "tw"
                ? "bg-up/20 text-up"
                : "bg-accent/20 text-accent"
            }`}
          >
            {colorMode === "tw" ? "紅漲綠跌" : "綠漲紅跌"}
          </span>
        </button>

        <button
          type="button"
          onClick={toggleLearnMode}
          className={`flex w-full items-center justify-between rounded-xl border px-3 py-2 text-xs font-medium transition ${
            learnMode
              ? "border-accent bg-accent/15 text-accent"
              : "border-line bg-elevated text-ink hover:border-accent/50"
          }`}
        >
          <span>🎓 教學模式</span>
          <span
            className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold ${
              learnMode ? "bg-accent text-white" : "bg-panel text-muted"
            }`}
          >
            {learnMode ? "ON" : "OFF"}
          </span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop fixed 220px sidebar */}
      <aside className="hidden h-full shrink-0 lg:block">{content}</aside>

      {/* Mobile collapsible drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 flex bg-black/60 backdrop-blur-sm lg:hidden"
          onClick={onCloseMobile}
        >
          <div onClick={(e) => e.stopPropagation()} className="h-full">
            {content}
          </div>
        </div>
      )}
    </>
  );
}
