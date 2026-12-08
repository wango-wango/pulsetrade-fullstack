import { dirClass, fmtPct, fmtPrice } from "../lib/format";
import { useStore } from "../store/useStore";
import type { ConnectionStatus } from "../types";

const STATUS: Record<ConnectionStatus, { label: string; cls: string }> = {
  connected: { label: "即時連線", cls: "bg-emerald-400" },
  connecting: { label: "連線中…", cls: "bg-yellow-400 animate-pulse" },
  disconnected: { label: "重新連線中…", cls: "bg-red-400 animate-pulse" },
};

export function Header() {
  const overview = useStore((s) => s.overview);
  const marketsOverview = useStore((s) => s.marketsOverview);
  const status = useStore((s) => s.status);
  const colorMode = useStore((s) => s.colorMode);
  const toggleColorMode = useStore((s) => s.toggleColorMode);
  const setActiveTab = useStore((s) => s.setActiveTab);

  const st = STATUS[status];
  const twIndices = marketsOverview?.tw?.slice(0, 2) ?? [];

  const total =
    (overview?.advancers ?? 0) +
    (overview?.decliners ?? 0) +
    (overview?.unchanged ?? 0);
  const advPct = total ? ((overview?.advancers ?? 0) / total) * 100 : 50;

  return (
    <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-line bg-panel px-4">
      <div className="flex items-center gap-2.5">
        <button
          type="button"
          onClick={() => setActiveTab("watchlist")}
          className="flex items-center gap-2 text-base font-semibold tracking-tight hover:opacity-90"
        >
          <span className="text-up">◆</span>
          <span>PulseTrade</span>
        </button>
        <span className="hidden rounded bg-white/5 px-1.5 py-0.5 text-[11px] text-muted sm:inline">
          籌碼 K 線
        </span>
      </div>

      {/* Center market strip: TW indices if loaded, else legacy advancers/decliners */}
      <div className="hidden min-w-0 items-center gap-5 text-xs md:flex">
        {twIndices.length > 0 ? (
          twIndices.map((idx) => (
            <button
              key={idx.symbol}
              type="button"
              onClick={() => setActiveTab("market")}
              className="flex items-center gap-2 rounded px-2 py-1 hover:bg-white/5"
            >
              <span className="text-muted">{idx.name}</span>
              <span className="tabular font-mono font-medium">
                {fmtPrice(idx.price, 2)}
              </span>
              <span className={`tabular font-mono ${dirClass(idx.change)}`}>
                {fmtPct(idx.changePercent)}
              </span>
            </button>
          ))
        ) : (
          <div className="flex items-center gap-3 text-sm">
            <span className="text-muted">市場概況</span>
            <span className="tabular text-up">
              ▲ {overview?.advancers ?? "-"}
            </span>
            <div className="flex h-1.5 w-28 overflow-hidden rounded bg-down">
              <div className="bg-up" style={{ width: `${advPct}%` }} />
            </div>
            <span className="tabular text-down">
              ▼ {overview?.decliners ?? "-"}
            </span>
          </div>
        )}
      </div>

      {/* Right controls: color convention toggle + WS status */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={toggleColorMode}
          title="切換漲跌配色（台股紅漲綠跌 / 美股綠漲紅跌）"
          className="flex items-center gap-1.5 rounded border border-line bg-bg px-2.5 py-1 text-xs font-medium text-slate-200 transition hover:border-slate-500"
        >
          <span className="inline-flex items-center gap-0.5">
            <span className="h-2 w-2 rounded-full bg-up" />
            <span className="h-2 w-2 rounded-full bg-down" />
          </span>
          <span>{colorMode === "tw" ? "台股紅漲" : "美股綠漲"}</span>
        </button>

        <div className="flex items-center gap-1.5 text-xs text-muted">
          <span className={`h-2 w-2 rounded-full ${st.cls}`} />
          <span className="hidden sm:inline">{st.label}</span>
        </div>
      </div>
    </header>
  );
}
