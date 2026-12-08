import {
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  type IChartApi,
  type SeriesMarker,
  type UTCTimestamp,
} from "lightweight-charts";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fmtCompact, fmtPct } from "../lib/format";
import {
  calcBollinger,
  calcSMA,
  calcVWAP,
  detectPatterns,
  detectSupportResistance,
} from "../lib/indicators";
import { useStore } from "../store/useStore";
import type { Candle } from "../types";

export interface MainCandleChartProps {
  candles: Candle[];
  priceScale?: number;
  height?: number;
  showMA?: boolean;
  maPeriods?: number[];
  showBollinger?: boolean;
  showLevels?: boolean;
  showPatterns?: boolean;
  showVWAP?: boolean;
  showVWAPBands?: boolean;
  showPOC?: boolean;
  showOpenBaseline?: boolean;
  showSignals?: boolean;
  timeVisible?: boolean;
}

export function computeRollingVWAP(
  candles: Candle[],
  window = 20,
): {
  vwap: (number | null)[];
  upper2: (number | null)[];
  lower2: (number | null)[];
} {
  const vwap: (number | null)[] = [];
  const upper2: (number | null)[] = [];
  const lower2: (number | null)[] = [];
  for (let i = 0; i < candles.length; i++) {
    const start = Math.max(0, i - window + 1);
    let pvSum = 0;
    let vSum = 0;
    const typicals: number[] = [];
    for (let j = start; j <= i; j++) {
      const c = candles[j];
      const tp = (c.high + c.low + c.close) / 3;
      typicals.push(tp);
      const vol = c.volume > 0 ? c.volume : 1;
      pvSum += tp * vol;
      vSum += vol;
    }
    if (vSum <= 0) {
      vwap.push(null);
      upper2.push(null);
      lower2.push(null);
      continue;
    }
    const mean = pvSum / vSum;
    let varSum = 0;
    for (let j = start; j <= i; j++) {
      const c = candles[j];
      const tp = (c.high + c.low + c.close) / 3;
      const vol = c.volume > 0 ? c.volume : 1;
      varSum += vol * (tp - mean) ** 2;
    }
    const std = Math.sqrt(varSum / vSum);
    vwap.push(mean);
    upper2.push(mean + 2 * std);
    lower2.push(mean - 2 * std);
  }
  return { vwap, upper2, lower2 };
}

export function computePOCPrice(candles: Candle[], bins = 24): number | null {
  if (candles.length === 0) return null;
  const slice = candles.slice(-90);
  let minP = Infinity;
  let maxP = -Infinity;
  for (const c of slice) {
    if (c.low < minP) minP = c.low;
    if (c.high > maxP) maxP = c.high;
  }
  if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
    return slice[slice.length - 1]?.close ?? null;
  }
  const step = (maxP - minP) / bins;
  const volByBin = new Array<number>(bins).fill(0);
  for (const c of slice) {
    const tp = (c.high + c.low + c.close) / 3;
    const idx = Math.min(bins - 1, Math.max(0, Math.floor((tp - minP) / step)));
    volByBin[idx] += c.volume > 0 ? c.volume : 1;
  }
  let bestIdx = 0;
  for (let i = 1; i < bins; i++) {
    if (volByBin[i] > volByBin[bestIdx]) bestIdx = i;
  }
  return minP + (bestIdx + 0.5) * step;
}

function formatCandleTime(sec: number, timeVisible: boolean): string {
  const d = new Date(sec * 1000);
  if (Number.isNaN(d.getTime())) return "";
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  if (!timeVisible) return `${yyyy}-${mm}-${dd}`;
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${mm}/${dd} ${hh}:${min}`;
}

export function MainCandleChart({
  candles,
  priceScale = 2,
  height = 460,
  showMA = true,
  maPeriods,
  showBollinger = true,
  showLevels = true,
  showPatterns = false,
  showVWAP = false,
  showVWAPBands = false,
  showPOC = false,
  showOpenBaseline = false,
  showSignals = false,
  timeVisible = false,
}: MainCandleChartProps) {
  const colorMode = useStore((s) => s.colorMode);
  const theme = useStore((s) => s.theme);
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const effectiveHeight = expanded ? Math.max(680, height + 180) : height;

  const { ma5, ma10, ma20, timeToIdx } = useMemo(() => {
    const map = new Map<number, number>();
    candles.forEach((c, i) => map.set(c.time, i));
    return {
      ma5: calcSMA(candles, 5),
      ma10: calcSMA(candles, 10),
      ma20: calcSMA(candles, 20),
      timeToIdx: map,
    };
  }, [candles]);

  const applyDefaultRange = useCallback((chart: IChartApi, count: number) => {
    if (count > 100) {
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, count - 85),
        to: count + 2,
      });
    } else {
      chart.timeScale().fitContent();
    }
  }, []);

  const handleZoomIn = useCallback(() => {
    const chart = chartRef.current;
    if (!chart || candles.length === 0) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const span = range.to - range.from;
    const nextSpan = Math.max(12, span * 0.72);
    const nextFrom = Math.max(0, range.to - nextSpan);
    chart.timeScale().setVisibleLogicalRange({ from: nextFrom, to: range.to });
  }, [candles.length]);

  const handleZoomOut = useCallback(() => {
    const chart = chartRef.current;
    if (!chart || candles.length === 0) return;
    const range = chart.timeScale().getVisibleLogicalRange();
    if (!range) return;
    const span = range.to - range.from;
    const maxSpan = candles.length + 2;
    const nextSpan = Math.min(maxSpan, span * 1.38);
    const nextTo = Math.min(candles.length + 2, range.to);
    const nextFrom = Math.max(0, nextTo - nextSpan);
    chart.timeScale().setVisibleLogicalRange({ from: nextFrom, to: nextTo });
  }, [candles.length]);

  const handleResetView = useCallback(() => {
    const chart = chartRef.current;
    if (!chart || candles.length === 0) return;
    applyDefaultRange(chart, candles.length);
  }, [candles.length, applyDefaultRange]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || candles.length === 0) return;

    const isDark = theme === "dark";
    const up = colorMode === "tw" ? "#f05252" : "#26a69a";
    const down = colorMode === "tw" ? "#22c55e" : "#ef5350";
    const volUp =
      colorMode === "tw"
        ? "rgba(240, 82, 82, 0.35)"
        : "rgba(38, 166, 154, 0.35)";
    const volDown =
      colorMode === "tw"
        ? "rgba(34, 197, 94, 0.35)"
        : "rgba(239, 83, 80, 0.35)";

    const chart = createChart(el, {
      autoSize: true,
      height: effectiveHeight,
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
      rightPriceScale: {
        borderColor: isDark ? "#313c6b" : "#cbd5e1",
      },
      timeScale: {
        borderColor: isDark ? "#313c6b" : "#cbd5e1",
        timeVisible,
        fixLeftEdge: true,
        fixRightEdge: true,
        lockVisibleTimeRangeOnResize: true,
        minBarSpacing: 4,
        barSpacing: 10,
        rightOffset: 2,
      },
    });
    chartRef.current = chart;

    const candleSeries = chart.addCandlestickSeries({
      upColor: up,
      downColor: down,
      borderVisible: false,
      wickUpColor: up,
      wickDownColor: down,
      priceFormat: {
        type: "price",
        precision: priceScale,
        minMove: 1 / 10 ** priceScale,
      },
    });

    candleSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );
    candleSeries.priceScale().applyOptions({
      scaleMargins: { top: 0.12, bottom: 0.24 },
    });

    // Volume histogram
    const volSeries = chart.addHistogramSeries({
      priceFormat: { type: "volume" },
      priceScaleId: "vol",
    });
    chart.priceScale("vol").applyOptions({
      scaleMargins: { top: 0.8, bottom: 0 },
    });
    volSeries.setData(
      candles.map((c) => ({
        time: c.time as UTCTimestamp,
        value: c.volume,
        color: c.close >= c.open ? volUp : volDown,
      })),
    );

    // Moving Averages
    if (showMA) {
      const allMaConfigs: { period: number; color: string; width: 1 | 2 }[] = [
        { period: 5, color: "#f59e0b", width: 1 },
        { period: 10, color: "#38bdf8", width: 1 },
        { period: 20, color: "#a855f7", width: 2 },
        { period: 60, color: "#ec4899", width: 1 },
      ];
      const activePeriods = maPeriods ? new Set(maPeriods) : null;
      const maConfigs = activePeriods
        ? allMaConfigs.filter((c) => activePeriods.has(c.period))
        : allMaConfigs;

      for (const cfg of maConfigs) {
        const vals = calcSMA(candles, cfg.period);
        const pts = vals
          .map((v, i) =>
            v !== null
              ? { time: candles[i].time as UTCTimestamp, value: v }
              : null,
          )
          .filter(
            (x): x is { time: UTCTimestamp; value: number } => x !== null,
          );
        if (pts.length > 0) {
          const line = chart.addLineSeries({
            color: cfg.color,
            lineWidth: cfg.width,
            priceLineVisible: false,
            lastValueVisible: false,
          });
          line.setData(pts);
        }
      }
    }

    // Rolling VWAP & ±2σ Bands
    if (showVWAP || showVWAPBands) {
      const rv = computeRollingVWAP(candles, 20);
      if (showVWAP) {
        const vwapPts = rv.vwap
          .map((v, i) =>
            v !== null
              ? { time: candles[i].time as UTCTimestamp, value: v }
              : null,
          )
          .filter(
            (x): x is { time: UTCTimestamp; value: number } => x !== null,
          );
        if (vwapPts.length > 0) {
          chart
            .addLineSeries({
              color: "#38bdf8",
              lineWidth: 2,
              priceLineVisible: false,
              lastValueVisible: true,
              title: "VWAP",
            })
            .setData(vwapPts);
        }
      }
      if (showVWAPBands) {
        const upPts = rv.upper2
          .map((v, i) =>
            v !== null
              ? { time: candles[i].time as UTCTimestamp, value: v }
              : null,
          )
          .filter(
            (x): x is { time: UTCTimestamp; value: number } => x !== null,
          );
        const loPts = rv.lower2
          .map((v, i) =>
            v !== null
              ? { time: candles[i].time as UTCTimestamp, value: v }
              : null,
          )
          .filter(
            (x): x is { time: UTCTimestamp; value: number } => x !== null,
          );
        if (upPts.length > 0) {
          chart
            .addLineSeries({
              color: "rgba(56, 189, 248, 0.55)",
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              priceLineVisible: false,
              lastValueVisible: false,
            })
            .setData(upPts);
        }
        if (loPts.length > 0) {
          chart
            .addLineSeries({
              color: "rgba(56, 189, 248, 0.55)",
              lineWidth: 1,
              lineStyle: LineStyle.Dotted,
              priceLineVisible: false,
              lastValueVisible: false,
            })
            .setData(loPts);
        }
      }
    }

    // Bollinger Bands
    if (showBollinger) {
      const bb = calcBollinger(candles, 20, 2);
      const upperPts = bb.upper
        .map((v, i) =>
          v !== null
            ? { time: candles[i].time as UTCTimestamp, value: v }
            : null,
        )
        .filter((x): x is { time: UTCTimestamp; value: number } => x !== null);
      const lowerPts = bb.lower
        .map((v, i) =>
          v !== null
            ? { time: candles[i].time as UTCTimestamp, value: v }
            : null,
        )
        .filter((x): x is { time: UTCTimestamp; value: number } => x !== null);

      if (upperPts.length > 0) {
        chart
          .addLineSeries({
            color: "rgba(124, 140, 248, 0.55)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            priceLineVisible: false,
            lastValueVisible: false,
          })
          .setData(upperPts);
      }
      if (lowerPts.length > 0) {
        chart
          .addLineSeries({
            color: "rgba(124, 140, 248, 0.55)",
            lineWidth: 1,
            lineStyle: LineStyle.Dashed,
            priceLineVisible: false,
            lastValueVisible: false,
          })
          .setData(lowerPts);
      }
    }

    // Support / Resistance / VWAP horizontal price lines
    if (showLevels) {
      const sr = detectSupportResistance(candles, 60);
      const vwap = calcVWAP(candles, 20);
      if (sr.resistance > 0) {
        candleSeries.createPriceLine({
          price: sr.resistance,
          color: "rgba(240, 82, 82, 0.7)",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: "壓力",
        });
      }
      if (sr.support > 0) {
        candleSeries.createPriceLine({
          price: sr.support,
          color: "rgba(34, 197, 94, 0.7)",
          lineWidth: 1,
          lineStyle: LineStyle.Dotted,
          axisLabelVisible: true,
          title: "支撐",
        });
      }
      if (vwap !== null && !showVWAP) {
        candleSeries.createPriceLine({
          price: vwap,
          color: "rgba(124, 140, 248, 0.85)",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "VWAP",
        });
      }
    }

    // Point of Control (POC) horizontal line
    if (showPOC) {
      const poc = computePOCPrice(candles);
      if (poc !== null) {
        candleSeries.createPriceLine({
          price: poc,
          color: "#f59e0b",
          lineWidth: 2,
          lineStyle: LineStyle.Dashed,
          axisLabelVisible: true,
          title: "POC 爆量換手",
        });
      }
    }

    // Open baseline horizontal line
    if (showOpenBaseline && candles.length > 0) {
      const refIdx = Math.max(0, candles.length - Math.min(20, candles.length));
      const openBase = candles[refIdx].open;
      candleSeries.createPriceLine({
        price: openBase,
        color: isDark ? "rgba(148, 163, 184, 0.75)" : "rgba(71, 85, 105, 0.7)",
        lineWidth: 1,
        lineStyle: LineStyle.LargeDashed,
        axisLabelVisible: true,
        title: "開盤基準",
      });
    }

    // Markers (Pattern markers and/or WarRoom multi/short signals)
    const markers: SeriesMarker<UTCTimestamp>[] = [];
    if (showPatterns) {
      const patterns = detectPatterns(candles).slice(-12);
      for (const p of patterns) {
        markers.push({
          time: p.time as UTCTimestamp,
          position: p.signal === "bearish" ? "aboveBar" : "belowBar",
          color:
            p.signal === "bullish"
              ? up
              : p.signal === "bearish"
                ? down
                : "#f59e0b",
          shape:
            p.signal === "bullish"
              ? "arrowUp"
              : p.signal === "bearish"
                ? "arrowDown"
                : "circle",
          text: p.name,
        });
      }
    }
    if (showSignals) {
      for (let i = 20; i < candles.length; i++) {
        const prev5 = ma5[i - 1];
        const prev20 = ma20[i - 1];
        const cur5 = ma5[i];
        const cur20 = ma20[i];
        if (
          prev5 !== null &&
          prev20 !== null &&
          cur5 !== null &&
          cur20 !== null
        ) {
          if (prev5 <= prev20 && cur5 > cur20) {
            markers.push({
              time: candles[i].time as UTCTimestamp,
              position: "belowBar",
              color: up,
              shape: "arrowUp",
              text: "多訊",
            });
          } else if (prev5 >= prev20 && cur5 < cur20) {
            markers.push({
              time: candles[i].time as UTCTimestamp,
              position: "aboveBar",
              color: down,
              shape: "arrowDown",
              text: "空訊",
            });
          }
        }
      }
    }
    if (markers.length > 0) {
      markers.sort((a, b) => Number(a.time) - Number(b.time));
      candleSeries.setMarkers(markers);
    }

    // Crosshair hover readout subscription
    chart.subscribeCrosshairMove((param) => {
      if (!param.time || typeof param.time !== "number") {
        setHoveredIdx(null);
        return;
      }
      const idx = timeToIdx.get(param.time);
      setHoveredIdx(idx !== undefined ? idx : null);
    });

    applyDefaultRange(chart, candles.length);

    return () => {
      chart.remove();
      chartRef.current = null;
    };
  }, [
    candles,
    priceScale,
    effectiveHeight,
    showMA,
    maPeriods,
    showBollinger,
    showLevels,
    showPatterns,
    showVWAP,
    showVWAPBands,
    showPOC,
    showOpenBaseline,
    showSignals,
    timeVisible,
    colorMode,
    theme,
    ma5,
    ma20,
    timeToIdx,
    applyDefaultRange,
  ]);

  if (candles.length === 0) {
    return (
      <div
        style={{ height: effectiveHeight }}
        className="flex items-center justify-center rounded-xl border border-dashed border-line text-xs text-muted"
      >
        尚無 K 線資料
      </div>
    );
  }

  const activeIdx =
    hoveredIdx !== null && hoveredIdx >= 0 && hoveredIdx < candles.length
      ? hoveredIdx
      : candles.length - 1;
  const activeCandle = candles[activeIdx];
  const prevCandle = activeIdx > 0 ? candles[activeIdx - 1] : null;
  const refClose = prevCandle ? prevCandle.close : activeCandle.open;
  const pctChange =
    refClose > 0 ? ((activeCandle.close - refClose) / refClose) * 100 : 0;
  const activeMa5 = ma5[activeIdx];
  const activeMa10 = ma10[activeIdx];
  const activeMa20 = ma20[activeIdx];

  return (
    <div className="space-y-2">
      {/* Toolbar: Legend + Zoom/Reset/Expand controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
          {showMA && (
            <>
              {(!maPeriods || maPeriods.includes(5)) && (
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-full bg-amber-400" />
                  MA5
                </span>
              )}
              {(!maPeriods || maPeriods.includes(10)) && (
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-full bg-sky-400" />
                  MA10
                </span>
              )}
              {(!maPeriods || maPeriods.includes(20)) && (
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-full bg-purple-400" />
                  MA20
                </span>
              )}
              {(!maPeriods || maPeriods.includes(60)) && (
                <span className="flex items-center gap-1">
                  <span className="inline-block h-2 w-2 rounded-full bg-pink-400" />
                  MA60
                </span>
              )}
            </>
          )}
          {showBollinger && (
            <span className="flex items-center gap-1">
              <span className="inline-block h-0.5 w-3 border-t border-dashed border-accent" />
              布林通道 (20,2)
            </span>
          )}
          {showVWAP && (
            <span className="flex items-center gap-1">
              <span className="inline-block h-0.5 w-3 bg-sky-400" />
              VWAP
            </span>
          )}
          {showPOC && (
            <span className="flex items-center gap-1">
              <span className="inline-block h-0.5 w-3 border-t-2 border-dashed border-amber-400" />
              POC
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleZoomIn}
            title="放大 K 線"
            className="rounded-lg border border-line bg-elevated px-2 py-1 text-[11px] font-medium text-ink transition hover:border-accent/60 hover:text-accent"
          >
            + 放大
          </button>
          <button
            type="button"
            onClick={handleZoomOut}
            title="縮小 K 線"
            className="rounded-lg border border-line bg-elevated px-2 py-1 text-[11px] font-medium text-ink transition hover:border-accent/60 hover:text-accent"
          >
            - 縮小
          </button>
          <button
            type="button"
            onClick={handleResetView}
            title="重置視角"
            className="rounded-lg border border-line bg-elevated px-2 py-1 text-[11px] font-medium text-ink transition hover:border-accent/60 hover:text-accent"
          >
            ↺ 重置視角
          </button>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            title={expanded ? "還原高度" : "展開高度"}
            className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition ${
              expanded
                ? "border-accent bg-accent/15 text-accent"
                : "border-line bg-elevated text-ink hover:border-accent/60 hover:text-accent"
            }`}
          >
            {expanded ? "⛶ 還原" : "⛶ 展開"}
          </button>
        </div>
      </div>

      {/* Chart Canvas with live OHLCV hover readout bar */}
      <div className="relative w-full overflow-hidden rounded-xl border border-line/60">
        <div
          aria-label="K線即時讀值"
          className="pointer-events-none absolute left-2 top-1.5 z-10 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 rounded-lg bg-panel/85 px-2.5 py-1 font-mono text-[11px] backdrop-blur-sm"
        >
          <span className="text-muted">
            {formatCandleTime(activeCandle.time, timeVisible)}
          </span>
          <span>
            <span className="text-muted">開</span>{" "}
            <span className="text-ink">
              {activeCandle.open.toFixed(priceScale)}
            </span>
          </span>
          <span>
            <span className="text-muted">高</span>{" "}
            <span className="text-ink">
              {activeCandle.high.toFixed(priceScale)}
            </span>
          </span>
          <span>
            <span className="text-muted">低</span>{" "}
            <span className="text-ink">
              {activeCandle.low.toFixed(priceScale)}
            </span>
          </span>
          <span>
            <span className="text-muted">收</span>{" "}
            <span
              className={
                pctChange > 0
                  ? "font-semibold text-up"
                  : pctChange < 0
                    ? "font-semibold text-down"
                    : "font-semibold text-ink"
              }
            >
              {activeCandle.close.toFixed(priceScale)}
            </span>
          </span>
          <span
            className={
              pctChange > 0
                ? "font-semibold text-up"
                : pctChange < 0
                  ? "font-semibold text-down"
                  : "text-muted"
            }
          >
            {fmtPct(pctChange)}
          </span>
          <span>
            <span className="text-muted">量</span>{" "}
            <span className="text-ink">{fmtCompact(activeCandle.volume)}</span>
          </span>
          {activeMa5 !== null && (
            <span className="text-amber-400">
              MA5 {activeMa5.toFixed(priceScale)}
            </span>
          )}
          {activeMa10 !== null && (
            <span className="text-sky-400">
              MA10 {activeMa10.toFixed(priceScale)}
            </span>
          )}
          {activeMa20 !== null && (
            <span className="text-purple-400">
              MA20 {activeMa20.toFixed(priceScale)}
            </span>
          )}
        </div>

        <div
          ref={containerRef}
          style={{ height: effectiveHeight }}
          className="w-full"
        />
      </div>
    </div>
  );
}
