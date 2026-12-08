import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import {
  aggregateCandles,
  calcATR,
  calcBias,
  calcDMI,
  calcOBV,
  computeRadarScores,
  detectPatterns,
} from "../../lib/indicators";
import type { KnowledgeId, LiveKnowledgeContext } from "../../lib/knowledge";
import { subscribeTopic } from "../../lib/realtime";
import { useLiveTicks, useQuote, useStore } from "../../store/useStore";
import type {
  Candle,
  CandleUpdate,
  InstitutionalFlow,
  LiveTick,
} from "../../types";
import { Card } from "../../components/Card";
import { InfoBadge } from "../../components/InfoBadge";
import { MainCandleChart } from "../../components/MainCandleChart";

export interface WorkbenchPageProps {
  symbol: string;
  candles: Candle[];
  flows: InstitutionalFlow[];
}

type Timeframe = "1m" | "5m" | "15m" | "1H" | "1D" | "1W" | "1M";
type RangeLimit = 60 | 120 | 240;
type SubIndicator = "ATR" | "OBV" | "DMI" | "BIAS";

const TIMEFRAME_OPTIONS: readonly { id: Timeframe; label: string }[] = [
  { id: "1m", label: "1分" },
  { id: "5m", label: "5分" },
  { id: "15m", label: "15分" },
  { id: "1H", label: "60分" },
  { id: "1D", label: "日K" },
  { id: "1W", label: "週K" },
  { id: "1M", label: "月K" },
];

const TIMEFRAME_LABEL: Record<Timeframe, string> = {
  "1m": "1分K",
  "5m": "5分K",
  "15m": "15分K",
  "1H": "60分K",
  "1D": "日K",
  "1W": "週K",
  "1M": "月K",
};

function aggregateTicksToCandles(
  ticks: LiveTick[],
  bucketSeconds: number,
): Candle[] {
  if (ticks.length === 0) return [];
  const buckets = new Map<number, Candle>();
  for (const t of ticks) {
    if (!Number.isFinite(t.price) || t.price <= 0) continue;
    const sec = Math.floor(t.time / 1000);
    const bucketTime = Math.floor(sec / bucketSeconds) * bucketSeconds;
    const vol = t.tickVol > 0 ? t.tickVol : 0;
    const existing = buckets.get(bucketTime);
    if (!existing) {
      buckets.set(bucketTime, {
        time: bucketTime,
        open: t.price,
        high: t.price,
        low: t.price,
        close: t.price,
        volume: vol,
      });
    } else {
      existing.high = Math.max(existing.high, t.price);
      existing.low = Math.min(existing.low, t.price);
      existing.close = t.price;
      existing.volume += vol;
    }
  }
  return [...buckets.values()].sort((a, b) => a.time - b.time);
}

const SUB_CONCEPT: Record<SubIndicator, KnowledgeId> = {
  ATR: "atr",
  OBV: "obv",
  DMI: "dmi",
  BIAS: "bias",
};

function SubIndicatorChart({
  candles,
  type,
}: {
  candles: Candle[];
  type: SubIndicator;
}) {
  const w = 680;
  const h = 150;
  const pad = { l: 48, r: 16, t: 14, b: 20 };

  const seriesList = useMemo(() => {
    if (candles.length < 5) return [];
    if (type === "ATR") {
      return [
        { name: "ATR(14)", color: "#f59e0b", values: calcATR(candles, 14) },
      ];
    }
    if (type === "OBV") {
      return [
        {
          name: "OBV (千張)",
          color: "#38bdf8",
          values: calcOBV(candles).map((v) => v / 1_000_000),
        },
      ];
    }
    if (type === "BIAS") {
      return [
        { name: "BIAS(20) %", color: "#a855f7", values: calcBias(candles, 20) },
      ];
    }
    const dmi = calcDMI(candles, 14);
    return [
      { name: "+DI", color: "#f05252", values: dmi.plusDI },
      { name: "-DI", color: "#22c55e", values: dmi.minusDI },
      { name: "ADX", color: "#7c8cf8", values: dmi.adx },
    ];
  }, [candles, type]);

  const allNums = seriesList
    .flatMap((s) => s.values)
    .filter((v): v is number => v !== null && Number.isFinite(v));

  if (allNums.length < 2) {
    return (
      <div className="flex h-36 items-center justify-center text-xs text-muted">
        資料筆數不足以計算 {type} 副圖
      </div>
    );
  }

  const minV = Math.min(...allNums);
  const maxV = Math.max(...allNums);
  const span = Math.max(maxV - minV, 0.001);
  const n = candles.length;
  const sx = (i: number) =>
    pad.l + (i / Math.max(1, n - 1)) * (w - pad.l - pad.r);
  const sy = (v: number) =>
    pad.t + (1 - (v - minV) / span) * (h - pad.t - pad.b);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted">
        {seriesList.map((s) => {
          const lastVal = [...s.values].reverse().find((v) => v !== null);
          return (
            <span key={s.name} className="flex items-center gap-1.5">
              <span
                className="inline-block h-2 w-2 rounded-full"
                style={{ backgroundColor: s.color }}
              />
              <span>{s.name}:</span>
              <span className="tabular font-mono font-semibold text-ink">
                {lastVal !== undefined && lastVal !== null
                  ? lastVal.toFixed(2)
                  : "--"}
              </span>
            </span>
          );
        })}
      </div>

      <svg viewBox={`0 0 ${w} ${h}`} className="h-36 w-full">
        {[0, 0.5, 1].map((t) => {
          const v = minV + span * (1 - t);
          const y = pad.t + t * (h - pad.t - pad.b);
          return (
            <g key={t}>
              <line
                x1={pad.l}
                x2={w - pad.r}
                y1={y}
                y2={y}
                stroke="rgb(var(--border-line))"
                strokeDasharray="3 3"
                strokeWidth="0.8"
              />
              <text
                x={pad.l - 6}
                y={y}
                textAnchor="end"
                dominantBaseline="middle"
                className="fill-muted font-mono text-[9px]"
              >
                {v.toFixed(1)}
              </text>
            </g>
          );
        })}

        {type === "BIAS" && minV < 0 && maxV > 0 && (
          <line
            x1={pad.l}
            x2={w - pad.r}
            y1={sy(0)}
            y2={sy(0)}
            stroke="rgb(var(--accent))"
            strokeOpacity="0.45"
            strokeWidth="1"
          />
        )}

        {seriesList.map((s) => {
          const d = s.values
            .map((v, i) =>
              v !== null ? `${sx(i).toFixed(1)},${sy(v).toFixed(1)}` : null,
            )
            .filter((p): p is string => p !== null);
          if (d.length < 2) return null;
          return (
            <polyline
              key={s.name}
              fill="none"
              stroke={s.color}
              strokeWidth="1.8"
              points={d.join(" ")}
            />
          );
        })}
      </svg>
    </div>
  );
}

export function WorkbenchPage({ symbol, candles, flows }: WorkbenchPageProps) {
  const quote = useQuote(symbol);
  const liveTicks = useLiveTicks(symbol);
  const stock = useStore((s) => s.stocks.find((x) => x.symbol === symbol));
  const scale = stock?.priceScale ?? 2;

  const [timeframe, setTimeframe] = useState<Timeframe>("1D");
  const [rangeLimit, setRangeLimit] = useState<RangeLimit>(120);
  const [showMA, setShowMA] = useState(true);
  const [showBollinger, setShowBollinger] = useState(true);
  const [showPatterns, setShowPatterns] = useState(true);
  const [subIndicator, setSubIndicator] = useState<SubIndicator>("ATR");

  const [intradayCandles, setIntradayCandles] = useState<Candle[]>([]);
  const [loadingIntraday, setLoadingIntraday] = useState(false);

  const isIntraday =
    timeframe === "1m" ||
    timeframe === "5m" ||
    timeframe === "15m" ||
    timeframe === "1H";

  // Fetch real 15m / 1H candles and subscribe to live WebSocket candle updates
  useEffect(() => {
    if (!isIntraday) {
      setIntradayCandles([]);
      setLoadingIntraday(false);
      return;
    }

    let cancelled = false;
    const apiInterval = timeframe === "1H" ? "1H" : "15m";
    const limit = timeframe === "1m" || timeframe === "5m" ? 60 : 240;
    setLoadingIntraday(true);

    api
      .candles(symbol, apiInterval, limit)
      .then((res) => {
        if (!cancelled) setIntradayCandles(res.candles ?? []);
      })
      .catch(() => {
        if (!cancelled) setIntradayCandles([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingIntraday(false);
      });

    // Live-update 15m / 1H candles via STOMP topic
    if (timeframe === "15m" || timeframe === "1H") {
      const off = subscribeTopic(
        `/topic/candles/${symbol}/${timeframe}`,
        (body) => {
          const u = body as CandleUpdate;
          if (u.symbol !== symbol || u.interval !== timeframe) return;
          setIntradayCandles((prev) => {
            if (prev.length === 0) return [u];
            const last = prev[prev.length - 1];
            if (u.time < last.time) return prev;
            if (u.time === last.time) {
              return [...prev.slice(0, -1), u];
            }
            return [...prev, u];
          });
        },
      );
      return () => {
        cancelled = true;
        off();
      };
    }

    return () => {
      cancelled = true;
    };
  }, [symbol, timeframe, isIntraday]);

  const tickAggCandles = useMemo(() => {
    if (timeframe === "1m") return aggregateTicksToCandles(liveTicks, 60);
    if (timeframe === "5m") return aggregateTicksToCandles(liveTicks, 300);
    return [];
  }, [liveTicks, timeframe]);

  const usingTickFallback15m =
    (timeframe === "1m" || timeframe === "5m") && tickAggCandles.length === 0;

  const displayCandles = useMemo(() => {
    if (timeframe === "1D" || timeframe === "1W" || timeframe === "1M") {
      const agg = aggregateCandles(candles, timeframe);
      return agg.slice(-rangeLimit);
    }
    if (timeframe === "15m" || timeframe === "1H") {
      return intradayCandles.slice(-rangeLimit);
    }
    // 1m / 5m: use live-aggregated session ticks when available, fallback to 15m seed
    const src = tickAggCandles.length > 0 ? tickAggCandles : intradayCandles;
    return src.slice(-rangeLimit);
  }, [candles, intradayCandles, tickAggCandles, timeframe, rangeLimit]);

  const patterns = useMemo(
    () => detectPatterns(displayCandles).slice(-8).reverse(),
    [displayCandles],
  );

  const radar = useMemo(
    () => computeRadarScores(candles, flows),
    [candles, flows],
  );

  const knowledgeCtx: LiveKnowledgeContext = useMemo(
    () => ({
      symbol,
      name: stock?.name,
      price: quote?.price ?? candles[candles.length - 1]?.close,
      radar,
      flows,
    }),
    [symbol, stock?.name, quote?.price, candles, radar, flows],
  );

  return (
    <div className="space-y-4">
      {/* Controls bar */}
      <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-3.5">
        <div className="flex flex-wrap items-center gap-3">
          {/* Timeframe */}
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-elevated p-1">
            {TIMEFRAME_OPTIONS.map((tf) => (
              <button
                key={tf.id}
                type="button"
                onClick={() => setTimeframe(tf.id)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  timeframe === tf.id
                    ? "bg-accent text-white"
                    : "text-muted hover:text-ink"
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          {/* Range */}
          <div className="flex items-center gap-1 rounded-xl bg-elevated p-1">
            {([60, 120, 240] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRangeLimit(r)}
                className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition ${
                  rangeLimit === r
                    ? "bg-accent/20 text-accent"
                    : "text-muted hover:text-ink"
                }`}
              >
                {r}根
              </button>
            ))}
          </div>
        </div>

        {/* Overlay toggles */}
        <div className="flex flex-wrap items-center gap-2">
          {[
            {
              label: "均線 MA",
              active: showMA,
              toggle: () => setShowMA((v) => !v),
            },
            {
              label: "布林通道",
              active: showBollinger,
              toggle: () => setShowBollinger((v) => !v),
            },
            {
              label: "型態辨識",
              active: showPatterns,
              toggle: () => setShowPatterns((v) => !v),
            },
          ].map((o) => (
            <button
              key={o.label}
              type="button"
              onClick={o.toggle}
              className={`rounded-xl border px-3 py-1 text-xs font-medium transition ${
                o.active
                  ? "border-accent bg-accent/15 text-accent"
                  : "border-line bg-elevated text-muted hover:text-ink"
              }`}
            >
              {o.active ? "✓ " : ""}
              {o.label}
            </button>
          ))}
        </div>
      </div>

      {/* Main K-line canvas */}
      <Card
        code="20"
        title="專業 K 線工作台"
        subtitle={`${symbol} ${stock?.name ?? ""} · ${TIMEFRAME_LABEL[timeframe]} · 顯示 ${displayCandles.length} 根${loadingIntraday ? "（載入盤中資料…）" : ""}`}
        conceptId="bollinger"
        knowledgeCtx={knowledgeCtx}
        headerRight={
          (timeframe === "1m" || timeframe === "5m") && (
            <span className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] text-amber-300">
              盤中 1分/5分 K 依即時串流即時聚合
              {usingTickFallback15m && intradayCandles.length > 0
                ? "（目前暫以 15分 K 顯示）"
                : ""}
            </span>
          )
        }
      >
        <MainCandleChart
          candles={displayCandles}
          priceScale={scale}
          height={540}
          showMA={showMA}
          showBollinger={showBollinger}
          showLevels
          showPatterns={showPatterns}
          timeVisible={isIntraday}
        />
      </Card>

      {/* Sub-indicator */}
      <Card
        code="21"
        title={`技術副圖 · ${subIndicator}`}
        subtitle="切換 ATR / OBV / DMI / 乖離率，並可點選 ? 查看教學"
        conceptId={SUB_CONCEPT[subIndicator]}
        knowledgeCtx={knowledgeCtx}
        headerRight={
          <div className="flex items-center gap-1 rounded-xl bg-elevated p-1">
            {(["ATR", "OBV", "DMI", "BIAS"] as const).map((ind) => (
              <button
                key={ind}
                type="button"
                onClick={() => setSubIndicator(ind)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  subIndicator === ind
                    ? "bg-accent text-white"
                    : "text-muted hover:text-ink"
                }`}
              >
                {ind === "BIAS" ? "乖離率" : ind}
              </button>
            ))}
          </div>
        }
      >
        <SubIndicatorChart candles={displayCandles} type={subIndicator} />
      </Card>

      {/* Detected Candlestick Pattern Strip */}
      <Card
        code="22"
        title="近期 K 線型態偵測紀錄"
        subtitle="規則型辨識多頭吞噬、空頭吞噬、十字星、錘子線與長紅突破"
        conceptId="patterns"
        knowledgeCtx={knowledgeCtx}
      >
        {patterns.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted">
            目前顯示區間內未偵測到顯著單／雙根反轉型態
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {patterns.map((p) => {
              const badgeCls =
                p.signal === "bullish"
                  ? "bg-up/20 text-up"
                  : p.signal === "bearish"
                    ? "bg-down/20 text-down"
                    : "bg-amber-500/20 text-amber-400";
              return (
                <div
                  key={`${p.time}-${p.name}`}
                  className="flex flex-col justify-between rounded-xl border border-line bg-elevated/60 p-3"
                >
                  <div>
                    <div className="mb-1 flex items-center justify-between gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-bold ${badgeCls}`}
                      >
                        {p.name}
                      </span>
                      <InfoBadge
                        conceptId="patterns"
                        context={knowledgeCtx}
                        label={`了解 ${p.name}`}
                      />
                    </div>
                    <div className="tabular font-mono text-[11px] text-muted">
                      {p.date} · 收盤 {p.price.toFixed(scale)}
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-muted">
                      {p.description}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
