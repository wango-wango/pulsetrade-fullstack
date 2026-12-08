import {
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import {
  dirClass,
  fmtChange,
  fmtCompact,
  fmtPct,
  fmtPrice,
  sourceBadge,
} from "../lib/format";
import { subscribeTopic } from "../lib/realtime";
import { useQuote, useStore } from "../store/useStore";
import {
  INTERVALS,
  type Candle,
  type CandleUpdate,
  type ColorMode,
  type QuoteSource,
} from "../types";

function palette(mode: ColorMode) {
  if (mode === "tw") {
    return {
      up: "#ef4444",
      down: "#22c55e",
      volUp: "rgba(239, 68, 68, 0.45)",
      volDown: "rgba(34, 197, 94, 0.45)",
    };
  }
  return {
    up: "#26a69a",
    down: "#ef5350",
    volUp: "rgba(38, 166, 154, 0.45)",
    volDown: "rgba(239, 83, 80, 0.45)",
  };
}

export interface ChartPanelProps {
  /** Optional override (e.g. when viewing a market index chart on 大盤 page). */
  symbolOverride?: string;
  titleOverride?: string;
  priceScaleOverride?: number;
  quoteOverride?: {
    price: number;
    change: number;
    changePercent: number;
    source?: QuoteSource;
    stale?: boolean;
  };
  /** Hide the top symbol/price header when rendered inside StockDetail. */
  hideHeader?: boolean;
}

export function ChartPanel({
  symbolOverride,
  titleOverride,
  priceScaleOverride,
  quoteOverride,
  hideHeader = false,
}: ChartPanelProps = {}) {
  const selected = useStore((s) => s.selected);
  const symbol = symbolOverride ?? selected;
  const interval = useStore((s) => s.interval);
  const setInterval_ = useStore((s) => s.setInterval);
  const colorMode = useStore((s) => s.colorMode);
  const theme = useStore((s) => s.theme);
  const stock = useStore((s) => s.stocks.find((x) => x.symbol === symbol));
  const storeQuote = useQuote(symbol);
  const quote = quoteOverride ?? storeQuote;
  const scale = priceScaleOverride ?? stock?.priceScale ?? 2;

  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const candles = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const volume = useRef<ISeriesApi<"Histogram"> | null>(null);
  const candleDataRef = useRef<Candle[]>([]);
  const colorModeRef = useRef<ColorMode>(colorMode);
  colorModeRef.current = colorMode;

  const lastTime = useRef(0);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [hoverBar, setHoverBar] = useState<{
    candle: Candle;
    pct: number;
  } | null>(null);

  // Create chart once.
  useEffect(() => {
    if (!el.current) return;
    const p = palette(colorModeRef.current);
    const isDark = theme === "dark";
    const c = createChart(el.current, {
      autoSize: true,
      layout: {
        background: {
          type: ColorType.Solid,
          color: isDark ? "#161c36" : "#ffffff",
        },
        textColor: isDark ? "#b4c0e0" : "#475569",
        fontSize: 12,
      },
      grid: {
        vertLines: {
          color: isDark ? "rgba(148, 163, 184, 0.14)" : "#e2e8f0",
        },
        horzLines: {
          color: isDark ? "rgba(148, 163, 184, 0.14)" : "#e2e8f0",
        },
      },
      crosshair: {
        mode: CrosshairMode.Magnet,
        vertLine: {
          width: 1,
          color: isDark
            ? "rgba(124, 140, 248, 0.75)"
            : "rgba(79, 70, 229, 0.65)",
          style: LineStyle.Dashed,
          labelVisible: true,
          labelBackgroundColor: isDark ? "#283158" : "#4f46e5",
        },
        horzLine: {
          width: 1,
          color: isDark
            ? "rgba(124, 140, 248, 0.75)"
            : "rgba(79, 70, 229, 0.65)",
          style: LineStyle.Dashed,
          labelVisible: true,
          labelBackgroundColor: isDark ? "#283158" : "#4f46e5",
        },
      },
      rightPriceScale: { borderColor: isDark ? "#313c6b" : "#cbd5e1" },
      timeScale: {
        borderColor: isDark ? "#313c6b" : "#cbd5e1",
        timeVisible: true,
        fixLeftEdge: true,
        fixRightEdge: true,
        lockVisibleTimeRangeOnResize: true,
        minBarSpacing: 4,
        barSpacing: 10,
        rightOffset: 2,
      },
    });
    const cs = c.addCandlestickSeries({
      upColor: p.up,
      downColor: p.down,
      borderVisible: false,
      wickUpColor: p.up,
      wickDownColor: p.down,
    });
    const vs = c.addHistogramSeries({
      priceFormat: { type: "volume" },
      priceScaleId: "vol",
    });
    c.priceScale("vol").applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
    cs.priceScale().applyOptions({ scaleMargins: { top: 0.12, bottom: 0.22 } });

    c.subscribeCrosshairMove((param) => {
      const list = candleDataRef.current;
      if (list.length === 0) return;
      if (!param.time || typeof param.time !== "number") {
        const last = list[list.length - 1];
        const prev = list.length > 1 ? list[list.length - 2] : null;
        const base = prev ? prev.close : last.open;
        setHoverBar({
          candle: last,
          pct: base > 0 ? ((last.close - base) / base) * 100 : 0,
        });
        return;
      }
      const idx = list.findIndex((bar) => bar.time === param.time);
      if (idx >= 0) {
        const bar = list[idx];
        const prev = idx > 0 ? list[idx - 1] : null;
        const base = prev ? prev.close : bar.open;
        setHoverBar({
          candle: bar,
          pct: base > 0 ? ((bar.close - base) / base) * 100 : 0,
        });
      }
    });

    chart.current = c;
    candles.current = cs;
    volume.current = vs;
    return () => {
      c.remove();
      chart.current = candles.current = volume.current = null;
    };
  }, [theme]);

  // Re-apply colors when colorMode toggles (台股紅漲 / 美股綠漲).
  useEffect(() => {
    const p = palette(colorMode);
    candles.current?.applyOptions({
      upColor: p.up,
      downColor: p.down,
      wickUpColor: p.up,
      wickDownColor: p.down,
    });
    if (candleDataRef.current.length > 0) {
      volume.current?.setData(
        candleDataRef.current.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? p.volUp : p.volDown,
        })),
      );
    }
  }, [colorMode]);

  // Precision follows the symbol's priceScale (e.g. 0 or 2 for TWSE).
  useEffect(() => {
    candles.current?.applyOptions({
      priceFormat: {
        type: "price",
        precision: scale,
        minMove: 1 / 10 ** scale,
      },
    });
  }, [scale, symbol]);

  // Load history + subscribe to live candle updates. Updates bypass React.
  useEffect(() => {
    let cancelled = false;
    let ready = false;
    const buffered: CandleUpdate[] = [];
    lastTime.current = 0;
    candleDataRef.current = [];
    setLoading(true);
    setErr(null);

    const apply = (u: Candle) => {
      if (u.time < lastTime.current) return; // lightweight-charts throws on older bars
      const p = palette(colorModeRef.current);
      lastTime.current = u.time;
      const existing = candleDataRef.current;
      if (
        existing.length > 0 &&
        existing[existing.length - 1].time === u.time
      ) {
        existing[existing.length - 1] = u;
      } else {
        existing.push(u);
      }
      const time = u.time as UTCTimestamp;
      candles.current?.update({
        time,
        open: u.open,
        high: u.high,
        low: u.low,
        close: u.close,
      });
      volume.current?.update({
        time,
        value: u.volume,
        color: u.close >= u.open ? p.volUp : p.volDown,
      });
    };

    // Subscribe first, buffer until history arrives, so no gap.
    const off = subscribeTopic(`/topic/candles/${symbol}/${interval}`, (b) => {
      const u = b as CandleUpdate;
      if (u.symbol !== symbol || u.interval !== interval) return;
      if (!ready) buffered.push(u);
      else apply(u);
    });

    api
      .candles(symbol, interval, 300)
      .then((r) => {
        if (cancelled) return;
        const p = palette(colorModeRef.current);
        const cs = r.candles;
        candleDataRef.current = [...cs];
        candles.current?.setData(
          cs.map((c) => ({
            time: c.time as UTCTimestamp,
            open: c.open,
            high: c.high,
            low: c.low,
            close: c.close,
          })),
        );
        volume.current?.setData(
          cs.map((c) => ({
            time: c.time as UTCTimestamp,
            value: c.volume,
            color: c.close >= c.open ? p.volUp : p.volDown,
          })),
        );
        lastTime.current = cs.length ? cs[cs.length - 1].time : 0;
        if (cs.length > 0) {
          const last = cs[cs.length - 1];
          const prev = cs.length > 1 ? cs[cs.length - 2] : null;
          const base = prev ? prev.close : last.open;
          setHoverBar({
            candle: last,
            pct: base > 0 ? ((last.close - base) / base) * 100 : 0,
          });
        } else {
          setHoverBar(null);
        }
        ready = true;
        buffered.forEach(apply);
        if (cs.length > 100) {
          chart.current?.timeScale().setVisibleLogicalRange({
            from: Math.max(0, cs.length - 85),
            to: cs.length + 2,
          });
        } else {
          chart.current?.timeScale().fitContent();
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) setErr(e instanceof Error ? e.message : "載入失敗");
      })
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
      off();
    };
  }, [symbol, interval]);

  const src = sourceBadge(quote?.source, quote?.stale);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2">
        {!hideHeader ? (
          <div className="flex flex-wrap items-baseline gap-2.5">
            <span className="text-base font-semibold">{symbol}</span>
            <span className="text-sm text-muted">
              {titleOverride ?? stock?.name}
            </span>
            <span className="tabular font-mono text-lg font-medium">
              {fmtPrice(quote?.price, scale)}
            </span>
            <span
              className={`tabular text-xs font-mono ${dirClass(quote?.change)}`}
            >
              {quote ? fmtChange(quote.change, scale) : ""}{" "}
              {fmtPct(quote?.changePercent)}
            </span>
            {src && (
              <span className={`rounded px-1.5 py-0.5 text-[10px] ${src.cls}`}>
                {src.label}
              </span>
            )}
          </div>
        ) : (
          <div className="text-xs text-muted">K 線走勢圖</div>
        )}

        <div className="flex items-center gap-2">
          {(interval === "15m" || interval === "1H") && (
            <span className="hidden text-[11px] text-amber-300/80 sm:inline">
              盤中分K僅涵蓋系統啟動後聚合之資料
            </span>
          )}
          <div className="flex gap-1">
            {INTERVALS.map((i) => (
              <button
                key={i}
                type="button"
                onClick={() => setInterval_(i)}
                className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                  i === interval
                    ? "bg-up/20 text-up"
                    : "text-muted hover:bg-white/5"
                }`}
              >
                {i}
              </button>
            ))}
          </div>
        </div>
      </div>

      {(interval === "15m" || interval === "1H") && (
        <div className="border-b border-line/60 bg-amber-500/5 px-4 py-1 text-[11px] text-amber-300/80 sm:hidden">
          盤中分K僅涵蓋系統啟動後聚合之資料
        </div>
      )}

      <div className="relative min-h-[440px] flex-1">
        {hoverBar && (
          <div className="pointer-events-none absolute left-2 top-1.5 z-10 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-lg bg-panel/85 px-2.5 py-1 font-mono text-[11px] backdrop-blur-sm">
            <span>
              <span className="text-muted">開</span>{" "}
              <span className="text-ink">
                {hoverBar.candle.open.toFixed(scale)}
              </span>
            </span>
            <span>
              <span className="text-muted">高</span>{" "}
              <span className="text-ink">
                {hoverBar.candle.high.toFixed(scale)}
              </span>
            </span>
            <span>
              <span className="text-muted">低</span>{" "}
              <span className="text-ink">
                {hoverBar.candle.low.toFixed(scale)}
              </span>
            </span>
            <span>
              <span className="text-muted">收</span>{" "}
              <span className={`font-semibold ${dirClass(hoverBar.pct)}`}>
                {hoverBar.candle.close.toFixed(scale)}
              </span>
            </span>
            <span className={`font-semibold ${dirClass(hoverBar.pct)}`}>
              {fmtPct(hoverBar.pct)}
            </span>
            <span>
              <span className="text-muted">量</span>{" "}
              <span className="text-ink">
                {fmtCompact(hoverBar.candle.volume)}
              </span>
            </span>
          </div>
        )}
        <div ref={el} className="absolute inset-0" />
        {loading && (
          <div className="absolute left-3 top-3 rounded bg-bg/80 px-2 py-1 text-xs text-muted">
            載入 K 線中…
          </div>
        )}
        {err && (
          <div className="absolute left-3 top-3 rounded bg-bg/80 px-2 py-1 text-xs text-down">
            {err}
          </div>
        )}
      </div>
    </div>
  );
}
