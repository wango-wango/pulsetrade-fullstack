import { useStore } from "../store/useStore";
import type { ActiveTab } from "../types";

const NAV_ITEMS: { id: ActiveTab; label: string; icon: string }[] = [
  { id: "portfolio", label: "庫存股", icon: "◫" },
  { id: "watchlist", label: "自選股", icon: "★" },
  { id: "market", label: "大盤", icon: "◔" },
  { id: "overview", label: "總覽", icon: "◈" },
  { id: "reports", label: "報告", icon: "▤" },
];

export function BottomNav() {
  const activeTab = useStore((s) => s.activeTab);
  const setActiveTab = useStore((s) => s.setActiveTab);

  return (
    <footer className="shrink-0 border-t border-line bg-panel">
      <nav
        aria-label="主導覽"
        className="mx-auto flex max-w-2xl items-center justify-around px-2 py-1.5"
      >
        {NAV_ITEMS.map((item) => {
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              aria-current={active ? "page" : undefined}
              className={`flex min-w-[60px] flex-col items-center gap-0.5 rounded px-3 py-1 text-xs transition ${
                active
                  ? "bg-up/15 font-semibold text-up"
                  : "text-muted hover:bg-white/5 hover:text-slate-200"
              }`}
            >
              <span className="text-base leading-none">{item.icon}</span>
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
      <div className="border-t border-line/60 px-4 py-1 text-center text-[10px] text-muted/80">
        資料來源：TWSE、TPEx、FinMind、Twelve Data，僅供參考，不構成投資建議
      </div>
    </footer>
  );
}
