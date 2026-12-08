import { dirClass, fmtChange, fmtPct, fmtPrice } from "../lib/format";
import { calcVWAP, formatCandleDate } from "../lib/indicators";
import { useQuote, useStore } from "../store/useStore";
import type { Candle } from "../types";

export interface KpiRibbonProps {
  symbol: string;
  candles: Candle[];
}

export function KpiRibbon({ symbol, candles }: KpiRibbonProps) {
  const quote = useQuote(symbol);
  const stock = useStore((s) => s.stocks.find((x) => x.symbol === symbol));
  const scale = stock?.priceScale ?? 2;

  const last = candles[candles.length - 1];
  const prev = candles[candles.length - 2];

  const price = quote?.price ?? last?.close;
  const open = quote?.open ?? last?.open;
  const high = quote?.high ?? last?.high;
  const low = quote?.low ?? last?.low;
  const change =
    quote?.change ?? (last && prev ? last.close - prev.close : undefined);
  const changePct =
    quote?.changePercent ??
    (last && prev && prev.close > 0
      ? ((last.close - prev.close) / prev.close) * 100
      : undefined);

  const rawVol = quote?.volume || last?.volume || 0;
  const isTw =
    stock?.market === "TWSE" ||
    stock?.market === "TPEX" ||
    /^\d{4}/.test(symbol);
  const volLots = isTw ? Math.round(rawVol / 1000) : rawVol;
  const volLabel = isTw ? "成交量 (張)" : "成交量 (股)";
  const latestDate = last ? formatCandleDate(last.time) : "--";
  const vwap20 = calcVWAP(candles, 20);

  const items: {
    label: string;
    value: string;
    cls?: string;
    hint?: string;
  }[] = [
    {
      label: "今日收盤 / 現價",
      value: fmtPrice(price, scale),
      cls: dirClass(change),
      hint: "最新即時成交價或最近交易日收盤價",
    },
    {
      label: "今日漲跌",
      value: fmtChange(change, scale),
      cls: dirClass(change),
      hint: "相較前一個交易日收盤價的價差",
    },
    {
      label: "今日漲幅",
      value: fmtPct(changePct),
      cls: dirClass(change),
      hint: "單日漲跌百分比（台股漲跌幅上限 ±10%）",
    },
    {
      label: volLabel,
      value: volLots > 0 ? volLots.toLocaleString("en-US") : "--",
      hint: isTw ? "台股 1 張 = 1,000 股" : "當日累計成交股數",
    },
    {
      label: "開盤",
      value: fmtPrice(open, scale),
    },
    {
      label: "最高",
      value: fmtPrice(high, scale),
      cls: "text-up/90",
    },
    {
      label: "最低",
      value: fmtPrice(low, scale),
      cls: "text-down/90",
    },
    {
      label: "最新交易日",
      value: latestDate,
    },
    {
      label: "資料筆數",
      value: candles.length > 0 ? `${candles.length} 筆` : "--",
    },
    {
      label: "20日均價 (VWAP)",
      value: vwap20 !== null ? fmtPrice(vwap20, scale) : "--",
      cls:
        vwap20 !== null && price !== undefined
          ? price >= vwap20
            ? "text-up"
            : "text-down"
          : undefined,
      hint: "近 20 日成交量加權平均成本線",
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5 xl:grid-cols-10">
      {items.map((item) => (
        <div
          key={item.label}
          title={item.hint}
          className="card-surface flex flex-col justify-between px-3 py-2.5"
        >
          <span className="truncate text-[11px] text-muted">{item.label}</span>
          <span
            className={`tabular mt-1 truncate font-mono text-sm font-bold ${item.cls ?? "text-ink"}`}
          >
            {item.value}
          </span>
        </div>
      ))}
    </div>
  );
}
