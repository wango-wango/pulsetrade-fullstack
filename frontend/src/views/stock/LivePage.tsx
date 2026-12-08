import { useEffect, useId, useMemo, useState } from "react";
import { api } from "../../lib/api";
import {
  dirClass,
  fmtChange,
  fmtCompact,
  fmtPct,
  fmtPrice,
  fmtTime,
  marketBadge,
  sourceBadge,
} from "../../lib/format";
import { quoteBuffer } from "../../lib/quoteBuffer";
import { useDepthStream } from "../../hooks/useRealtime";
import {
  useFlash,
  useLiveTicks,
  useQuote,
  useStore,
} from "../../store/useStore";
import type { Candle, Depth, LiveTick, Quote } from "../../types";

export interface LivePageProps {
  symbol: string;
}

interface IntradayPoint {
  time: number; // epoch ms
  label: string;
  price: number;
  avgPrice: number;
  vol: number;
  isUp: boolean;
}

function fmtShortTime(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return "--:--";
  return d.toLocaleTimeString("zh-TW", {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
  });
}

function fmtVolume(vol: number, isTw: boolean): string {
  if (!Number.isFinite(vol) || vol <= 0) return "--";
  if (isTw) {
    const lots = vol >= 1000 ? Math.round(vol / 1000) : vol;
    return `${lots.toLocaleString("en-US")} 張`;
  }
  return vol >= 100_000
    ? `${fmtCompact(vol)} 股`
    : `${Math.round(vol).toLocaleString("en-US")} 股`;
}

function fmtTickVol(vol: number, isTw: boolean): string {
  if (!Number.isFinite(vol) || vol <= 0) return "-";
  if (isTw) {
    const lots = vol >= 1000 ? Math.max(1, Math.round(vol / 1000)) : vol;
    return lots.toLocaleString("en-US");
  }
  return vol >= 100_000
    ? fmtCompact(vol)
    : Math.round(vol).toLocaleString("en-US");
}

function priceColorVsRef(price: number, ref: number): string {
  if (!ref || price === ref) return "text-ink";
  return price > ref ? "text-up" : "text-down";
}

function IntradayChart({
  points,
  prevClose,
  scale,
}: {
  points: IntradayPoint[];
  prevClose: number;
  scale: number;
}) {
  const uid = useId().replace(/:/g, "");
  const w = 720;
  const h = 300;
  const pad = { l: 58, r: 52, t: 18, b: 24 };
  const plotW = w - pad.l - pad.r;
  const priceTop = pad.t;
  const priceH = 190;
  const priceBottom = priceTop + priceH;
  const volTop = priceBottom + 14;
  const volH = h - pad.b - volTop;

  if (points.length === 0) {
    return (
      <div className="flex h-[280px] items-center justify-center rounded-xl border border-dashed border-line text-xs text-muted">
        等待盤中即時報價與走勢資料…
      </div>
    );
  }

  const ref = prevClose > 0 ? prevClose : points[0].price;
  const allPrices = points.flatMap((p) => [p.price, p.avgPrice]);
  allPrices.push(ref);
  const rawMin = Math.min(...allPrices);
  const rawMax = Math.max(...allPrices);
  const maxDev = Math.max(
    Math.abs(rawMax - ref),
    Math.abs(ref - rawMin),
    ref * 0.005,
    0.01,
  );
  const yMin = ref - maxDev * 1.12;
  const yMax = ref + maxDev * 1.12;
  const ySpan = Math.max(yMax - yMin, 0.001);

  const n = points.length;
  const sx = (i: number) =>
    n === 1 ? pad.l + plotW * 0.5 : pad.l + (i / (n - 1)) * plotW;
  const sy = (p: number) => priceTop + (1 - (p - yMin) / ySpan) * priceH;
  const refY = sy(ref);

  const maxVol = Math.max(1, ...points.map((p) => p.vol));
  const barW = Math.max(2, Math.min(10, plotW / Math.max(n, 20) - 1.5));

  const pricePolyline = points
    .map((p, i) => `${sx(i).toFixed(1)},${sy(p.price).toFixed(1)}`)
    .join(" ");

  const avgPolyline = points
    .map((p, i) => `${sx(i).toFixed(1)},${sy(p.avgPrice).toFixed(1)}`)
    .join(" ");

  const firstX = sx(0).toFixed(1);
  const lastX = sx(n - 1).toFixed(1);
  const areaPath =
    n >= 2
      ? `M ${firstX},${refY.toFixed(1)} L ${points
          .map((p, i) => `${sx(i).toFixed(1)},${sy(p.price).toFixed(1)}`)
          .join(" L ")} L ${lastX},${refY.toFixed(1)} Z`
      : "";

  const lastPt = points[n - 1];
  const yTicks = [yMax, (yMax + ref) / 2, ref, (ref + yMin) / 2, yMin];

  const xLabelIndices =
    n <= 4
      ? points.map((_, i) => i)
      : [
          0,
          Math.floor((n - 1) * 0.25),
          Math.floor((n - 1) * 0.5),
          Math.floor((n - 1) * 0.75),
          n - 1,
        ];

  const lineGradId = `live-line-${uid}`;
  const areaGradId = `live-area-${uid}`;
  const refStopPct = `${Math.max(0, Math.min(100, ((refY - priceTop) / priceH) * 100)).toFixed(2)}%`;

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="h-[280px] w-full select-none sm:h-[300px]"
      role="img"
      aria-label="盤中即時走勢圖"
    >
      <defs>
        <linearGradient
          id={lineGradId}
          x1="0"
          y1={priceTop}
          x2="0"
          y2={priceBottom}
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0%" stopColor="rgb(var(--color-up))" />
          <stop offset={refStopPct} stopColor="rgb(var(--color-up))" />
          <stop offset={refStopPct} stopColor="rgb(var(--color-down))" />
          <stop offset="100%" stopColor="rgb(var(--color-down))" />
        </linearGradient>

        <linearGradient
          id={areaGradId}
          x1="0"
          y1={priceTop}
          x2="0"
          y2={priceBottom}
          gradientUnits="userSpaceOnUse"
        >
          <stop
            offset="0%"
            stopColor="rgb(var(--color-up))"
            stopOpacity="0.22"
          />
          <stop
            offset={refStopPct}
            stopColor="rgb(var(--color-up))"
            stopOpacity="0.03"
          />
          <stop
            offset={refStopPct}
            stopColor="rgb(var(--color-down))"
            stopOpacity="0.03"
          />
          <stop
            offset="100%"
            stopColor="rgb(var(--color-down))"
            stopOpacity="0.22"
          />
        </linearGradient>
      </defs>

      {/* Horizontal grid & left price / right % labels */}
      {yTicks.map((v, idx) => {
        const y = sy(v);
        const isRef = idx === 2;
        const pct = ref > 0 ? ((v - ref) / ref) * 100 : 0;
        return (
          <g key={idx}>
            <line
              x1={pad.l}
              x2={w - pad.r}
              y1={y}
              y2={y}
              stroke={isRef ? "rgb(var(--accent))" : "rgb(var(--border-line))"}
              strokeOpacity={isRef ? 0.7 : 0.6}
              strokeDasharray={isRef ? "5 4" : "2 3"}
              strokeWidth={isRef ? 1.1 : 0.75}
            />
            <text
              x={pad.l - 6}
              y={y}
              textAnchor="end"
              dominantBaseline="middle"
              className={`font-mono text-[9.5px] ${
                isRef
                  ? "fill-accent font-semibold"
                  : v > ref
                    ? "fill-up"
                    : "fill-down"
              }`}
            >
              {fmtPrice(v, scale)}
            </text>
            <text
              x={w - pad.r + 6}
              y={y}
              textAnchor="start"
              dominantBaseline="middle"
              className={`font-mono text-[9px] ${
                isRef ? "fill-accent" : v > ref ? "fill-up" : "fill-down"
              }`}
            >
              {isRef ? "0.00%" : `${pct > 0 ? "+" : ""}${pct.toFixed(2)}%`}
            </text>
          </g>
        );
      })}

      {/* Shaded area vs prevClose */}
      {areaPath && <path d={areaPath} fill={`url(#${areaGradId})`} />}

      {/* Running VWAP / Avg price line */}
      {n >= 2 && (
        <polyline
          fill="none"
          stroke="#fbbf24"
          strokeOpacity="0.9"
          strokeWidth="1.4"
          strokeDasharray="4 2.5"
          points={avgPolyline}
        />
      )}

      {/* Main intraday price line */}
      {n >= 2 && (
        <polyline
          fill="none"
          stroke={`url(#${lineGradId})`}
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          points={pricePolyline}
        />
      )}

      {/* Latest price dot */}
      <circle
        cx={sx(n - 1)}
        cy={sy(lastPt.price)}
        r="3.8"
        fill={
          lastPt.price >= ref
            ? "rgb(var(--color-up))"
            : "rgb(var(--color-down))"
        }
        stroke="rgb(var(--bg-card))"
        strokeWidth="1.5"
      />

      {/* Divider between price & volume */}
      <line
        x1={pad.l}
        x2={w - pad.r}
        y1={volTop - 4}
        y2={volTop - 4}
        stroke="rgb(var(--border-line))"
        strokeWidth="0.75"
      />
      <text
        x={pad.l - 6}
        y={volTop + 4}
        textAnchor="end"
        className="fill-muted font-mono text-[8.5px]"
      >
        量
      </text>

      {/* Bottom tick volume bars */}
      {points.map((p, i) => {
        const bh = Math.max(1.5, (p.vol / maxVol) * volH);
        const bx = sx(i) - barW / 2;
        const by = volTop + volH - bh;
        return (
          <rect
            key={`${p.time}-${i}`}
            x={bx}
            y={by}
            width={barW}
            height={bh}
            rx="0.8"
            fill={p.isUp ? "rgb(var(--color-up))" : "rgb(var(--color-down))"}
            fillOpacity="0.65"
          />
        );
      })}

      {/* Time axis labels */}
      {xLabelIndices.map((idx, k) => (
        <text
          key={`${idx}-${k}`}
          x={sx(idx)}
          y={h - 6}
          textAnchor={idx === 0 ? "start" : idx === n - 1 ? "end" : "middle"}
          className="fill-muted font-mono text-[9px]"
        >
          {points[idx]?.label ?? ""}
        </text>
      ))}
    </svg>
  );
}

function InnerOuterBar({
  ticks,
  quote,
  depth,
  isTw,
}: {
  ticks: LiveTick[];
  quote: Quote | undefined;
  depth: Depth | null;
  isTw: boolean;
}) {
  const { innerVol, outerVol, innerPct, outerPct, isEstimated } =
    useMemo(() => {
      let inner = 0;
      let outer = 0;
      for (const t of ticks) {
        const w = t.tickVol > 0 ? t.tickVol : 1;
        if (t.side === "inner") inner += w;
        else if (t.side === "outer") outer += w;
      }
      if (inner + outer > 0) {
        const total = inner + outer;
        const iPct = Math.round((inner / total) * 100);
        return {
          innerVol: inner,
          outerVol: outer,
          innerPct: iPct,
          outerPct: 100 - iPct,
          isEstimated: false,
        };
      }

      // Fallback estimate from depth or quote intraday position
      const bidSum = (depth?.bids ?? []).reduce((a, b) => a + b.size, 0);
      const askSum = (depth?.asks ?? []).reduce((a, b) => a + b.size, 0);
      if (bidSum + askSum > 0) {
        const total = bidSum + askSum;
        const oPct = Math.round((bidSum / total) * 100);
        return {
          innerVol: askSum,
          outerVol: bidSum,
          innerPct: 100 - oPct,
          outerPct: oPct,
          isEstimated: true,
        };
      }

      if (quote && quote.high > quote.low) {
        const ratio = Math.max(
          0.1,
          Math.min(0.9, (quote.price - quote.low) / (quote.high - quote.low)),
        );
        const oPct = Math.round(ratio * 100);
        return {
          innerVol: 0,
          outerVol: 0,
          innerPct: 100 - oPct,
          outerPct: oPct,
          isEstimated: true,
        };
      }

      return {
        innerVol: 0,
        outerVol: 0,
        innerPct: 50,
        outerPct: 50,
        isEstimated: true,
      };
    }, [ticks, quote, depth]);

  return (
    <div className="card-surface p-3.5">
      <div className="mb-2 flex items-center justify-between text-xs">
        <div className="flex items-center gap-2">
          <span className="font-bold text-ink">內外盤比</span>
          <span className="rounded bg-elevated px-1.5 py-0.5 text-[10px] text-muted">
            {isEstimated ? "盤口估算" : "即時逐筆累計"}
          </span>
        </div>
        <div className="flex items-center gap-3 font-mono text-[11px]">
          <span className="tabular font-semibold text-down">
            內 {innerPct}%
            {innerVol > 0 ? ` (${fmtTickVol(innerVol, isTw)})` : ""}
          </span>
          <span className="text-muted">|</span>
          <span className="tabular font-semibold text-up">
            外 {outerPct}%
            {outerVol > 0 ? ` (${fmtTickVol(outerVol, isTw)})` : ""}
          </span>
        </div>
      </div>

      <div className="flex h-3 w-full overflow-hidden rounded-full bg-elevated">
        <div
          className="h-full bg-down transition-all duration-300"
          style={{ width: `${innerPct}%` }}
        />
        <div
          className="h-full bg-up transition-all duration-300"
          style={{ width: `${outerPct}%` }}
        />
      </div>
    </div>
  );
}

function LiveOrderBook({
  depth,
  prevClose,
  scale,
}: {
  depth: Depth | null;
  prevClose: number;
  scale: number;
}) {
  const bids = depth?.bids.slice(0, 5) ?? [];
  const asks = depth?.asks.slice(0, 5) ?? [];
  const rows = [0, 1, 2, 3, 4];
  const maxSize = Math.max(
    1,
    ...bids.map((l) => l.size),
    ...asks.map((l) => l.size),
  );
  const totalBid = bids.reduce((a, b) => a + b.size, 0);
  const totalAsk = asks.reduce((a, b) => a + b.size, 0);
  const totalAll = totalBid + totalAsk;
  const bidPct = totalAll > 0 ? Math.round((totalBid / totalAll) * 100) : 50;
  const askPct = totalAll > 0 ? 100 - bidPct : 50;

  return (
    <div className="card-surface p-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-ink">即時五檔委託簿</h3>
          <p className="text-[11px] text-muted">最佳五檔委買 / 委賣即時深度</p>
        </div>
        {depth?.timestamp && (
          <span className="tabular font-mono text-[10px] text-muted">
            更新 {fmtTime(depth.timestamp)}
          </span>
        )}
      </div>

      {!depth || (bids.length === 0 && asks.length === 0) ? (
        <div className="py-8 text-center text-xs text-muted">
          等待五檔報價推播…
        </div>
      ) : (
        <>
          <div className="grid grid-cols-4 border-b border-line pb-1.5 text-[11px] font-semibold text-muted">
            <span className="text-right pr-2">委買量</span>
            <span className="text-right pr-2">買價</span>
            <span className="text-left pl-2">賣價</span>
            <span className="text-left pl-2">委賣量</span>
          </div>

          <div className="divide-y divide-line/40">
            {rows.map((idx) => {
              const bid = bids[idx];
              const ask = asks[idx];
              const bidW = bid ? Math.min(100, (bid.size / maxSize) * 100) : 0;
              const askW = ask ? Math.min(100, (ask.size / maxSize) * 100) : 0;
              return (
                <div
                  key={idx}
                  className="grid grid-cols-4 items-center py-1.5 font-mono text-xs"
                >
                  {/* 委買量 */}
                  <div className="relative flex items-center justify-end pr-2">
                    {bid && (
                      <div
                        className="absolute inset-y-0 right-0 rounded-l bg-up/20"
                        style={{ width: `${bidW}%` }}
                      />
                    )}
                    <span className="tabular relative font-medium text-ink">
                      {bid ? bid.size.toLocaleString("en-US") : "--"}
                    </span>
                  </div>

                  {/* 買價 */}
                  <div
                    className={`tabular pr-2 text-right font-semibold ${
                      bid ? priceColorVsRef(bid.price, prevClose) : "text-muted"
                    }`}
                  >
                    {bid ? fmtPrice(bid.price, scale) : "--"}
                  </div>

                  {/* 賣價 */}
                  <div
                    className={`tabular border-l border-line/60 pl-2 text-left font-semibold ${
                      ask ? priceColorVsRef(ask.price, prevClose) : "text-muted"
                    }`}
                  >
                    {ask ? fmtPrice(ask.price, scale) : "--"}
                  </div>

                  {/* 委賣量 */}
                  <div className="relative flex items-center justify-start pl-2">
                    {ask && (
                      <div
                        className="absolute inset-y-0 left-0 rounded-r bg-down/20"
                        style={{ width: `${askW}%` }}
                      />
                    )}
                    <span className="tabular relative font-medium text-ink">
                      {ask ? ask.size.toLocaleString("en-US") : "--"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Bottom total bid vs ask summary */}
          <div className="mt-3 space-y-1.5 border-t border-line pt-2.5">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="tabular font-semibold text-up">
                總委買 {totalBid.toLocaleString("en-US")} ({bidPct}%)
              </span>
              <span className="tabular font-semibold text-down">
                ({askPct}%) {totalAsk.toLocaleString("en-US")} 總委賣
              </span>
            </div>
            <div className="flex h-2 w-full overflow-hidden rounded-full bg-elevated">
              <div
                className="h-full bg-up/80 transition-all duration-300"
                style={{ width: `${bidPct}%` }}
              />
              <div
                className="h-full bg-down/80 transition-all duration-300"
                style={{ width: `${askPct}%` }}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function TickTape({
  ticks,
  quote,
  prevClose,
  scale,
  isTw,
}: {
  ticks: LiveTick[];
  quote: Quote | undefined;
  prevClose: number;
  scale: number;
  isTw: boolean;
}) {
  const rows = useMemo(() => {
    if (ticks.length > 0) {
      return [...ticks].slice(-50).reverse();
    }
    if (quote && quote.price > 0) {
      return [
        {
          time: Date.parse(quote.timestamp) || Date.now(),
          timestamp: quote.timestamp,
          price: quote.price,
          bid: quote.bid,
          ask: quote.ask,
          volume: quote.volume,
          tickVol: 0,
          side:
            quote.change > 0
              ? ("outer" as const)
              : quote.change < 0
                ? ("inner" as const)
                : ("neutral" as const),
        },
      ];
    }
    return [];
  }, [ticks, quote]);

  return (
    <div className="card-surface flex flex-col p-4">
      <div className="mb-2.5 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-ink">即時逐筆成交明細</h3>
          <p className="text-[11px] text-muted">
            最新成交置頂 · 最多保留近 50 筆
          </p>
        </div>
        <span className="rounded bg-elevated px-2 py-0.5 font-mono text-[10px] text-muted">
          {rows.length} 筆
        </span>
      </div>

      <div className="grid grid-cols-5 border-b border-line pb-1.5 text-[10px] font-semibold text-muted">
        <span>時間</span>
        <span className="text-right">買價</span>
        <span className="text-right">賣價</span>
        <span className="text-right">成交</span>
        <span className="text-right">量</span>
      </div>

      <div className="max-h-[300px] divide-y divide-line/30 overflow-y-auto">
        {rows.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted">
            等待即時成交明細…
          </div>
        ) : (
          rows.map((t, idx) => {
            const volCls =
              t.side === "outer"
                ? "text-up"
                : t.side === "inner"
                  ? "text-down"
                  : "text-muted";
            return (
              <div
                key={`${t.time}-${idx}`}
                className="grid grid-cols-5 items-center py-1 font-mono text-[11px]"
              >
                <span className="tabular text-muted">
                  {fmtTime(t.timestamp)}
                </span>
                <span className="tabular text-right text-muted">
                  {t.bid > 0 ? fmtPrice(t.bid, scale) : "--"}
                </span>
                <span className="tabular text-right text-muted">
                  {t.ask > 0 ? fmtPrice(t.ask, scale) : "--"}
                </span>
                <span
                  className={`tabular text-right font-semibold ${priceColorVsRef(t.price, prevClose)}`}
                >
                  {fmtPrice(t.price, scale)}
                </span>
                <span className={`tabular text-right font-semibold ${volCls}`}>
                  {t.tickVol > 0 ? fmtTickVol(t.tickVol, isTw) : "-"}
                </span>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

function PriceVolumeTable({
  ticks,
  candles,
  currentPrice,
  openPrice,
  highPrice,
  avgPrice,
  prevClose,
  scale,
  isTw,
}: {
  ticks: LiveTick[];
  candles: Candle[];
  currentPrice: number;
  openPrice: number;
  highPrice: number;
  avgPrice: number;
  prevClose: number;
  scale: number;
  isTw: boolean;
}) {
  const levels = useMemo(() => {
    const map = new Map<string, { price: number; vol: number }>();
    const add = (price: number, vol: number) => {
      if (!Number.isFinite(price) || price <= 0) return;
      const key = price.toFixed(scale);
      const prev = map.get(key);
      const v = Math.max(vol, 1);
      if (prev) prev.vol += v;
      else map.set(key, { price: Number(key), vol: v });
    };

    if (ticks.length >= 2) {
      for (const t of ticks) {
        add(t.price, t.tickVol > 0 ? t.tickVol : 1);
      }
    } else if (candles.length > 0) {
      for (const c of candles.slice(-30)) {
        add(c.close, c.volume > 0 ? c.volume : 1);
      }
    } else if (currentPrice > 0) {
      add(currentPrice, 1);
    }

    const sorted = [...map.values()].sort((a, b) => b.price - a.price);
    const totalVol = sorted.reduce((a, b) => a + b.vol, 0);
    const maxVol = Math.max(1, ...sorted.map((x) => x.vol));

    // Find closest key to avgPrice
    let avgKey = "";
    let bestAvgDiff = Infinity;
    for (const item of sorted) {
      const diff = Math.abs(item.price - avgPrice);
      if (diff < bestAvgDiff) {
        bestAvgDiff = diff;
        avgKey = item.price.toFixed(scale);
      }
    }

    return {
      rows: sorted.slice(0, 15).map((item) => ({
        ...item,
        key: item.price.toFixed(scale),
        pct: totalVol > 0 ? (item.vol / totalVol) * 100 : 0,
        barPct: (item.vol / maxVol) * 100,
      })),
      avgKey,
    };
  }, [ticks, candles, currentPrice, avgPrice, scale]);

  const curKey = currentPrice > 0 ? currentPrice.toFixed(scale) : "";
  const openKey = openPrice > 0 ? openPrice.toFixed(scale) : "";
  const highKey = highPrice > 0 ? highPrice.toFixed(scale) : "";

  return (
    <div className="card-surface flex flex-col p-4">
      <div className="mb-2.5 flex items-center justify-between">
        <div>
          <h3 className="text-sm font-bold text-ink">分價量表</h3>
          <p className="text-[11px] text-muted">
            各價位成交量分布與現價／均價／壓力標記
          </p>
        </div>
        <span className="rounded bg-elevated px-2 py-0.5 text-[10px] text-muted">
          {ticks.length >= 2 ? "即時累計" : "盤中分K估算"}
        </span>
      </div>

      <div className="grid grid-cols-[96px_64px_1fr] border-b border-line pb-1.5 text-[10px] font-semibold text-muted">
        <span>成交價</span>
        <span className="text-right">成交量</span>
        <span className="pl-3">成交比例</span>
      </div>

      <div className="max-h-[300px] divide-y divide-line/30 overflow-y-auto">
        {levels.rows.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted">
            尚無分價量資料
          </div>
        ) : (
          levels.rows.map((r) => {
            const tags: { label: string; cls: string }[] = [];
            if (r.key === curKey)
              tags.push({ label: "現", cls: "bg-accent/25 text-accent" });
            if (r.key === openKey)
              tags.push({ label: "開", cls: "bg-sky-500/20 text-sky-300" });
            if (r.key === levels.avgKey && avgPrice > 0)
              tags.push({ label: "均", cls: "bg-amber-500/20 text-amber-300" });
            if (r.key === highKey)
              tags.push({ label: "壓", cls: "bg-up/20 text-up" });

            return (
              <div
                key={r.key}
                className="grid grid-cols-[96px_64px_1fr] items-center py-1.5 font-mono text-[11px]"
              >
                <div className="flex items-center gap-1">
                  <span
                    className={`tabular font-semibold ${priceColorVsRef(r.price, prevClose)}`}
                  >
                    {fmtPrice(r.price, scale)}
                  </span>
                  {tags.slice(0, 2).map((tg) => (
                    <span
                      key={tg.label}
                      className={`rounded px-1 py-0.5 text-[9px] font-bold leading-none ${tg.cls}`}
                    >
                      {tg.label}
                    </span>
                  ))}
                </div>

                <span className="tabular text-right text-ink">
                  {fmtTickVol(r.vol, isTw)}
                </span>

                <div className="flex items-center gap-2 pl-3">
                  <div className="h-2.5 flex-1 overflow-hidden rounded bg-elevated">
                    <div
                      className={`h-full rounded ${
                        r.price >= prevClose ? "bg-up/70" : "bg-down/70"
                      }`}
                      style={{ width: `${r.barPct}%` }}
                    />
                  </div>
                  <span className="tabular w-10 text-right text-[10px] text-muted">
                    {r.pct.toFixed(1)}%
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function LivePage({ symbol }: LivePageProps) {
  const quote = useQuote(symbol);
  const flash = useFlash(symbol);
  const liveTicks = useLiveTicks(symbol);
  const depth = useStore((s) => s.depth);
  const stock = useStore((s) => s.stocks.find((x) => x.symbol === symbol));
  const scale = stock?.priceScale ?? 2;

  const [seedCandles, setSeedCandles] = useState<Candle[]>([]);
  const [loadingSeed, setLoadingSeed] = useState(false);

  // Subscribe to live 5-level depth stream for selected symbol
  useDepthStream(symbol);

  // Fetch initial depth, quote (if missing), and 15m candles to seed intraday chart
  useEffect(() => {
    let cancelled = false;

    api
      .depth(symbol)
      .then((d) => {
        if (!cancelled && useStore.getState().selected === symbol) {
          useStore.getState().setDepth(d);
        }
      })
      .catch(() => undefined);

    if (!useStore.getState().quotes[symbol]) {
      api
        .quote(symbol)
        .then((q) => {
          if (!cancelled) quoteBuffer.push(q, { resetSeq: true });
        })
        .catch(() => undefined);
    }

    setLoadingSeed(true);
    api
      .candles(symbol, "15m", 60)
      .then((res) => {
        if (!cancelled) setSeedCandles(res.candles ?? []);
      })
      .catch(() => {
        if (!cancelled) setSeedCandles([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingSeed(false);
      });

    return () => {
      cancelled = true;
    };
  }, [symbol]);

  const activeDepth = depth && depth.symbol === symbol ? depth : null;

  const isTw =
    stock?.market === "TWSE" ||
    stock?.market === "TPEX" ||
    /^\d{4}/.test(symbol);

  const lastSeed = seedCandles[seedCandles.length - 1];
  const price = quote?.price ?? lastSeed?.close ?? 0;
  const open = quote?.open ?? seedCandles[0]?.open ?? price;
  const high =
    quote?.high ??
    (lastSeed ? Math.max(...seedCandles.map((c) => c.high)) : price);
  const low =
    quote?.low ??
    (lastSeed ? Math.min(...seedCandles.map((c) => c.low)) : price);
  const prevClose = quote?.prevClose ?? seedCandles[0]?.open ?? price;
  const change = quote?.change ?? (prevClose > 0 ? price - prevClose : 0);
  const changePct =
    quote?.changePercent ??
    (prevClose > 0 ? ((price - prevClose) / prevClose) * 100 : 0);
  const totalVol = quote?.volume ?? 0;

  // Build intraday points: seed with latest session 15m candles + append live ticks
  const intradayPoints = useMemo<IntradayPoint[]>(() => {
    const raw: { time: number; price: number; vol: number }[] = [];

    if (seedCandles.length > 0) {
      // Take candles from the latest trading date in seedCandles (or last 26 bars)
      const latestDay = new Date(
        seedCandles[seedCandles.length - 1].time * 1000,
      ).toDateString();
      const sameDay = seedCandles.filter(
        (c) => new Date(c.time * 1000).toDateString() === latestDay,
      );
      const base = sameDay.length >= 2 ? sameDay : seedCandles.slice(-26);
      for (const c of base) {
        raw.push({
          time: c.time * 1000,
          price: c.close,
          vol: c.volume,
        });
      }
    }

    const lastSeedMs = raw.length > 0 ? raw[raw.length - 1].time : 0;
    for (const t of liveTicks) {
      if (t.time > lastSeedMs) {
        raw.push({
          time: t.time,
          price: t.price,
          vol: t.tickVol > 0 ? t.tickVol : 1,
        });
      }
    }

    // If still empty but we have a quote, seed open -> current price so chart isn't blank
    if (raw.length === 0 && price > 0) {
      const now = quote?.timestamp
        ? Date.parse(quote.timestamp) || Date.now()
        : Date.now();
      if (open > 0 && open !== price) {
        raw.push({
          time: now - 60_000,
          price: open,
          vol: Math.max(1, totalVol * 0.3),
        });
      }
      raw.push({ time: now, price, vol: Math.max(1, totalVol * 0.7) });
    }

    let cumPV = 0;
    let cumV = 0;
    return raw.map((pt, idx) => {
      const w = pt.vol > 0 ? pt.vol : 1;
      cumPV += pt.price * w;
      cumV += w;
      const prevP = idx > 0 ? raw[idx - 1].price : prevClose;
      return {
        time: pt.time,
        label: fmtShortTime(pt.time),
        price: pt.price,
        avgPrice: cumV > 0 ? cumPV / cumV : pt.price,
        vol: pt.vol,
        isUp: pt.price >= prevP,
      };
    });
  }, [
    seedCandles,
    liveTicks,
    price,
    open,
    totalVol,
    prevClose,
    quote?.timestamp,
  ]);

  const avgPrice =
    intradayPoints.length > 0
      ? intradayPoints[intradayPoints.length - 1].avgPrice
      : price;

  const srcBadge = sourceBadge(quote?.source, quote?.stale);
  const mktBadge = marketBadge(stock?.market);
  const flashCls =
    flash?.dir === "up"
      ? "flash-up"
      : flash?.dir === "down"
        ? "flash-down"
        : "";

  return (
    <div className="space-y-4">
      {/* Top Stock Summary Strip */}
      <section className="card-surface p-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Left: Symbol, Price, Change */}
          <div className="flex flex-wrap items-baseline gap-3">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xl font-black tracking-tight text-ink">
                {symbol}
              </span>
              {stock?.name && (
                <span className="text-sm font-semibold text-muted">
                  {stock.name}
                </span>
              )}
              {mktBadge && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${mktBadge.cls}`}
                >
                  {mktBadge.label}
                </span>
              )}
              {srcBadge && (
                <span
                  className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${srcBadge.cls}`}
                >
                  {srcBadge.label}
                </span>
              )}
            </div>

            <div
              key={flash?.n ?? 0}
              className={`flex items-baseline gap-2.5 rounded-lg px-2 py-0.5 ${flashCls}`}
            >
              <span
                className={`tabular font-mono text-3xl font-extrabold ${dirClass(change)}`}
              >
                {price > 0 ? fmtPrice(price, scale) : "--"}
              </span>
              <span
                className={`tabular font-mono text-sm font-bold ${dirClass(change)}`}
              >
                {change > 0 ? "▲" : change < 0 ? "▼" : ""}{" "}
                {fmtChange(change, scale)} ({fmtPct(changePct)})
              </span>
            </div>
          </div>

          {/* Right: Key intraday metrics */}
          <div className="grid grid-cols-3 gap-x-5 gap-y-1.5 text-xs sm:grid-cols-6">
            <div>
              <div className="text-[10px] text-muted">總量</div>
              <div className="tabular font-mono font-bold text-ink">
                {fmtVolume(totalVol, isTw)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted">開盤</div>
              <div
                className={`tabular font-mono font-bold ${priceColorVsRef(open, prevClose)}`}
              >
                {open > 0 ? fmtPrice(open, scale) : "--"}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted">最高</div>
              <div
                className={`tabular font-mono font-bold ${priceColorVsRef(high, prevClose)}`}
              >
                {high > 0 ? fmtPrice(high, scale) : "--"}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted">最低</div>
              <div
                className={`tabular font-mono font-bold ${priceColorVsRef(low, prevClose)}`}
              >
                {low > 0 ? fmtPrice(low, scale) : "--"}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted">參考價</div>
              <div className="tabular font-mono font-bold text-ink">
                {prevClose > 0 ? fmtPrice(prevClose, scale) : "--"}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-muted">均價</div>
              <div className="tabular font-mono font-bold text-amber-400">
                {avgPrice > 0 ? fmtPrice(avgPrice, scale) : "--"}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main 2-column content */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1fr_390px]">
        {/* Left / Center Column */}
        <div className="space-y-4">
          {/* Intraday Line Chart */}
          <div className="card-surface p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-ink">盤中即時走勢圖</h2>
                <p className="text-[11px] text-muted">
                  以昨日收盤價為基準線，疊加即時均價 (VWAP) 與分時量能
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-2 w-2 rounded-full bg-up" />
                  <span>即時價</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-3 bg-amber-400" />
                  <span>均價</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block h-0.5 w-3 border-t border-dashed border-accent" />
                  <span className="tabular font-mono">
                    參考 {prevClose > 0 ? fmtPrice(prevClose, scale) : "--"}
                  </span>
                </span>
                {loadingSeed && (
                  <span className="text-[10px] text-accent">同步盤中資料…</span>
                )}
              </div>
            </div>

            <IntradayChart
              points={intradayPoints}
              prevClose={prevClose}
              scale={scale}
            />
          </div>

          {/* Inner vs Outer Volume Ratio Bar */}
          <InnerOuterBar
            ticks={liveTicks}
            quote={quote}
            depth={activeDepth}
            isTw={isTw}
          />

          {/* 5-Level Order Book */}
          <LiveOrderBook
            depth={activeDepth}
            prevClose={prevClose}
            scale={scale}
          />
        </div>

        {/* Right Column */}
        <div className="space-y-4">
          <TickTape
            ticks={liveTicks}
            quote={quote}
            prevClose={prevClose}
            scale={scale}
            isTw={isTw}
          />
          <PriceVolumeTable
            ticks={liveTicks}
            candles={seedCandles}
            currentPrice={price}
            openPrice={open}
            highPrice={high}
            avgPrice={avgPrice}
            prevClose={prevClose}
            scale={scale}
            isTw={isTw}
          />
        </div>
      </div>
    </div>
  );
}
