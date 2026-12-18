import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import {
  dirClass,
  fmtChange,
  fmtPct,
  fmtPrice,
  fmtTime,
  marketBadge,
} from "../../lib/format";
import { useStore } from "../../store/useStore";
import type {
  CreateTradeRequest,
  PortfolioHealthResponse,
  PortfolioInsightsResponse,
  PortfolioSummary,
  PositionItem,
  Stock,
  TradeRecord,
  TradeSide,
} from "../../types";
import { AdminLoginModal } from "../../components/AdminLoginModal";
import { PortfolioHealthPanel } from "./PortfolioHealthPanel";

type PortfolioSubTab = "positions" | "trades" | "health";
type PnlDisplayMode = "net" | "gross";

const PNL_MODE_STORAGE_KEY = "pulsetrade:portfolioPnlMode";

const loadPnlMode = (): PnlDisplayMode => {
  try {
    const saved = localStorage.getItem(PNL_MODE_STORAGE_KEY);
    if (saved === "gross" || saved === "net") return saved;
  } catch {
    /* ignore storage errors */
  }
  return "net";
};

const savePnlMode = (mode: PnlDisplayMode) => {
  try {
    localStorage.setItem(PNL_MODE_STORAGE_KEY, mode);
  } catch {
    /* ignore storage errors */
  }
};

const TW_FEE_RATE = 0.001425;
const TW_FEE_DISCOUNT = 0.6;
const TW_MIN_FEE = 20;
const TW_TAX_STOCK = 0.003;
const TW_TAX_ETF = 0.001;

function fmtCurrency(n: number | undefined, signed = false): string {
  if (n === undefined || Number.isNaN(n)) return "--";
  const abs = Math.abs(n);
  const formatted = abs.toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: abs >= 100 ? 0 : 2,
  });
  if (signed) {
    if (n > 0) return `+${formatted}`;
    if (n < 0) return `-${formatted}`;
    return "0";
  }
  return n < 0 ? `-${formatted}` : formatted;
}

function fmtDateTime(iso: string | undefined): string {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}/${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function nowLocalInputValue(): string {
  const d = new Date();
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function isTaiwanStock(stock: Stock | null, symbol: string): boolean {
  if (stock) {
    return stock.market === "TWSE" || stock.market === "TPEX";
  }
  const upper = symbol.trim().toUpperCase();
  return (
    upper.endsWith(".TW") ||
    upper.endsWith(".TWO") ||
    /^\d{4,6}[A-Z]?$/.test(upper)
  );
}

function isEtfStock(stock: Stock | null, symbol: string): boolean {
  if (stock?.type === "ETF") return true;
  return /^00\d{2,4}[A-Z]?(\.TW|\.TWO)?$/i.test(symbol.trim());
}

function estimateTwFeeAndTax(
  stock: Stock | null,
  symbol: string,
  side: TradeSide,
  quantity: number,
  price: number,
): { isTw: boolean; isEtf: boolean; gross: number; fee: number; tax: number } {
  const isTw = isTaiwanStock(stock, symbol);
  const isEtf = isEtfStock(stock, symbol);
  const gross = quantity > 0 && price > 0 ? quantity * price : 0;
  if (!isTw || gross <= 0) {
    return { isTw, isEtf, gross, fee: 0, tax: 0 };
  }
  const fee = Math.max(
    TW_MIN_FEE,
    Math.round(gross * TW_FEE_RATE * TW_FEE_DISCOUNT),
  );
  const tax =
    side === "SELL"
      ? Math.round(gross * (isEtf ? TW_TAX_ETF : TW_TAX_STOCK))
      : 0;
  return { isTw, isEtf, gross, fee, tax };
}

const trendArrow = (n: number | undefined): string => {
  if (n === undefined || Number.isNaN(n) || n === 0) return "";
  return n > 0 ? "▲" : "▼";
};

const toLocalInputValue = (iso: string | undefined): string => {
  if (!iso) return nowLocalInputValue();
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return nowLocalInputValue();
  const pad = (v: number) => String(v).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const positionSourceBadge = (
  source: PositionItem["quoteSource"],
  stale: boolean | undefined,
): { label: string; cls: string } | null => {
  if (stale || source === "CACHE" || source === "FALLBACK") {
    return {
      label: source === "FALLBACK" ? "成本估算(延遲)" : "快取(延遲)",
      cls: "bg-amber-500/20 text-amber-300",
    };
  }
  switch (source) {
    case "LIVE":
      return null;
    case "CLOSE":
      return { label: "收盤", cls: "bg-slate-500/25 text-slate-300" };
    case "REF":
      return { label: "參考價", cls: "bg-sky-500/20 text-sky-300" };
    case "DB":
      return { label: "歷史", cls: "bg-zinc-500/25 text-zinc-300" };
    default:
      return null;
  }
};

const isPositionDegraded = (pos: PositionItem): boolean =>
  Boolean(
    pos.stale ||
    pos.quoteSource === "CACHE" ||
    pos.quoteSource === "DB" ||
    pos.quoteSource === "FALLBACK",
  );

interface PnlDonutProps {
  winningAmount: number;
  losingAmount: number;
  winningCount: number;
  losingCount: number;
}

function PnlDonut({
  winningAmount,
  losingAmount,
  winningCount,
  losingCount,
}: PnlDonutProps) {
  const winAbs = Math.max(0, winningAmount);
  const loseAbs = Math.abs(Math.min(0, losingAmount));
  const total = winAbs + loseAbs;
  const winRatio = total > 0 ? winAbs / total : 0;
  const loseRatio = total > 0 ? loseAbs / total : 0;

  const radius = 52;
  const stroke = 14;
  const circumference = 2 * Math.PI * radius;
  const winDash = circumference * winRatio;
  const loseDash = circumference * loseRatio;

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-center sm:gap-6">
      <div className="relative h-36 w-36 shrink-0">
        <svg
          viewBox="0 0 140 140"
          className="h-full w-full -rotate-90"
          role="img"
          aria-label="盈虧市值占比圓餅圖"
        >
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="rgb(var(--border-line))"
            strokeWidth={stroke}
            opacity={0.45}
          />
          {total > 0 && winDash > 0 && (
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="rgb(var(--color-up))"
              strokeWidth={stroke}
              strokeDasharray={`${winDash} ${circumference}`}
              strokeDashoffset={0}
              strokeLinecap="butt"
            />
          )}
          {total > 0 && loseDash > 0 && (
            <circle
              cx="70"
              cy="70"
              r={radius}
              fill="none"
              stroke="rgb(var(--color-down))"
              strokeWidth={stroke}
              strokeDasharray={`${loseDash} ${circumference}`}
              strokeDashoffset={-winDash}
              strokeLinecap="butt"
            />
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className="text-[10px] font-medium text-muted">獲利占比</span>
          <span className="tabular text-lg font-extrabold text-ink">
            {total > 0 ? `${Math.round(winRatio * 100)}%` : "--"}
          </span>
          <span className="text-[10px] text-muted">
            {winningCount + losingCount} 檔持倉
          </span>
        </div>
      </div>

      <div className="grid w-full flex-1 grid-cols-1 gap-2.5 sm:grid-cols-2">
        <div className="rounded-xl border border-line bg-elevated/60 p-3">
          <div className="flex items-center justify-between text-[11px] text-muted">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-up" />
              獲利檔數 / 獲利金額
            </span>
            <span className="tabular font-mono text-xs font-semibold text-ink">
              {winningCount} 檔
            </span>
          </div>
          <div className="tabular mt-1.5 text-base font-bold text-up">
            {fmtCurrency(winAbs, true)}
          </div>
        </div>

        <div className="rounded-xl border border-line bg-elevated/60 p-3">
          <div className="flex items-center justify-between text-[11px] text-muted">
            <span className="flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-down" />
              虧損檔數 / 虧損金額
            </span>
            <span className="tabular font-mono text-xs font-semibold text-ink">
              {losingCount} 檔
            </span>
          </div>
          <div className="tabular mt-1.5 text-base font-bold text-down">
            {loseAbs > 0 ? fmtCurrency(-loseAbs, true) : "0"}
          </div>
        </div>
      </div>
    </div>
  );
}

const PortfolioSkeleton = ({ message }: { message: string }) => (
  <div
    role="status"
    aria-busy="true"
    aria-label={message}
    className="flex flex-col gap-4"
  >
    {/* Header skeleton */}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <div className="h-6 w-24 animate-pulse rounded-lg bg-elevated" />
          <div className="h-5 w-28 animate-pulse rounded-full bg-elevated/80" />
        </div>
        <div className="h-3.5 w-64 animate-pulse rounded bg-elevated/70" />
      </div>
      <div className="flex items-center gap-2">
        <div className="h-8 w-44 animate-pulse rounded-xl bg-elevated" />
        <div className="h-8 w-24 animate-pulse rounded-xl bg-elevated" />
        <div className="h-8 w-24 animate-pulse rounded-xl bg-elevated" />
      </div>
    </div>

    {/* 4 KPI cards skeleton */}
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {[0, 1, 2, 3].map((idx) => (
        <div
          key={idx}
          className="card-surface flex min-h-[104px] flex-col justify-between p-4"
        >
          <div className="h-3.5 w-20 animate-pulse rounded bg-elevated" />
          <div className="flex items-baseline justify-between gap-2">
            <div className="h-7 w-28 animate-pulse rounded bg-elevated" />
            <div className="h-5 w-14 animate-pulse rounded-lg bg-elevated/80" />
          </div>
          <div className="h-3 w-36 animate-pulse rounded bg-elevated/70" />
        </div>
      ))}
    </div>

    {/* Donut card skeleton */}
    <div className="card-surface min-h-[212px] p-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="space-y-1.5">
          <div className="h-4 w-24 animate-pulse rounded bg-elevated" />
          <div className="h-3 w-48 animate-pulse rounded bg-elevated/70" />
        </div>
        <div className="h-6 w-20 animate-pulse rounded-lg bg-elevated" />
      </div>
      <div className="flex flex-col items-center gap-4 sm:flex-row sm:gap-6">
        <div className="h-36 w-36 shrink-0 animate-pulse rounded-full border-[14px] border-elevated bg-transparent" />
        <div className="grid w-full flex-1 grid-cols-1 gap-2.5 sm:grid-cols-2">
          <div className="h-20 animate-pulse rounded-xl bg-elevated/60" />
          <div className="h-20 animate-pulse rounded-xl bg-elevated/60" />
        </div>
      </div>
    </div>

    {/* Positions table skeleton */}
    <div className="card-surface min-h-[380px] overflow-hidden">
      <div className="flex items-center gap-2 border-b border-line px-4 py-3">
        <div className="h-7 w-28 animate-pulse rounded-xl bg-elevated" />
        <div className="h-7 w-28 animate-pulse rounded-xl bg-elevated/70" />
        <div className="h-7 w-32 animate-pulse rounded-xl bg-elevated/70" />
      </div>
      <div className="divide-y divide-line/60 px-4">
        {[0, 1, 2, 3, 4].map((row) => (
          <div
            key={row}
            className="flex h-14 items-center justify-between gap-4"
          >
            <div className="space-y-1.5">
              <div className="h-3.5 w-24 animate-pulse rounded bg-elevated" />
              <div className="h-3 w-16 animate-pulse rounded bg-elevated/70" />
            </div>
            <div className="flex items-center gap-6">
              <div className="h-3.5 w-16 animate-pulse rounded bg-elevated/80" />
              <div className="h-3.5 w-16 animate-pulse rounded bg-elevated/80" />
              <div className="h-3.5 w-20 animate-pulse rounded bg-elevated" />
              <div className="h-3.5 w-20 animate-pulse rounded bg-elevated" />
            </div>
          </div>
        ))}
      </div>
      <span className="sr-only">{message}</span>
    </div>
  </div>
);

export function PortfolioPage() {
  const selectStock = useStore((s) => s.select);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const storeStocks = useStore((s) => s.stocks);
  const authToken = useStore((s) => s.authToken);
  const authRole = useStore((s) => s.authRole);
  const authUsername = useStore((s) => s.authUsername);
  const authReady = useStore((s) => s.authReady);
  const authChecking =
    !authReady || (Boolean(authToken) && authRole === "ROLE_GUEST");
  const isAuthenticated =
    !authChecking && authRole === "ROLE_ADMIN" && Boolean(authToken);

  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [portfolio, setPortfolio] = useState<PortfolioSummary | null>(null);
  const [trades, setTrades] = useState<TradeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [health, setHealth] = useState<PortfolioHealthResponse | null>(null);
  const [healthLoading, setHealthLoading] = useState(true);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [insights, setInsights] = useState<PortfolioInsightsResponse | null>(
    null,
  );
  const [insightsLoading, setInsightsLoading] = useState(true);
  const [insightsError, setInsightsError] = useState<string | null>(null);

  const [subTab, setSubTab] = useState<PortfolioSubTab>("positions");
  const [pnlMode, setPnlMode] = useState<PnlDisplayMode>(loadPnlMode);
  const [showAddForm, setShowAddForm] = useState(false);
  const [editingTradeId, setEditingTradeId] = useState<string | null>(null);

  const handleChangePnlMode = (mode: PnlDisplayMode) => {
    setPnlMode(mode);
    savePnlMode(mode);
  };

  // Add Trade Form state
  const [symbolQuery, setSymbolQuery] = useState("");
  const [selectedStock, setSelectedStock] = useState<Stock | null>(null);
  const [searchResults, setSearchResults] = useState<Stock[]>([]);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [searching, setSearching] = useState(false);

  const [side, setSide] = useState<TradeSide>("BUY");
  const [quantity, setQuantity] = useState("1000");
  const [price, setPrice] = useState("");
  const [tradedAt, setTradedAt] = useState(nowLocalInputValue);
  const [customFee, setCustomFee] = useState("");
  const [customTax, setCustomTax] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const h = await api.portfolioHealth();
      setHealth(h);
    } catch (err) {
      setHealthError(
        err instanceof Error ? err.message : "無法載入庫存健檢資料",
      );
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const loadInsights = useCallback(async () => {
    setInsightsLoading(true);
    setInsightsError(null);
    try {
      const ins = await api.portfolioInsights();
      setInsights(ins);
    } catch (err) {
      setInsightsError(
        err instanceof Error ? err.message : "無法載入投資動態資料",
      );
    } finally {
      setInsightsLoading(false);
    }
  }, []);

  const loadAll = useCallback(
    async (forceRefresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const [p, t] = await Promise.all([
          forceRefresh ? api.portfolio(true) : api.portfolio(),
          api.trades(),
        ]);
        setPortfolio(p);
        setTrades(t);
      } catch (err) {
        setError(err instanceof Error ? err.message : "無法載入庫存與交易資料");
      } finally {
        setLoading(false);
      }
      await Promise.all([loadHealth(), loadInsights()]);
    },
    [loadHealth, loadInsights],
  );

  useEffect(() => {
    if (!isAuthenticated) {
      setPortfolio(null);
      setTrades([]);
      setHealth(null);
      setInsights(null);
      setError(null);
      setHealthError(null);
      setInsightsError(null);
      setLoading(false);
      setHealthLoading(false);
      setInsightsLoading(false);
      return;
    }
    void loadAll();
  }, [isAuthenticated, loadAll]);

  // Stock search autocomplete (debounced backend query + local fallback)
  useEffect(() => {
    if (!showAddForm) return;
    const q = symbolQuery.trim();
    if (!q) {
      setSearchResults(storeStocks.slice(0, 15));
      setSearching(false);
      return;
    }

    const qLower = q.toLowerCase();
    const localMatches = storeStocks
      .filter(
        (s) =>
          s.symbol.toLowerCase().includes(qLower) ||
          s.name.toLowerCase().includes(qLower),
      )
      .slice(0, 15);
    setSearchResults(localMatches);

    let cancelled = false;
    setSearching(true);
    const timer = setTimeout(() => {
      api
        .stocks({ q, limit: 15 })
        .then((res) => {
          if (!cancelled) {
            setSearchResults(res);
          }
        })
        .catch(() => {
          /* keep local matches on error */
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [symbolQuery, showAddForm, storeStocks]);

  const parsedQty = Number(quantity) || 0;
  const parsedPrice = Number(price) || 0;
  const activeSymbol =
    selectedStock?.symbol ?? symbolQuery.trim().toUpperCase();

  const estimate = useMemo(
    () =>
      estimateTwFeeAndTax(
        selectedStock,
        activeSymbol,
        side,
        parsedQty,
        parsedPrice,
      ),
    [selectedStock, activeSymbol, side, parsedQty, parsedPrice],
  );

  const effectiveFee =
    customFee.trim() !== "" ? Number(customFee) || 0 : estimate.fee;
  const effectiveTax =
    customTax.trim() !== "" ? Number(customTax) || 0 : estimate.tax;
  const netAmount =
    side === "BUY"
      ? estimate.gross + effectiveFee
      : Math.max(0, estimate.gross - effectiveFee - effectiveTax);

  const resetForm = () => {
    setEditingTradeId(null);
    setSymbolQuery("");
    setSelectedStock(null);
    setSide("BUY");
    setQuantity("1000");
    setPrice("");
    setTradedAt(nowLocalInputValue());
    setCustomFee("");
    setCustomTax("");
    setNote("");
    setFormError(null);
    setDropdownOpen(false);
  };

  const handleStartEditTrade = (tr: TradeRecord) => {
    setEditingTradeId(tr.id);
    const matched = storeStocks.find((s) => s.symbol === tr.symbol) ?? null;
    setSelectedStock(matched);
    setSymbolQuery(matched ? `${matched.symbol} ${matched.name}` : tr.symbol);
    setSide(tr.side);
    setQuantity(String(tr.quantity));
    setPrice(String(tr.price));
    setTradedAt(toLocalInputValue(tr.tradedAt));
    setCustomFee(String(tr.fee));
    setCustomTax(String(tr.tax));
    setNote(tr.note ?? "");
    setFormError(null);
    setDropdownOpen(false);
    setShowAddForm(true);
  };

  const handleSelectStockOption = (stock: Stock) => {
    setSelectedStock(stock);
    setSymbolQuery(`${stock.symbol} ${stock.name}`);
    setDropdownOpen(false);
    setFormError(null);
  };

  const handleCreateTrade = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    const sym = (
      selectedStock?.symbol ??
      symbolQuery.trim().split(/\s+/)[0] ??
      ""
    )
      .trim()
      .toUpperCase();
    if (!sym) {
      setFormError("請選擇或輸入股票代號");
      return;
    }
    if (parsedQty <= 0) {
      setFormError("股數必須大於 0");
      return;
    }
    if (parsedPrice <= 0) {
      setFormError("成交價必須大於 0");
      return;
    }

    if (side === "SELL" && !editingTradeId) {
      const heldPos = (portfolio?.positions ?? []).find(
        (p) => p.symbol.toUpperCase() === sym,
      );
      const heldQty = heldPos?.quantity ?? 0;
      if (parsedQty > heldQty) {
        setFormError(
          `賣出股數 (${parsedQty.toLocaleString("en-US")}) 超過目前持有股數 (${heldQty.toLocaleString("en-US")})，無法超賣`,
        );
        return;
      }
    }

    const payload: CreateTradeRequest = {
      symbol: sym,
      side,
      quantity: parsedQty,
      price: parsedPrice,
    };
    if (customFee.trim() !== "") {
      const f = Number(customFee);
      if (Number.isNaN(f) || f < 0) {
        setFormError("手續費不可為負數");
        return;
      }
      payload.fee = f;
    }
    if (customTax.trim() !== "") {
      const t = Number(customTax);
      if (Number.isNaN(t) || t < 0) {
        setFormError("證交稅不可為負數");
        return;
      }
      payload.tax = t;
    }
    if (tradedAt.trim() !== "") {
      const dt = new Date(tradedAt);
      if (!Number.isNaN(dt.getTime())) {
        payload.tradedAt = dt.toISOString();
      }
    }
    if (note.trim() !== "") {
      payload.note = note.trim();
    }

    setSubmitting(true);
    try {
      if (editingTradeId) {
        await api.updateTrade(editingTradeId, payload);
      } else {
        await api.createTrade(payload);
      }
      resetForm();
      setShowAddForm(false);
      await loadAll();
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : editingTradeId
            ? "更新交易失敗"
            : "新增交易失敗",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteTrade = async (id: string) => {
    setDeletingId(id);
    setError(null);
    try {
      await api.deleteTrade(id);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : "刪除交易紀錄失敗");
    } finally {
      setDeletingId(null);
    }
  };

  const handlePositionClick = (pos: PositionItem) => {
    selectStock(pos.symbol);
    setActiveTab("live");
  };

  const handleJumpToLive = useCallback(
    (symbol: string) => {
      selectStock(symbol);
      setActiveTab("live");
    },
    [selectStock, setActiveTab],
  );

  const sortedTrades = useMemo(
    () =>
      [...trades].sort(
        (a, b) =>
          new Date(b.tradedAt).getTime() - new Date(a.tradedAt).getTime(),
      ),
    [trades],
  );

  const displayPortfolio = useMemo(() => {
    if (!portfolio || pnlMode === "net") return portfolio;
    let winningCount = 0;
    let winningAmount = 0;
    let losingCount = 0;
    let losingAmount = 0;
    const grossPositions = portfolio.positions.map((pos) => {
      const grossPnl = pos.marketValue - pos.costBasis;
      const grossPct = pos.costBasis > 0 ? (grossPnl / pos.costBasis) * 100 : 0;
      if (grossPnl > 0) {
        winningCount++;
        winningAmount += grossPnl;
      } else if (grossPnl < 0) {
        losingCount++;
        losingAmount += grossPnl;
      }
      return {
        ...pos,
        unrealizedPnl: Math.round(grossPnl * 100) / 100,
        unrealizedPnlPercent: Math.round(grossPct * 100) / 100,
      };
    });
    const totalGrossPnl = portfolio.totalMarketValue - portfolio.totalCost;
    const totalGrossPct =
      portfolio.totalCost > 0 ? (totalGrossPnl / portfolio.totalCost) * 100 : 0;
    return {
      ...portfolio,
      unrealizedPnl: Math.round(totalGrossPnl * 100) / 100,
      unrealizedPnlPercent: Math.round(totalGrossPct * 100) / 100,
      winningCount,
      winningAmount: Math.round(winningAmount * 100) / 100,
      losingCount,
      losingAmount: Math.round(losingAmount * 100) / 100,
      positions: grossPositions,
    };
  }, [portfolio, pnlMode]);

  const positions = displayPortfolio?.positions ?? [];
  const degradedPositions = useMemo(
    () => positions.filter((pos) => isPositionDegraded(pos)),
    [positions],
  );

  if (authChecking) {
    return <PortfolioSkeleton message="驗證登入狀態中…" />;
  }

  if (!isAuthenticated) {
    return (
      <div className="flex flex-col gap-4">
        <div className="card-surface mx-auto my-8 flex w-full max-w-lg flex-col items-center gap-4 p-8 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-accent/30 bg-accent/15 text-2xl">
            🔒
          </div>
          <div>
            <h1 className="text-lg font-extrabold tracking-tight text-ink">
              私人庫存已鎖定
            </h1>
            <p className="mt-2 text-xs leading-relaxed text-muted">
              您的持股明細、損益報表與健檢分析已嚴格綁定至登入帳號並僅儲存在本地資料庫中。
              未登入訪客無法存取任何庫存資料，也不會將任何個人持股寫入 Git
              程式碼。
            </p>
          </div>
          <button
            type="button"
            onClick={() => setLoginModalOpen(true)}
            className="mt-1 rounded-xl bg-accent px-5 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-accentSoft"
          >
            登入我的帳號檢視庫存
          </button>
        </div>
        <AdminLoginModal
          open={loginModalOpen}
          onClose={() => setLoginModalOpen(false)}
        />
      </div>
    );
  }

  if (loading && !portfolio) {
    return <PortfolioSkeleton message="載入最新庫存與損益中…" />;
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-extrabold tracking-tight text-ink">
              庫存損益
            </h1>
            <span className="rounded-full border border-accent/30 bg-accent/10 px-2.5 py-0.5 text-[11px] font-semibold text-accentSoft">
              🔒 綁定帳號：{authUsername || "admin"}
            </span>
          </div>
          <p className="text-xs text-muted">
            即時計算台美股庫存成本、手續費與證交稅 ·{" "}
            {portfolio?.asOf ? `更新時間 ${fmtTime(portfolio.asOf)}` : "載入中"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="損益計算口徑"
            className="inline-flex rounded-xl border border-line bg-elevated p-0.5 text-[11px]"
          >
            <button
              type="button"
              onClick={() => handleChangePnlMode("net")}
              aria-pressed={pnlMode === "net"}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                pnlMode === "net"
                  ? "bg-accent text-white shadow-sm"
                  : "text-muted hover:text-ink"
              }`}
            >
              淨損益（含費稅）
            </button>
            <button
              type="button"
              onClick={() => handleChangePnlMode("gross")}
              aria-pressed={pnlMode === "gross"}
              className={`rounded-lg px-2.5 py-1 font-semibold transition ${
                pnlMode === "gross"
                  ? "bg-accent text-white shadow-sm"
                  : "text-muted hover:text-ink"
              }`}
            >
              帳面損益（同籌碼K線）
            </button>
          </div>
          <button
            type="button"
            onClick={() => void loadAll(true)}
            disabled={loading}
            className="rounded-xl border border-line bg-elevated px-3 py-2 text-xs font-semibold text-ink transition hover:border-accent/50 disabled:opacity-50"
          >
            {loading ? "更新中..." : "↻ 即時更新"}
          </button>
          <button
            type="button"
            onClick={() => {
              setShowAddForm((prev) => !prev);
              setFormError(null);
            }}
            className="rounded-xl bg-accent px-3.5 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-accentSoft"
          >
            {showAddForm ? "收起表單" : "+ 新增交易"}
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-down/40 bg-down/10 px-4 py-2.5 text-xs text-ink"
        >
          {error}
        </div>
      )}

      {degradedPositions.length > 0 && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-xs text-amber-200"
        >
          <span>
            ⚠ 目前有 {degradedPositions.length} 檔持股使用延遲／快取報價（
            {degradedPositions.map((p) => p.symbol).join("、")}
            ），損益以最新快取價估算
          </span>
          {portfolio?.asOf && (
            <span className="tabular font-mono text-[11px] text-amber-300/90">
              資料時間 {fmtTime(portfolio.asOf)}
            </span>
          )}
        </div>
      )}

      {/* Top KPI Cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <div className="card-surface p-4">
          <div className="text-xs font-medium text-muted">今日損益</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span
              className={`tabular inline-flex items-center gap-1 text-xl font-extrabold ${dirClass(portfolio?.todayPnl)}`}
            >
              {portfolio && trendArrow(portfolio.todayPnl) && (
                <span aria-hidden="true" className="text-sm">
                  {trendArrow(portfolio.todayPnl)}
                </span>
              )}
              <span>
                {portfolio ? fmtCurrency(portfolio.todayPnl, true) : "--"}
              </span>
            </span>
            <span
              className={`tabular rounded-lg px-2 py-0.5 text-xs font-bold ${
                (portfolio?.todayPnlPercent ?? 0) > 0
                  ? "bg-up/15 text-up"
                  : (portfolio?.todayPnlPercent ?? 0) < 0
                    ? "bg-down/15 text-down"
                    : "bg-elevated text-muted"
              }`}
            >
              {portfolio ? fmtPct(portfolio.todayPnlPercent) : "--"}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-muted">
            依現價與除息參考價即時估算
          </div>
        </div>

        <div className="card-surface p-4">
          <div className="text-xs font-medium text-muted">
            {pnlMode === "gross" ? "累積帳面損益" : "累積未實現損益"}
          </div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span
              className={`tabular inline-flex items-center gap-1 text-xl font-extrabold ${dirClass(displayPortfolio?.unrealizedPnl)}`}
            >
              {displayPortfolio &&
                trendArrow(displayPortfolio.unrealizedPnl) && (
                  <span aria-hidden="true" className="text-sm">
                    {trendArrow(displayPortfolio.unrealizedPnl)}
                  </span>
                )}
              <span>
                {displayPortfolio
                  ? fmtCurrency(displayPortfolio.unrealizedPnl, true)
                  : "--"}
              </span>
            </span>
            <span
              className={`tabular rounded-lg px-2 py-0.5 text-xs font-bold ${
                (displayPortfolio?.unrealizedPnlPercent ?? 0) > 0
                  ? "bg-up/15 text-up"
                  : (displayPortfolio?.unrealizedPnlPercent ?? 0) < 0
                    ? "bg-down/15 text-down"
                    : "bg-elevated text-muted"
              }`}
            >
              {displayPortfolio
                ? fmtPct(displayPortfolio.unrealizedPnlPercent)
                : "--"}
            </span>
          </div>
          <div className="mt-1 text-[11px] text-muted">
            {pnlMode === "gross"
              ? "市值 − 總成本（不預扣賣出費稅）"
              : "含手續費移動平均成本（已扣預估賣出費稅）"}
          </div>
        </div>

        <div className="card-surface p-4">
          <div className="text-xs font-medium text-muted">已實現損益</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span
              className={`tabular inline-flex items-center gap-1 text-xl font-extrabold ${dirClass(portfolio?.realizedPnl)}`}
            >
              {portfolio && trendArrow(portfolio.realizedPnl) && (
                <span aria-hidden="true" className="text-sm">
                  {trendArrow(portfolio.realizedPnl)}
                </span>
              )}
              <span>
                {portfolio ? fmtCurrency(portfolio.realizedPnl, true) : "--"}
              </span>
            </span>
          </div>
          <div className="mt-1 text-[11px] text-muted">
            歷史賣出已結算淨損益
          </div>
        </div>

        <div className="card-surface p-4">
          <div className="text-xs font-medium text-muted">股票總市值</div>
          <div className="mt-1.5 flex items-baseline justify-between gap-2">
            <span className="tabular text-xl font-extrabold text-ink">
              {portfolio ? fmtCurrency(portfolio.totalMarketValue) : "--"}
            </span>
          </div>
          <div className="tabular mt-1 text-[11px] text-muted">
            總成本 {portfolio ? fmtCurrency(portfolio.totalCost) : "--"}
          </div>
        </div>
      </div>

      {/* Add Trade Inline Panel */}
      {showAddForm && (
        <section
          aria-label="新增交易紀錄"
          className="card-surface border-accent/40 p-4"
        >
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-bold text-ink">
                {editingTradeId ? "編輯買賣交易紀錄" : "新增買賣交易紀錄"}
              </h2>
              <p className="text-[11px] text-muted">
                支援台股上市（TWSE）、上櫃（TPEx）與美股（US）整股／零股
              </p>
            </div>
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="rounded-lg px-2 py-1 text-xs text-muted hover:bg-elevated hover:text-ink"
            >
              ✕
            </button>
          </div>

          <form onSubmit={handleCreateTrade} className="space-y-4">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
              {/* Stock Search Autocomplete */}
              <div className="relative md:col-span-2">
                <label
                  htmlFor="trade-symbol-input"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  股票代號 / 名稱
                </label>
                <input
                  id="trade-symbol-input"
                  type="text"
                  value={symbolQuery}
                  onFocus={() => setDropdownOpen(true)}
                  onChange={(e) => {
                    setSymbolQuery(e.target.value);
                    setSelectedStock(null);
                    setDropdownOpen(true);
                  }}
                  placeholder="搜尋代號或名稱，例如 2330、0050、AAPL"
                  autoComplete="off"
                  className="w-full rounded-xl border border-line bg-elevated px-3 py-2 text-xs text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none"
                />
                {dropdownOpen && (
                  <div className="absolute left-0 right-0 top-full z-20 mt-1 max-h-56 overflow-y-auto rounded-xl border border-line bg-panel shadow-xl">
                    {searching && (
                      <div className="px-3 py-2 text-[11px] text-muted">
                        搜尋中...
                      </div>
                    )}
                    {!searching && searchResults.length === 0 && (
                      <div className="px-3 py-2 text-[11px] text-muted">
                        查無相符標的，可直接輸入代號送出
                      </div>
                    )}
                    {searchResults.map((st) => {
                      const badge = marketBadge(st.market);
                      return (
                        <button
                          key={st.symbol}
                          type="button"
                          onClick={() => handleSelectStockOption(st)}
                          className="flex w-full items-center justify-between px-3 py-2 text-left text-xs transition hover:bg-elevated"
                        >
                          <span className="flex items-center gap-2">
                            <span className="font-mono font-bold text-ink">
                              {st.symbol}
                            </span>
                            <span className="text-muted">{st.name}</span>
                          </span>
                          {badge && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                            >
                              {badge.label}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Side Toggle */}
              <div>
                <span className="mb-1 block text-[11px] font-semibold text-muted">
                  交易方向
                </span>
                <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-line bg-elevated p-1">
                  <button
                    type="button"
                    onClick={() => setSide("BUY")}
                    className={`rounded-lg py-1.5 text-xs font-bold transition ${
                      side === "BUY"
                        ? "bg-up text-white shadow-sm"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    買進 BUY
                  </button>
                  <button
                    type="button"
                    onClick={() => setSide("SELL")}
                    className={`rounded-lg py-1.5 text-xs font-bold transition ${
                      side === "SELL"
                        ? "bg-down text-white shadow-sm"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    賣出 SELL
                  </button>
                </div>
              </div>

              {/* Traded At */}
              <div>
                <label
                  htmlFor="trade-datetime-input"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  交易時間
                </label>
                <input
                  id="trade-datetime-input"
                  type="datetime-local"
                  value={tradedAt}
                  onChange={(e) => setTradedAt(e.target.value)}
                  className="w-full rounded-xl border border-line bg-elevated px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
              {/* Quantity + Quick Fill Pills */}
              <div>
                <label
                  htmlFor="trade-qty-input"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  股數
                </label>
                <input
                  id="trade-qty-input"
                  type="number"
                  min="0.0001"
                  step="any"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder="1000"
                  className="tabular w-full rounded-xl border border-line bg-elevated px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                />
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {[
                    { label: "1 張 (1,000股)", val: "1000" },
                    { label: "2 張", val: "2000" },
                    { label: "100 股", val: "100" },
                  ].map((pill) => (
                    <button
                      key={pill.val}
                      type="button"
                      onClick={() => setQuantity(pill.val)}
                      className={`rounded-lg border px-2 py-0.5 text-[10px] font-medium transition ${
                        quantity === pill.val
                          ? "border-accent bg-accent/15 text-accent"
                          : "border-line bg-elevated text-muted hover:text-ink"
                      }`}
                    >
                      {pill.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Price */}
              <div>
                <label
                  htmlFor="trade-price-input"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  成交價
                </label>
                <input
                  id="trade-price-input"
                  type="number"
                  min="0.0001"
                  step="any"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="例如 980"
                  className="tabular w-full rounded-xl border border-line bg-elevated px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>

              {/* Optional Fee */}
              <div>
                <label
                  htmlFor="trade-fee-input"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  手續費（選填，留空自動計算）
                </label>
                <input
                  id="trade-fee-input"
                  type="number"
                  min="0"
                  step="any"
                  value={customFee}
                  onChange={(e) => setCustomFee(e.target.value)}
                  placeholder={`預估 ${fmtCurrency(estimate.fee)}`}
                  className="tabular w-full rounded-xl border border-line bg-elevated px-3 py-2 text-xs text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none"
                />
              </div>

              {/* Optional Tax */}
              <div>
                <label
                  htmlFor="trade-tax-input"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  證交稅（選填，留空自動計算）
                </label>
                <input
                  id="trade-tax-input"
                  type="number"
                  min="0"
                  step="any"
                  value={customTax}
                  onChange={(e) => setCustomTax(e.target.value)}
                  placeholder={`預估 ${fmtCurrency(estimate.tax)}`}
                  className="tabular w-full rounded-xl border border-line bg-elevated px-3 py-2 text-xs text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none"
                />
              </div>
            </div>

            {/* Note + Live Fee/Tax Preview */}
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-[1fr_auto] lg:items-end">
              <div>
                <label
                  htmlFor="trade-note-input"
                  className="mb-1 block text-[11px] font-semibold text-muted"
                >
                  備註（選填）
                </label>
                <input
                  id="trade-note-input"
                  type="text"
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="例如：法說會前分批佈局"
                  className="w-full rounded-xl border border-line bg-elevated px-3 py-2 text-xs text-ink placeholder:text-muted/70 focus:border-accent focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-xl border border-line bg-elevated px-3 py-2 text-xs font-medium text-muted hover:text-ink"
                >
                  清除重填
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-accent px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-accentSoft disabled:opacity-50"
                >
                  {submitting
                    ? "送出中..."
                    : editingTradeId
                      ? "儲存變更"
                      : "確認新增交易"}
                </button>
              </div>
            </div>

            {/* Live auto-estimate strip */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/80 bg-elevated/50 px-3 py-2 text-[11px]">
              <span className="text-muted">
                {estimate.isTw
                  ? "台股費用預估：手續費 0.1425% × 6折（最低20元）／ 賣出證交稅 0.3%（ETF 0.1%）"
                  : "非台股標的：預設免台股證交稅與手續費，可自行填寫實際費用"}
              </span>
              <span className="tabular flex flex-wrap items-center gap-3 font-mono text-ink">
                <span>成交金額 {fmtCurrency(estimate.gross)}</span>
                <span>手續費 {fmtCurrency(effectiveFee)}</span>
                <span>證交稅 {fmtCurrency(effectiveTax)}</span>
                <span className="font-bold text-accent">
                  {side === "BUY" ? "預計交割" : "預計入帳"}{" "}
                  {fmtCurrency(netAmount)}
                </span>
              </span>
            </div>

            {formError && (
              <div
                role="alert"
                className="rounded-lg bg-down/15 px-3 py-2 text-xs font-medium text-down"
              >
                {formError}
              </div>
            )}
          </form>
        </section>
      )}

      {/* Donut Chart & Profit/Loss Breakdown */}
      <section className="card-surface p-4">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-ink">盈虧市值占比</h2>
            <p className="text-[11px] text-muted">
              依未實現損益統計獲利與虧損標的金額占比
            </p>
          </div>
          <span className="rounded-lg bg-elevated px-2.5 py-1 font-mono text-[11px] text-muted">
            總持股 {positions.length} 檔
          </span>
        </div>
        <PnlDonut
          winningAmount={displayPortfolio?.winningAmount ?? 0}
          losingAmount={displayPortfolio?.losingAmount ?? 0}
          winningCount={displayPortfolio?.winningCount ?? 0}
          losingCount={displayPortfolio?.losingCount ?? 0}
        />
      </section>

      {/* Sub-tabs & Tables */}
      <section className="card-surface overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
          <div className="flex items-center gap-1.5" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "positions"}
              onClick={() => setSubTab("positions")}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                subTab === "positions"
                  ? "bg-accent/15 text-accent ring-1 ring-accent/30"
                  : "text-muted hover:bg-elevated hover:text-ink"
              }`}
            >
              即時庫存損益 ({positions.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "trades"}
              onClick={() => setSubTab("trades")}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                subTab === "trades"
                  ? "bg-accent/15 text-accent ring-1 ring-accent/30"
                  : "text-muted hover:bg-elevated hover:text-ink"
              }`}
            >
              歷史交易明細 ({sortedTrades.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={subTab === "health"}
              onClick={() => setSubTab("health")}
              className={`rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                subTab === "health"
                  ? "bg-accent text-white shadow-sm ring-1 ring-accent/50"
                  : "border border-accent/30 bg-accent/10 text-accent hover:bg-accent/20"
              }`}
            >
              🏥 庫存健檢與指南
            </button>
          </div>
          {subTab === "positions" && positions.length > 0 && (
            <span className="text-[11px] text-muted">
              點擊任一庫存列可切換至即時看盤
            </span>
          )}
        </div>

        {/* Positions Table */}
        {subTab === "positions" && (
          <div className="overflow-x-auto">
            {positions.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
                <div className="text-sm font-semibold text-ink">
                  尚無庫存持股
                </div>
                <p className="text-xs text-muted">
                  點擊右上角「+ 新增交易」記錄您的第一筆台股或美股交易。
                </p>
                <button
                  type="button"
                  onClick={() => setShowAddForm(true)}
                  className="mt-1 rounded-xl bg-accent/15 px-3.5 py-1.5 text-xs font-semibold text-accent hover:bg-accent hover:text-white"
                >
                  + 新增第一筆交易
                </button>
              </div>
            ) : (
              <table className="w-full min-w-[760px] text-left text-xs">
                <thead className="border-b border-line bg-elevated/50 text-[11px] text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">標的</th>
                    <th className="px-3 py-2.5 text-right font-semibold">
                      庫存股數
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold">
                      均價
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold">
                      現價
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold">
                      今日損益
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold">
                      未實現損益
                    </th>
                    <th className="px-4 py-2.5 text-right font-semibold">
                      市值
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {positions.map((pos) => {
                    const badge = marketBadge(pos.market);
                    const srcBadge = positionSourceBadge(
                      pos.quoteSource,
                      pos.stale,
                    );
                    const todayArrow = trendArrow(pos.todayPnl);
                    const unrealizedArrow = trendArrow(pos.unrealizedPnl);
                    return (
                      <tr
                        key={pos.symbol}
                        onClick={() => handlePositionClick(pos)}
                        className="cursor-pointer transition hover:bg-elevated/60"
                      >
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono font-bold text-ink">
                              {pos.symbol}
                            </span>
                            {badge && (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                            )}
                            {srcBadge && (
                              <span
                                title={
                                  pos.quoteTimestamp
                                    ? `報價時間 ${fmtTime(pos.quoteTimestamp)}`
                                    : undefined
                                }
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${srcBadge.cls}`}
                              >
                                {srcBadge.label}
                              </span>
                            )}
                            {pos.exDividendAdjusted && (
                              <span
                                title={`今日除息參考價 ${fmtPrice(pos.referencePrice ?? pos.prevClose, 2)}（現金股利 ${pos.cashDividendToday ?? 0}）`}
                                className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-300"
                              >
                                除息參考價
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 flex items-center gap-2 text-[11px] text-muted">
                            <span>{pos.name}</span>
                            {pos.quoteTimestamp && (
                              <span className="tabular font-mono text-[10px] text-muted/80">
                                {fmtTime(pos.quoteTimestamp)}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="tabular px-3 py-3 text-right font-mono text-ink">
                          {pos.quantity.toLocaleString("en-US")}
                        </td>
                        <td className="tabular px-3 py-3 text-right font-mono text-muted">
                          {fmtPrice(pos.avgCost, 2)}
                        </td>
                        <td
                          className={`tabular px-3 py-3 text-right font-mono font-semibold ${dirClass(pos.todayPnl)}`}
                        >
                          {fmtPrice(pos.currentPrice, 2)}
                        </td>
                        <td className="tabular px-3 py-3 text-right font-mono">
                          <div
                            className={`inline-flex items-center justify-end gap-0.5 font-semibold ${dirClass(pos.todayPnl)}`}
                          >
                            {todayArrow && (
                              <span aria-hidden="true">{todayArrow}</span>
                            )}
                            <span>{fmtChange(pos.todayPnl, 0)}</span>
                          </div>
                          <div
                            className={`text-[10px] ${dirClass(pos.todayPnlPercent)}`}
                          >
                            {fmtPct(pos.todayPnlPercent)}
                          </div>
                        </td>
                        <td className="tabular px-3 py-3 text-right font-mono">
                          <div
                            className={`inline-flex items-center justify-end gap-0.5 font-semibold ${dirClass(pos.unrealizedPnl)}`}
                          >
                            {unrealizedArrow && (
                              <span aria-hidden="true">{unrealizedArrow}</span>
                            )}
                            <span>{fmtChange(pos.unrealizedPnl, 0)}</span>
                          </div>
                          <div
                            className={`text-[10px] ${dirClass(pos.unrealizedPnlPercent)}`}
                          >
                            {fmtPct(pos.unrealizedPnlPercent)}
                          </div>
                        </td>
                        <td className="tabular px-4 py-3 text-right font-mono font-semibold text-ink">
                          {fmtCurrency(pos.marketValue)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Trades History Table */}
        {subTab === "trades" && (
          <div className="overflow-x-auto">
            {sortedTrades.length === 0 ? (
              <div className="px-4 py-12 text-center text-xs text-muted">
                尚無歷史交易紀錄
              </div>
            ) : (
              <table className="w-full min-w-[820px] text-left text-xs">
                <thead className="border-b border-line bg-elevated/50 text-[11px] text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">交易時間</th>
                    <th className="px-3 py-2.5 font-semibold">標的</th>
                    <th className="px-3 py-2.5 font-semibold">方向</th>
                    <th className="px-3 py-2.5 text-right font-semibold">
                      股數
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold">
                      成交價
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold">
                      手續費
                    </th>
                    <th className="px-3 py-2.5 text-right font-semibold">
                      證交稅
                    </th>
                    <th className="px-3 py-2.5 font-semibold">備註</th>
                    <th className="px-4 py-2.5 text-right font-semibold">
                      操作
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {sortedTrades.map((tr) => {
                    const badge = marketBadge(tr.market);
                    const isBuy = tr.side === "BUY";
                    return (
                      <tr key={tr.id} className="hover:bg-elevated/40">
                        <td className="tabular px-4 py-2.5 font-mono text-[11px] text-muted">
                          {fmtDateTime(tr.tradedAt)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-ink">
                              {tr.symbol}
                            </span>
                            {badge && (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-muted">
                            {tr.name}
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`inline-block rounded-md px-2 py-0.5 text-[10px] font-bold ${
                              isBuy
                                ? "bg-up/15 text-up"
                                : "bg-down/15 text-down"
                            }`}
                          >
                            {isBuy ? "買進 BUY" : "賣出 SELL"}
                          </span>
                        </td>
                        <td className="tabular px-3 py-2.5 text-right font-mono text-ink">
                          {tr.quantity.toLocaleString("en-US")}
                        </td>
                        <td className="tabular px-3 py-2.5 text-right font-mono text-ink">
                          {fmtPrice(tr.price, 2)}
                        </td>
                        <td className="tabular px-3 py-2.5 text-right font-mono text-muted">
                          {fmtCurrency(tr.fee)}
                        </td>
                        <td className="tabular px-3 py-2.5 text-right font-mono text-muted">
                          {fmtCurrency(tr.tax)}
                        </td>
                        <td className="max-w-[180px] truncate px-3 py-2.5 text-muted">
                          {tr.note || "--"}
                        </td>
                        <td className="px-4 py-2.5 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleStartEditTrade(tr)}
                              aria-label={`編輯 ${tr.symbol} 交易紀錄`}
                              className="rounded-lg border border-line px-2.5 py-1 text-[11px] font-medium text-muted transition hover:border-accent/50 hover:bg-accent/10 hover:text-accent"
                            >
                              編輯
                            </button>
                            <button
                              type="button"
                              disabled={deletingId === tr.id}
                              onClick={() => void handleDeleteTrade(tr.id)}
                              aria-label={`刪除 ${tr.symbol} 交易紀錄`}
                              className="rounded-lg border border-line px-2.5 py-1 text-[11px] font-medium text-muted transition hover:border-down/50 hover:bg-down/10 hover:text-down disabled:opacity-50"
                            >
                              {deletingId === tr.id ? "刪除中..." : "刪除"}
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Health Check & Guide Panel */}
        {subTab === "health" && (
          <PortfolioHealthPanel
            health={health}
            loading={healthLoading}
            error={healthError}
            insights={insights}
            insightsLoading={insightsLoading}
            insightsError={insightsError}
            positions={positions}
            onRefresh={() => {
              void loadHealth();
              void loadInsights();
            }}
            onSelectSymbol={handleJumpToLive}
          />
        )}
      </section>
    </div>
  );
}
