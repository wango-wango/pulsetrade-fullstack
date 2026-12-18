import { memo, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import {
  dirClass,
  fmtChange,
  fmtPct,
  fmtPrice,
  fmtTime,
  marketBadge,
  sourceBadge,
} from "../../lib/format";
import { quoteBuffer } from "../../lib/quoteBuffer";
import { useFlash, useQuote, useStore } from "../../store/useStore";
import type { LiveTick, Quote, Stock } from "../../types";

const trendArrow = (change: number | undefined): string => {
  if (change === undefined || Number.isNaN(change) || change === 0) return "";
  return change > 0 ? "▲" : "▼";
};

const MiniSparkline = ({
  quote,
  ticks,
}: {
  quote: Quote | undefined;
  ticks: LiveTick[] | undefined;
}) => {
  const series = useMemo(() => {
    if (ticks && ticks.length >= 2) {
      return ticks.slice(-24).map((t) => t.price);
    }
    if (!quote || quote.price <= 0) return [];
    const base = quote.prevClose > 0 ? quote.prevClose : quote.price;
    const open = quote.open > 0 ? quote.open : base;
    const mid =
      quote.change >= 0
        ? Math.max(quote.high || quote.price, quote.price)
        : Math.min(quote.low || quote.price, quote.price);
    return [base, open, mid, quote.price];
  }, [quote, ticks]);

  if (series.length < 2) {
    return (
      <div
        aria-label="迷你走勢"
        className="flex h-7 w-14 items-center justify-center text-[10px] text-muted"
      >
        --
      </div>
    );
  }

  const width = 56;
  const height = 26;
  const padY = 3;
  const min = Math.min(...series);
  const max = Math.max(...series);
  const span = max - min || 1;
  const points = series
    .map((v, i) => {
      const x = (i / (series.length - 1)) * width;
      const y = height - padY - ((v - min) / span) * (height - padY * 2);
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const refVal =
    quote?.prevClose && quote.prevClose > 0 ? quote.prevClose : series[0];
  const refY = Math.max(
    padY,
    Math.min(
      height - padY,
      height - padY - ((refVal - min) / span) * (height - padY * 2),
    ),
  );
  const strokeColor =
    (quote?.change ?? 0) > 0
      ? "rgb(var(--color-up))"
      : (quote?.change ?? 0) < 0
        ? "rgb(var(--color-down))"
        : "rgb(var(--text-muted))";

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label="迷你走勢"
      className="shrink-0 overflow-visible"
    >
      <line
        x1="0"
        y1={refY.toFixed(1)}
        x2={width}
        y2={refY.toFixed(1)}
        stroke="rgb(var(--border-line))"
        strokeWidth="1"
        strokeDasharray="2 2"
      />
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={points}
      />
    </svg>
  );
};

const Row = memo(
  ({
    stock,
    inList,
    onToggle,
    onSelect,
  }: {
    stock: Stock;
    inList: boolean;
    onToggle: (symbol: string, add: boolean) => void;
    onSelect: (symbol: string) => void;
  }) => {
    const q = useQuote(stock.symbol);
    const flash = useFlash(stock.symbol);
    const ticks = useStore((s) => s.liveTicks[stock.symbol]);
    const selected = useStore((s) => s.selected === stock.symbol);
    const pct = q?.changePercent;
    const mkt = marketBadge(stock.market);
    const src = q?.source ? sourceBadge(q.source, q.stale) : null;
    const arrow = trendArrow(q?.change);

    return (
      <li
        onClick={() => onSelect(stock.symbol)}
        className={`group flex cursor-pointer items-center justify-between gap-2 border-b border-line/70 px-3 py-2.5 transition hover:bg-elevated/60 ${
          selected ? "bg-accent/15" : ""
        }`}
      >
        <div className="min-w-0 flex-1 pr-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-sm font-semibold">{stock.symbol}</span>
            {mkt && (
              <span
                className={`rounded px-1 py-0.5 text-[10px] leading-none ${mkt.cls}`}
              >
                {mkt.label}
              </span>
            )}
            {src && (
              <span
                title={
                  q?.timestamp ? `資料時間 ${fmtTime(q.timestamp)}` : undefined
                }
                className={`rounded px-1 py-0.5 text-[10px] leading-none ${src.cls}`}
              >
                {src.label}
              </span>
            )}
          </div>
          <div className="truncate text-xs text-muted">{stock.name}</div>
        </div>

        <MiniSparkline quote={q} ticks={ticks} />

        <div className="flex shrink-0 items-center gap-2">
          <div className="text-right">
            {/* key restarts the flash animation on every price change */}
            <div
              key={flash?.n ?? 0}
              className={`tabular rounded px-1 font-mono text-sm font-semibold ${dirClass(q?.change)} ${
                flash ? (flash.dir === "up" ? "flash-up" : "flash-down") : ""
              }`}
            >
              {fmtPrice(q?.price, stock.priceScale)}
            </div>
            <div className="flex items-center justify-end gap-1">
              {q && (
                <span
                  className={`tabular inline-flex items-center gap-0.5 font-mono text-[11px] ${dirClass(q.change)}`}
                >
                  {arrow && <span aria-hidden="true">{arrow}</span>}
                  <span>{fmtChange(q.change, stock.priceScale)}</span>
                </span>
              )}
              <span
                className={`tabular inline-block min-w-[60px] rounded px-1.5 py-0.5 text-center text-xs font-medium ${
                  !pct
                    ? "bg-white/5 text-muted"
                    : pct > 0
                      ? "bg-up/20 text-up"
                      : "bg-down/20 text-down"
                }`}
              >
                {fmtPct(pct)}
              </span>
            </div>
          </div>
          <button
            type="button"
            title={inList ? "從自選股移除" : "加入自選股"}
            aria-label={
              inList
                ? `從自選股移除 ${stock.symbol}`
                : `加入自選股 ${stock.symbol}`
            }
            onClick={(e) => {
              e.stopPropagation();
              onToggle(stock.symbol, !inList);
            }}
            className={`h-6 w-6 rounded text-base leading-none hover:bg-white/10 ${
              inList ? "text-down" : "text-up"
            }`}
          >
            {inList ? "−" : "+"}
          </button>
        </div>
      </li>
    );
  },
);

export interface WatchlistProps {
  /** Optional callback when user clicks a stock row (e.g. switch to 個股 tab on mobile). */
  onSelectStock?: (symbol: string) => void;
}

export const Watchlist = ({ onSelectStock }: WatchlistProps = {}) => {
  const stocks = useStore((s) => s.stocks);
  const quotes = useStore((s) => s.quotes);
  const mergeStocks = useStore((s) => s.mergeStocks);
  const watchlists = useStore((s) => s.watchlists);
  const activeWatchlistId = useStore((s) => s.activeWatchlistId);
  const watchlist = useStore((s) => s.watchlist);
  const setWatchlists = useStore((s) => s.setWatchlists);
  const setActiveWatchlistId = useStore((s) => s.setActiveWatchlistId);
  const setWatchlist = useStore((s) => s.setWatchlist);
  const select = useStore((s) => s.select);

  const [term, setTerm] = useState("");
  const [remoteResults, setRemoteResults] = useState<Stock[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Inline watchlist management state
  const [creating, setCreating] = useState(false);
  const [newListName, setNewListName] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState("");

  const activeList = useMemo(
    () => watchlists.find((w) => w.id === activeWatchlistId) ?? null,
    [watchlists, activeWatchlistId],
  );

  // Debounced 250ms backend search across full TWSE/TPEx/US market
  useEffect(() => {
    const q = term.trim();
    if (!q) {
      setRemoteResults(null);
      setSearching(false);
      return;
    }
    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      const runSearch = async () => {
        try {
          const res = await api.stocks({ q, limit: 50 });
          if (cancelled) return;
          setRemoteResults(res);
          mergeStocks(res);
        } catch {
          if (!cancelled) setRemoteResults(null);
        } finally {
          if (!cancelled) setSearching(false);
        }
      };
      void runSearch();
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [term, mergeStocks]);

  // Fetch on-demand quotes for watchlist symbols that don't have a quote yet
  const watchlistKey = watchlist.join(",");
  useEffect(() => {
    const currentQuotes = useStore.getState().quotes;
    const missing = watchlist.filter((sym) => !currentQuotes[sym]);
    const fetchMissing = async () => {
      await Promise.all(
        missing.slice(0, 20).map(async (sym) => {
          try {
            const q = await api.quote(sym);
            quoteBuffer.push(q, { resetSeq: true });
          } catch {
            /* ignore individual quote fetch failure */
          }
        }),
      );
    };
    if (missing.length > 0) {
      void fetchMissing();
    }
  }, [watchlistKey, watchlist]);

  const t = term.trim().toLowerCase();
  const { mine, others } = useMemo(() => {
    const match = (s: Stock) =>
      !t ||
      s.symbol.toLowerCase().includes(t) ||
      s.name.toLowerCase().includes(t);
    const set = new Set(watchlist);
    const bySym = new Map(stocks.map((s) => [s.symbol, s]));
    if (remoteResults) {
      for (const s of remoteResults) bySym.set(s.symbol, s);
    }

    const mineList = watchlist
      .map((sym) => bySym.get(sym))
      .filter((s): s is Stock => !!s && match(s));

    const pool = t && remoteResults ? remoteResults : stocks;
    const othersList = pool.filter((s) => !set.has(s.symbol) && match(s));

    return { mine: mineList, others: othersList };
  }, [stocks, remoteResults, watchlist, t]);

  const degradedCount = useMemo(
    () =>
      watchlist.reduce((acc, sym) => {
        const q = quotes[sym];
        if (q && (q.stale || q.source === "CACHE" || q.source === "DB")) {
          return acc + 1;
        }
        return acc;
      }, 0),
    [watchlist, quotes],
  );

  const handleSelect = (symbol: string) => {
    select(symbol);
    if (!useStore.getState().quotes[symbol]) {
      const loadOne = async () => {
        try {
          const q = await api.quote(symbol);
          quoteBuffer.push(q, { resetSeq: true });
        } catch {
          /* ignore */
        }
      };
      void loadOne();
    }
    onSelectStock?.(symbol);
  };

  const toggle = async (symbol: string, add: boolean) => {
    setError(null);
    const activeId = useStore.getState().activeWatchlistId;
    try {
      if (add) {
        if (activeId) {
          await api.addWatchlistItemById(activeId, symbol);
        } else {
          await api.addWatchlistItem(symbol);
        }
        const cur = useStore.getState().watchlist;
        if (!cur.includes(symbol)) {
          setWatchlist([...cur, symbol]);
        }
        try {
          const q = await api.quote(symbol);
          quoteBuffer.push(q, { resetSeq: true });
        } catch {
          /* non-fatal on-demand quote */
        }
      } else {
        if (activeId) {
          await api.removeWatchlistItemById(activeId, symbol);
        } else {
          await api.removeWatchlistItem(symbol);
        }
        setWatchlist(useStore.getState().watchlist.filter((x) => x !== symbol));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "操作失敗");
    }
  };

  const handleCreateList = async () => {
    const name = newListName.trim();
    if (!name) return;
    setError(null);
    try {
      const created = await api.createWatchlist(name);
      const next = [...useStore.getState().watchlists, created];
      setWatchlists(next);
      setActiveWatchlistId(created.id);
      setNewListName("");
      setCreating(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "建立清單失敗");
    }
  };

  const handleRenameList = async () => {
    const name = renameValue.trim();
    if (!activeList || !name) return;
    setError(null);
    try {
      const updated = await api.renameWatchlist(activeList.id, name);
      setWatchlists(
        useStore
          .getState()
          .watchlists.map((w) => (w.id === updated.id ? updated : w)),
      );
      setRenaming(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "改名失敗");
    }
  };

  const handleDeleteList = async () => {
    if (!activeList || watchlists.length <= 1) return;
    setError(null);
    try {
      await api.deleteWatchlist(activeList.id);
      const remaining = useStore
        .getState()
        .watchlists.filter((w) => w.id !== activeList.id);
      setWatchlists(remaining);
    } catch (e) {
      setError(e instanceof Error ? e.message : "刪除清單失敗");
    }
  };

  return (
    <aside className="card-surface flex min-h-0 flex-1 flex-col overflow-hidden">
      {/* Multi-watchlist sub-tabs */}
      {watchlists.length > 0 && (
        <div className="border-b border-line px-2 pt-2">
          <div className="flex items-center gap-1 overflow-x-auto pb-1.5">
            {watchlists.map((w) => {
              const isActive = w.id === activeWatchlistId;
              return (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => {
                    setActiveWatchlistId(w.id);
                    setRenaming(false);
                  }}
                  className={`shrink-0 rounded px-2.5 py-1 text-xs font-medium transition ${
                    isActive
                      ? "bg-up/20 text-up"
                      : "text-muted hover:bg-white/5 hover:text-slate-200"
                  }`}
                >
                  {w.name}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setCreating((v) => !v);
                setRenaming(false);
              }}
              title="新增自選股清單"
              className="shrink-0 rounded px-2 py-1 text-xs text-muted hover:bg-white/5 hover:text-slate-200"
            >
              + 新增清單
            </button>
          </div>

          {creating && (
            <div className="flex items-center gap-1.5 pb-2">
              <input
                value={newListName}
                onChange={(e) => setNewListName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void handleCreateList()}
                placeholder="新清單名稱…"
                className="min-w-0 flex-1 rounded border border-line bg-bg px-2 py-1 text-xs outline-none focus:border-up"
              />
              <button
                type="button"
                onClick={() => void handleCreateList()}
                className="rounded bg-up/20 px-2 py-1 text-xs font-medium text-up hover:bg-up/30"
              >
                建立
              </button>
              <button
                type="button"
                onClick={() => setCreating(false)}
                className="rounded px-1.5 py-1 text-xs text-muted hover:bg-white/5"
              >
                取消
              </button>
            </div>
          )}

          {renaming && activeList && (
            <div className="flex items-center gap-1.5 pb-2">
              <input
                value={renameValue}
                onChange={(e) => setRenameValue(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void handleRenameList()}
                placeholder="輸入新名稱…"
                className="min-w-0 flex-1 rounded border border-line bg-bg px-2 py-1 text-xs outline-none focus:border-up"
              />
              <button
                type="button"
                onClick={() => void handleRenameList()}
                className="rounded bg-up/20 px-2 py-1 text-xs font-medium text-up hover:bg-up/30"
              >
                儲存
              </button>
              <button
                type="button"
                onClick={() => setRenaming(false)}
                className="rounded px-1.5 py-1 text-xs text-muted hover:bg-white/5"
              >
                取消
              </button>
            </div>
          )}
        </div>
      )}

      {/* Search bar */}
      <div className="border-b border-line p-3">
        <div className="relative">
          <input
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            placeholder="搜尋代號或名稱（如 2330、台積電、AAPL）…"
            aria-label="搜尋股票"
            className="w-full rounded border border-line bg-bg px-2.5 py-1.5 text-sm outline-none placeholder:text-muted focus:border-up"
          />
          {term && (
            <button
              type="button"
              onClick={() => setTerm("")}
              aria-label="清除搜尋"
              className="absolute right-2 top-1/2 -translate-y-1/2 text-xs text-muted hover:text-slate-200"
            >
              ✕
            </button>
          )}
        </div>
        {error && <div className="mt-2 text-xs text-down">{error}</div>}
      </div>

      {/* Degraded / Stale Cache Banner */}
      {degradedCount > 0 && (
        <div
          role="status"
          className="border-b border-amber-400/30 bg-amber-500/10 px-3 py-2 text-[11px] leading-snug text-amber-200"
        >
          ⚠ 目前有 {degradedCount}{" "}
          檔自選股使用快取／降級報價（延遲資料），主來源恢復後將自動更新
        </div>
      )}

      {/* Stock list */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex items-center justify-between px-3 py-1.5 text-xs text-muted">
          <span>
            {activeList ? activeList.name : "自選股"} ({mine.length})
          </span>
          {activeList && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setRenameValue(activeList.name);
                  setRenaming((v) => !v);
                  setCreating(false);
                }}
                className="hover:text-slate-200"
              >
                改名
              </button>
              {watchlists.length > 1 && (
                <button
                  type="button"
                  onClick={() => void handleDeleteList()}
                  className="hover:text-down"
                >
                  刪除
                </button>
              )}
            </div>
          )}
        </div>

        <ul>
          {mine.map((s) => (
            <Row
              key={s.symbol}
              stock={s}
              inList
              onToggle={toggle}
              onSelect={handleSelect}
            />
          ))}
        </ul>

        {(others.length > 0 || searching) && (
          <>
            <div className="flex items-center justify-between px-3 py-1.5 text-xs text-muted">
              <span>{t ? "搜尋結果" : "所有標的"}</span>
              {searching && <span className="text-[11px]">搜尋中…</span>}
            </div>
            <ul>
              {others.map((s) => (
                <Row
                  key={s.symbol}
                  stock={s}
                  inList={false}
                  onToggle={toggle}
                  onSelect={handleSelect}
                />
              ))}
            </ul>
          </>
        )}

        {t && !searching && mine.length === 0 && others.length === 0 && (
          <div className="px-3 py-6 text-center text-xs text-muted">
            找不到符合「{term.trim()}」的標的
          </div>
        )}
      </div>
    </aside>
  );
};
