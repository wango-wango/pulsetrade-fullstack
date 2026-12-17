import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../../lib/api";
import {
  downloadOfflineHtmlReport,
  downloadStockCsv,
} from "../../lib/exportReport";
import { marketBadge } from "../../lib/format";
import { computeRadarScores } from "../../lib/indicators";
import { quoteBuffer } from "../../lib/quoteBuffer";
import { useQuote, useStockAnalytics, useStore } from "../../store/useStore";
import type { Stock } from "../../types";
import { AdminLoginModal } from "../AdminLoginModal";

export interface TopBarProps {
  onOpenMobileMenu: () => void;
}

export function TopBar({ onOpenMobileMenu }: TopBarProps) {
  const selected = useStore((s) => s.selected);
  const select = useStore((s) => s.select);
  const stocks = useStore((s) => s.stocks);
  const mergeStocks = useStore((s) => s.mergeStocks);
  const status = useStore((s) => s.status);
  const theme = useStore((s) => s.theme);
  const toggleTheme = useStore((s) => s.toggleTheme);
  const learnMode = useStore((s) => s.learnMode);
  const toggleLearnMode = useStore((s) => s.toggleLearnMode);
  const activeTab = useStore((s) => s.activeTab);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const authRole = useStore((s) => s.authRole);
  const feedStatus = useStore((s) => s.feedStatus);

  const quote = useQuote(selected);
  const analytics = useStockAnalytics(selected);
  const currentStock = useMemo(
    () => stocks.find((s) => s.symbol === selected),
    [stocks, selected],
  );

  const [query, setQuery] = useState(selected);
  const [focused, setFocused] = useState(false);
  const [results, setResults] = useState<Stock[]>([]);
  const [searching, setSearching] = useState(false);
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQuery(selected);
  }, [selected]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setFocused(false);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  useEffect(() => {
    if (!focused) return;
    const trimmed = query.trim().replace(/\.TWO?$/i, "");
    if (!trimmed) {
      setResults(stocks.slice(0, 12));
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      api
        .stocks({ q: trimmed, limit: 20 })
        .then((res) => {
          if (cancelled) return;
          setResults(res);
          mergeStocks(res);
        })
        .catch(() => {
          if (cancelled) return;
          const lower = trimmed.toLowerCase();
          setResults(
            stocks
              .filter(
                (s) =>
                  s.symbol.toLowerCase().includes(lower) ||
                  s.name.toLowerCase().includes(lower),
              )
              .slice(0, 15),
          );
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, focused, stocks, mergeStocks]);

  const switchStock = (sym: string) => {
    let clean = sym.trim().toUpperCase();
    if (!clean) return;
    // 若使用者只輸入純數字/台股代號（如 2330 或 0050），自動對應後端 .TW / .TWO
    if (/^\d{4,6}[A-Z]?$/.test(clean)) {
      const matched = stocks.find(
        (s) => s.symbol === `${clean}.TW` || s.symbol === `${clean}.TWO`,
      );
      clean = matched ? matched.symbol : `${clean}.TW`;
    }
    select(clean);
    setQuery(clean);
    setFocused(false);
    if (!useStore.getState().quotes[clean]) {
      api
        .quote(clean)
        .then((q) => quoteBuffer.push(q, { resetSeq: true }))
        .catch(() => undefined);
    }
    if (
      activeTab === "watchlist" ||
      activeTab === "market" ||
      activeTab === "news" ||
      activeTab === "warroom" ||
      activeTab === "weights" ||
      activeTab === "flows" ||
      activeTab === "academy" ||
      activeTab === "portfolio" ||
      activeTab === "reports"
    ) {
      setActiveTab("overview");
    }
  };

  const handleAnalyzeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (results.length > 0 && query.trim().toUpperCase() !== selected) {
      switchStock(results[0].symbol);
    } else {
      switchStock(query);
    }
  };

  const handleExportCsv = () => {
    downloadStockCsv(
      selected,
      analytics?.candles ?? [],
      analytics?.institutional?.flows ?? [],
    );
  };

  const handleExportHtml = () => {
    const candles = analytics?.candles ?? [];
    const flows = analytics?.institutional?.flows ?? [];
    const radar = computeRadarScores(candles, flows);
    downloadOfflineHtmlReport({
      symbol: selected,
      name: currentStock?.name ?? "",
      quote,
      candles,
      flows,
      radar,
    });
  };

  const isTwMarket =
    currentStock?.market === "TWSE" ||
    currentStock?.market === "TPEX" ||
    /^\d{4}/.test(selected);

  const quoteSourceLabel =
    quote?.source === "FUBON_NEO"
      ? "富邦 Neo 即時"
      : quote?.source === "LIVE"
        ? isTwMarket
          ? "TWSE/TPEx 即時"
          : "美股即時"
        : quote?.source === "CLOSE"
          ? isTwMarket
            ? "TWSE/TPEx 收盤"
            : "美股收盤"
          : quote?.source === "CACHE"
            ? isTwMarket
              ? "TWSE/TPEx 快取"
              : "美股快取"
            : isTwMarket
              ? "TWSE/TPEx"
              : "TwelveData";

  const instSourceLabel = analytics?.institutional?.source
    ? analytics.institutional.source
    : "FinMind";

  const isAdmin = authRole === "ROLE_ADMIN";
  const isVipLive = isAdmin && feedStatus?.activeSource === "FUBON_NEO";
  const isVipFallback = isAdmin && !isVipLive;

  const feedPillClass = isVipLive
    ? "border-emerald-400/50 bg-gradient-to-r from-emerald-500/15 to-indigo-500/20 text-emerald-300 shadow-[0_0_12px_rgba(16,185,129,0.28)] hover:border-emerald-400"
    : isVipFallback
      ? "border-amber-400/50 bg-amber-500/15 text-amber-300 hover:border-amber-400"
      : "border-slate-500/40 bg-elevated text-muted hover:border-accent/60 hover:text-ink";

  const feedDotClass = isVipLive
    ? "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]"
    : isVipFallback
      ? "bg-amber-400"
      : status === "connected"
        ? "bg-slate-400"
        : status === "connecting"
          ? "bg-amber-400"
          : "bg-rose-400";

  const feedPillLabel = isVipLive
    ? "VIP 即時 · 富邦 Neo"
    : isVipFallback
      ? "VIP 降級 · 公開行情（Sidecar 離線）"
      : "公開行情（訪客）· 點擊登入 VIP";

  return (
    <header className="no-print border-b border-line bg-sidebar/90 px-4 py-3 backdrop-blur-md">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Left: mobile menu + title + stock switcher */}
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            aria-label="開啟選單"
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-line bg-elevated text-ink hover:border-accent lg:hidden"
          >
            ☰
          </button>

          <div className="flex items-center gap-2">
            <h1 className="text-base font-extrabold tracking-tight text-ink sm:text-lg">
              全球即時看盤台
            </h1>
            <span className="hidden rounded-md border border-line bg-elevated px-1.5 py-0.5 text-[10px] font-medium text-muted md:inline-block">
              台股・美股雙市場
            </span>
            <span className="hidden rounded-md bg-accent/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-accent sm:inline-block">
              {selected} {currentStock?.name ?? ""}
            </span>
          </div>

          {/* Stock Search & Switcher */}
          <form
            onSubmit={handleAnalyzeSubmit}
            className="relative flex items-center gap-1.5"
          >
            <div ref={boxRef} className="relative">
              <input
                value={query}
                onFocus={() => setFocused(true)}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setFocused(true);
                }}
                placeholder="輸入代號或股名（如 2330、AAPL、NVDA）"
                aria-label="搜尋並切換個股"
                className="w-44 rounded-xl border border-line bg-elevated px-3 py-1.5 text-xs text-ink outline-none placeholder:text-muted focus:border-accent sm:w-56"
              />

              {focused && (
                <div className="card-surface absolute left-0 top-full z-40 mt-1.5 max-h-72 w-72 overflow-y-auto p-1.5">
                  <div className="flex items-center justify-between px-2 py-1 text-[10px] text-muted">
                    <span>搜尋結果</span>
                    {searching && <span>搜尋中…</span>}
                  </div>
                  {results.length === 0 ? (
                    <div className="px-2 py-3 text-center text-xs text-muted">
                      找不到符合標的，按「分析」直接查詢
                    </div>
                  ) : (
                    results.map((st) => {
                      const mb = marketBadge(st.market);
                      return (
                        <button
                          key={st.symbol}
                          type="button"
                          onClick={() => switchStock(st.symbol)}
                          className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-xs transition hover:bg-elevated"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-bold text-ink">
                              {st.symbol}
                            </span>
                            <span className="truncate text-muted">
                              {st.name}
                            </span>
                          </div>
                          {mb && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] ${mb.cls}`}
                            >
                              {mb.label}
                            </span>
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            <button
              type="submit"
              className="rounded-xl bg-accent px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-accentSoft"
            >
              分析
            </button>
          </form>
        </div>

        {/* Right: VIP Feed Status pill + action toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLoginModalOpen(true)}
            title={`資料來源：日K FinMind | 法人 ${instSourceLabel} | 報價 ${quoteSourceLabel}`}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold transition ${feedPillClass}`}
          >
            <span className={`h-2 w-2 rounded-full ${feedDotClass}`} />
            <span>{feedPillLabel}</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="rounded-xl border border-line bg-elevated px-2.5 py-1.5 text-[11px] font-medium text-ink transition hover:border-accent/60"
          >
            下載資料 CSV
          </button>

          <button
            type="button"
            onClick={handleExportHtml}
            className="rounded-xl border border-line bg-elevated px-2.5 py-1.5 text-[11px] font-medium text-ink transition hover:border-accent/60"
          >
            下載離線報告 HTML
          </button>

          <button
            type="button"
            onClick={() => window.print()}
            className="hidden rounded-xl border border-line bg-elevated px-2.5 py-1.5 text-[11px] font-medium text-ink transition hover:border-accent/60 sm:inline-block"
          >
            列印 / PDF
          </button>

          <button
            type="button"
            onClick={toggleLearnMode}
            className={`rounded-full border px-3 py-1.5 text-[11px] font-semibold transition ${
              learnMode
                ? "border-accent bg-accent text-white shadow-sm"
                : "border-line bg-elevated text-ink hover:border-accent/60"
            }`}
          >
            🎓 教學模式 {learnMode ? "ON" : "OFF"}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            title="切換深色靛夜 / 日間模式"
            className="rounded-xl border border-line bg-elevated px-2.5 py-1.5 text-[11px] font-semibold text-ink transition hover:border-accent/60"
          >
            {theme === "dark" ? "🌙 靛夜" : "☀ 日間"}
          </button>
        </div>
      </div>

      <AdminLoginModal
        open={loginModalOpen}
        onClose={() => setLoginModalOpen(false)}
      />
    </header>
  );
}
