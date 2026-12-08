import type { MarketType, QuoteSource } from "../types";

export function fmtPrice(n: number | undefined, scale = 2): string {
  if (n === undefined || Number.isNaN(n)) return "--";
  return n.toLocaleString("en-US", {
    minimumFractionDigits: scale,
    maximumFractionDigits: scale,
  });
}

export function fmtChange(n: number | undefined, scale = 2): string {
  if (n === undefined || Number.isNaN(n)) return "--";
  const sign = n > 0 ? "+" : "";
  return `${sign}${fmtPrice(n, scale)}`;
}

export function fmtPct(n: number | undefined): string {
  if (n === undefined || Number.isNaN(n)) return "--";
  return `${n > 0 ? "+" : ""}${n.toFixed(2)}%`;
}

export function fmtCompact(n: number | undefined): string {
  if (n === undefined || Number.isNaN(n)) return "--";
  return new Intl.NumberFormat("en-US", {
    notation: "compact",
    maximumFractionDigits: 2,
  }).format(n);
}

export function fmtTime(iso: string | undefined): string {
  if (!iso) return "--";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "--";
  return d.toLocaleTimeString("zh-TW", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function dirClass(n: number | undefined): string {
  if (!n) return "text-muted";
  return n > 0 ? "text-up" : "text-down";
}

export function marketBadge(
  market: MarketType | undefined,
): { label: string; cls: string } | null {
  switch (market) {
    case "TWSE":
      return { label: "上市", cls: "bg-blue-500/20 text-blue-300" };
    case "TPEX":
      return { label: "上櫃", cls: "bg-amber-500/20 text-amber-300" };
    case "US":
      return { label: "美股", cls: "bg-purple-500/20 text-purple-300" };
    case "INDEX":
      return { label: "指數", cls: "bg-cyan-500/20 text-cyan-300" };
    default:
      return null;
  }
}

export function sourceBadge(
  source: QuoteSource | undefined,
  stale?: boolean,
): { label: string; cls: string } | null {
  switch (source) {
    case "FUBON_NEO":
      return {
        label: "富邦即時",
        cls: "bg-emerald-500/20 text-emerald-300",
      };
    case "LIVE":
      return { label: "即時", cls: "bg-up/20 text-up" };
    case "CLOSE":
      return { label: "收盤", cls: "bg-slate-500/25 text-slate-300" };
    case "CACHE":
      return {
        label: stale ? "快取(延遲)" : "快取",
        cls: "bg-yellow-500/20 text-yellow-300",
      };
    case "REF":
      return { label: "參考", cls: "bg-orange-500/20 text-orange-300" };
    case "DB":
      return { label: "歷史", cls: "bg-slate-500/25 text-slate-300" };
    case "SIM":
      return { label: "模擬", cls: "bg-indigo-500/20 text-indigo-300" };
    default:
      return null;
  }
}
