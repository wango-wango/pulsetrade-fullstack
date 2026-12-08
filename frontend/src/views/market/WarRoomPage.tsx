import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import {
  dirClass,
  fmtCompact,
  fmtPct,
  fmtPrice,
  fmtTime,
} from "../../lib/format";
import { calcSMA, calcVWAP } from "../../lib/indicators";
import { useStore } from "../../store/useStore";
import type {
  Candle,
  ColorMode,
  HeavyweightsResponse,
  Interval,
} from "../../types";
import { Card } from "../../components/Card";
import { InfoBadge } from "../../components/InfoBadge";
import {
  MainCandleChart,
  computePOCPrice,
} from "../../components/MainCandleChart";

interface WarRoomTarget {
  symbol: string;
  label: string;
  priceScale: number;
}

const TARGETS: WarRoomTarget[] = [
  { symbol: "^TWII", label: "加權指數", priceScale: 2 },
  { symbol: "0050.TW", label: "元大台灣50", priceScale: 2 },
  { symbol: "2330.TW", label: "台積電", priceScale: 2 },
  { symbol: "SPX", label: "S&P 500", priceScale: 2 },
  { symbol: "AAPL", label: "AAPL", priceScale: 2 },
];

function DeltaMomentumSubChart({
  candles,
  colorMode,
}: {
  candles: Candle[];
  colorMode: ColorMode;
}) {
  const slice = useMemo(() => candles.slice(-60), [candles]);

  const series = useMemo(() => {
    let cum = 0;
    return slice.map((c) => {
      const range = Math.max(c.high - c.low, 1e-6);
      const bodyRatio = (c.close - c.open) / range;
      const signed =
        Math.abs(bodyRatio) < 0.05
          ? (c.close >= c.open ? 0.15 : -0.15) * c.volume
          : bodyRatio * c.volume;
      cum += signed;
      return { time: c.time, delta: signed, cumDelta: cum };
    });
  }, [slice]);

  if (series.length < 2) {
    return (
      <div className="flex h-36 items-center justify-center text-xs text-muted">
        尚無足夠量能資料計算累計淨動能
      </div>
    );
  }

  const w = 760;
  const h = 150;
  const pad = { l: 48, r: 16, t: 16, b: 20 };
  const plotW = w - pad.l - pad.r;
  const plotH = h - pad.t - pad.b;
  const midY = pad.t + plotH / 2;

  const maxAbsBar = Math.max(...series.map((s) => Math.abs(s.delta)), 1);
  const minCum = Math.min(...series.map((s) => s.cumDelta));
  const maxCum = Math.max(...series.map((s) => s.cumDelta));
  const cumSpan = Math.max(maxCum - minCum, 1);

  const upColor = colorMode === "tw" ? "#f05252" : "#26a69a";
  const downColor = colorMode === "tw" ? "#22c55e" : "#ef5350";

  const slot = plotW / series.length;
  const bw = Math.max(3, slot * 0.62);

  const linePts = series
    .map((s, i) => {
      const x = pad.l + i * slot + slot / 2;
      const y = pad.t + (1 - (s.cumDelta - minCum) / cumSpan) * plotH;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  const latestCum = series[series.length - 1].cumDelta;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: upColor }}
            />
            多方量能柱
          </span>
          <span className="flex items-center gap-1.5">
            <span
              className="inline-block h-2.5 w-2.5 rounded-sm"
              style={{ backgroundColor: downColor }}
            />
            空方量能柱
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-3.5 bg-amber-400" />
            累計淨動能 (Delta)
          </span>
        </div>
        <span className={`tabular font-mono font-bold ${dirClass(latestCum)}`}>
          累計淨動能 {latestCum >= 0 ? "+" : ""}
          {fmtCompact(latestCum)}
        </span>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="h-36 w-full rounded-xl border border-line/60 bg-bg/50"
      >
        <line
          x1={pad.l}
          x2={w - pad.r}
          y1={midY}
          y2={midY}
          stroke="rgb(var(--border-line))"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        <text
          x={pad.l - 6}
          y={midY}
          textAnchor="end"
          dominantBaseline="middle"
          className="fill-muted font-mono text-[9px]"
        >
          0
        </text>

        {series.map((s, i) => {
          const x = pad.l + i * slot + (slot - bw) / 2;
          const barH = (Math.abs(s.delta) / maxAbsBar) * (plotH / 2 - 4);
          const isPos = s.delta >= 0;
          return (
            <rect
              key={s.time}
              x={x}
              y={isPos ? midY - barH : midY}
              width={bw}
              height={Math.max(1.5, barH)}
              rx="1.5"
              fill={isPos ? upColor : downColor}
              fillOpacity="0.65"
            />
          );
        })}

        <polyline
          fill="none"
          stroke="#f59e0b"
          strokeWidth="2"
          points={linePts}
        />
      </svg>
    </div>
  );
}

export function WarRoomPage() {
  const colorMode = useStore((s) => s.colorMode);
  const select = useStore((s) => s.select);
  const setActiveTab = useStore((s) => s.setActiveTab);

  const [target, setTarget] = useState<WarRoomTarget>(TARGETS[0]);
  const [interval, setInterval_] = useState<Interval>("1D");
  const [candles, setCandles] = useState<Candle[]>([]);
  const [loadingCandles, setLoadingCandles] = useState(true);
  const [heavyweights, setHeavyweights] = useState<HeavyweightsResponse | null>(
    null,
  );
  const [loadingHeavy, setLoadingHeavy] = useState(true);

  // Overlay toggles
  const [showVWAP, setShowVWAP] = useState(true);
  const [showVWAPBands, setShowVWAPBands] = useState(false);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showMA, setShowMA] = useState(true);
  const [showPOC, setShowPOC] = useState(true);
  const [showOpenBaseline, setShowOpenBaseline] = useState(true);
  const [showSignals, setShowSignals] = useState(false);

  const loadCandles = useCallback(() => {
    setLoadingCandles(true);
    api
      .candles(target.symbol, interval, 260)
      .then((res) => setCandles(res.candles ?? []))
      .catch(() => setCandles([]))
      .finally(() => setLoadingCandles(false));
  }, [target.symbol, interval]);

  const loadHeavyweights = useCallback(() => {
    setLoadingHeavy(true);
    api
      .heavyweights()
      .then((res) => setHeavyweights(res))
      .catch(() => setHeavyweights(null))
      .finally(() => setLoadingHeavy(false));
  }, []);

  useEffect(() => {
    loadCandles();
  }, [loadCandles]);

  useEffect(() => {
    loadHeavyweights();
  }, [loadHeavyweights]);

  // Tactical metrics derived from candles
  const metrics = useMemo(() => {
    if (candles.length === 0) {
      return {
        price: 0,
        changePct: 0,
        vwap: null as number | null,
        vwapDistPct: null as number | null,
        poc: null as number | null,
        pocDistPct: null as number | null,
        score: 50,
        biasLabel: "資料載入中",
        biasTone: "neutral" as "bull" | "bear" | "neutral",
      };
    }
    const last = candles[candles.length - 1];
    const prev = candles.length > 1 ? candles[candles.length - 2] : null;
    const base = prev ? prev.close : last.open;
    const changePct = base > 0 ? ((last.close - base) / base) * 100 : 0;

    const vwap = calcVWAP(candles, 20);
    const vwapDistPct =
      vwap !== null && vwap > 0 ? ((last.close - vwap) / vwap) * 100 : null;

    const poc = computePOCPrice(candles);
    const pocDistPct =
      poc !== null && poc > 0 ? ((last.close - poc) / poc) * 100 : null;

    const ma5Arr = calcSMA(candles, 5);
    const ma20Arr = calcSMA(candles, 20);
    const lastMa5 = ma5Arr[ma5Arr.length - 1];
    const lastMa20 = ma20Arr[ma20Arr.length - 1];

    let score = 50;
    if (vwapDistPct !== null) {
      score += Math.max(-18, Math.min(18, vwapDistPct * 6));
    }
    if (pocDistPct !== null) {
      score += Math.max(-12, Math.min(12, pocDistPct * 4));
    }
    if (lastMa5 !== null && lastMa20 !== null && lastMa20 > 0) {
      const maSpread = ((lastMa5 - lastMa20) / lastMa20) * 100;
      score += Math.max(-12, Math.min(12, maSpread * 5));
    }
    score += Math.max(-8, Math.min(8, changePct * 3));
    const clamped = Math.round(Math.max(5, Math.min(95, score)));

    let biasLabel = "多空拉鋸";
    let biasTone: "bull" | "bear" | "neutral" = "neutral";
    if (clamped >= 70) {
      biasLabel = "強勢偏多";
      biasTone = "bull";
    } else if (clamped >= 56) {
      biasLabel = "震盪偏多";
      biasTone = "bull";
    } else if (clamped <= 30) {
      biasLabel = "弱勢偏空";
      biasTone = "bear";
    } else if (clamped <= 44) {
      biasLabel = "震盪偏空";
      biasTone = "bear";
    }

    return {
      price: last.close,
      changePct,
      vwap,
      vwapDistPct,
      poc,
      pocDistPct,
      score: clamped,
      biasLabel,
      biasTone,
    };
  }, [candles]);

  const top10Heavyweights = useMemo(
    () => (heavyweights?.items ?? []).slice(0, 10),
    [heavyweights],
  );

  const handleJumpLive = (sym: string) => {
    select(sym);
    setActiveTab("live");
  };

  const biasCls =
    metrics.biasTone === "bull"
      ? "border-up/40 bg-up/15 text-up"
      : metrics.biasTone === "bear"
        ? "border-down/40 bg-down/15 text-down"
        : "border-amber-400/40 bg-amber-500/15 text-amber-400";

  return (
    <div className="space-y-4">
      {/* Top Bar: Target Switcher & Interval */}
      <div className="card-surface flex flex-wrap items-center justify-between gap-3 p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="mr-1 flex items-center gap-2">
            <span className="text-sm font-extrabold tracking-tight text-ink">
              大盤即時戰情
            </span>
            <InfoBadge conceptId="vwap" label="大盤戰情室指標說明" />
          </div>
          <div className="flex flex-wrap items-center gap-1 rounded-xl bg-elevated p-1">
            {TARGETS.map((t) => (
              <button
                key={t.symbol}
                type="button"
                onClick={() => setTarget(t)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  target.symbol === t.symbol
                    ? "bg-accent text-white shadow-sm"
                    : "text-muted hover:text-ink"
                }`}
              >
                <span className="font-mono">{t.symbol}</span>{" "}
                <span className="hidden sm:inline">{t.label}</span>
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 rounded-xl bg-elevated p-1">
            {(["15m", "1H", "1D"] as const).map((iv) => (
              <button
                key={iv}
                type="button"
                onClick={() => setInterval_(iv)}
                className={`rounded-lg px-2.5 py-1 font-mono text-xs font-semibold transition ${
                  interval === iv
                    ? "bg-accent/20 text-accent"
                    : "text-muted hover:text-ink"
                }`}
              >
                {iv}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => {
              loadCandles();
              loadHeavyweights();
            }}
            className="rounded-xl border border-line bg-elevated px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
          >
            ↻ 更新
          </button>
        </div>
      </div>

      {/* Main Split: Left/Center Chart + Right Tactical Cards */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left/Center: Main Candle Chart + Delta Sub-chart */}
        <div className="space-y-4 xl:col-span-8">
          <Card
            code="T1"
            title={`${target.symbol} ${target.label} · 戰情主圖`}
            subtitle={`週期 ${interval} · 磁吸十字線與邊界鎖定 · 點擊上方膠囊切換疊加層`}
            conceptId="vwap"
          >
            {/* Overlay Toggle Pills */}
            <div className="mb-3 flex flex-wrap items-center gap-1.5">
              {[
                {
                  label: "VWAP",
                  active: showVWAP,
                  toggle: () => setShowVWAP((v) => !v),
                },
                {
                  label: "VWAP ±2σ",
                  active: showVWAPBands,
                  toggle: () => setShowVWAPBands((v) => !v),
                },
                {
                  label: "布林 BB",
                  active: showBollinger,
                  toggle: () => setShowBollinger((v) => !v),
                },
                {
                  label: "MA 5/20",
                  active: showMA,
                  toggle: () => setShowMA((v) => !v),
                },
                {
                  label: "爆量換手線 (POC)",
                  active: showPOC,
                  toggle: () => setShowPOC((v) => !v),
                },
                {
                  label: "開盤基準",
                  active: showOpenBaseline,
                  toggle: () => setShowOpenBaseline((v) => !v),
                },
                {
                  label: "多空訊號",
                  active: showSignals,
                  toggle: () => setShowSignals((v) => !v),
                },
              ].map((pill) => (
                <button
                  key={pill.label}
                  type="button"
                  onClick={pill.toggle}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                    pill.active
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-line bg-elevated text-muted hover:text-ink"
                  }`}
                >
                  {pill.active ? "● " : ""}
                  {pill.label}
                </button>
              ))}
            </div>

            {loadingCandles && candles.length === 0 ? (
              <div className="flex h-[500px] items-center justify-center text-xs text-muted">
                載入戰情 K 線中…
              </div>
            ) : (
              <MainCandleChart
                candles={candles}
                priceScale={target.priceScale}
                height={500}
                showMA={showMA}
                maPeriods={[5, 20]}
                showBollinger={showBollinger}
                showLevels={false}
                showVWAP={showVWAP}
                showVWAPBands={showVWAPBands}
                showPOC={showPOC}
                showOpenBaseline={showOpenBaseline}
                showSignals={showSignals}
                timeVisible={interval !== "1D"}
              />
            )}
          </Card>

          <Card
            code="T2"
            title="多空量能柱 + 累計淨動能 (Delta)"
            subtitle="依近 60 根 K 線實體方向與成交量估算淨買賣力道"
            conceptId="obv"
          >
            <DeltaMomentumSubChart candles={candles} colorMode={colorMode} />
          </Card>
        </div>

        {/* Right: Tactical Cards */}
        <div className="space-y-4 xl:col-span-4">
          {/* Card 1: 多空能量總評 */}
          <Card
            code="T3"
            title="多空能量總評"
            subtitle="綜合 VWAP、POC 籌碼位階與均線動能"
            conceptId="radar"
            headerRight={
              <span
                className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${biasCls}`}
              >
                {metrics.biasLabel}
              </span>
            }
          >
            <div className="space-y-3">
              <div className="flex items-end justify-between">
                <div>
                  <div className="text-[11px] text-muted">綜合多空分數</div>
                  <div className="tabular font-mono text-3xl font-extrabold text-accent">
                    {metrics.score}
                    <span className="text-sm font-normal text-muted">/100</span>
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-muted">最新漲跌幅</div>
                  <div
                    className={`tabular font-mono text-base font-bold ${dirClass(metrics.changePct)}`}
                  >
                    {fmtPct(metrics.changePct)}
                  </div>
                </div>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-elevated">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-down via-amber-400 to-up transition-all"
                  style={{ width: `${metrics.score}%` }}
                />
              </div>
            </div>
          </Card>

          {/* Card 2: 成交價 & 主力均價線 (VWAP) + POC */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-1">
            <Card
              code="T4"
              title="成交價 & 主力均價線 (VWAP)"
              subtitle="現價與 20 期成交量加權成本線乖離距離"
              conceptId="vwap"
            >
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-xl bg-elevated p-3">
                  <div className="text-[11px] text-muted">成交價</div>
                  <div className="tabular mt-0.5 font-mono text-lg font-bold text-ink">
                    {metrics.price > 0
                      ? fmtPrice(metrics.price, target.priceScale)
                      : "--"}
                  </div>
                </div>
                <div className="rounded-xl bg-elevated p-3">
                  <div className="text-[11px] text-muted">主力均價 (VWAP)</div>
                  <div className="tabular mt-0.5 font-mono text-lg font-bold text-sky-400">
                    {metrics.vwap !== null
                      ? fmtPrice(metrics.vwap, target.priceScale)
                      : "--"}
                  </div>
                </div>
              </div>
              <div className="mt-2.5 flex items-center justify-between rounded-xl border border-line/70 bg-elevated/50 px-3 py-2 text-xs">
                <span className="text-muted">距離 VWAP</span>
                <span
                  className={`tabular font-mono font-bold ${dirClass(metrics.vwapDistPct ?? 0)}`}
                >
                  {metrics.vwapDistPct !== null
                    ? `${metrics.vwapDistPct >= 0 ? "+" : ""}${metrics.vwapDistPct.toFixed(2)}% (${metrics.vwapDistPct >= 0 ? "站上成本" : "跌破成本"})`
                    : "--"}
                </span>
              </div>
            </Card>

            <Card
              code="T5"
              title="爆量換手線 (POC)"
              subtitle="近 90 期最大成交量密集換手價位"
              conceptId="supportResistance"
            >
              <div className="flex items-center justify-between rounded-xl bg-elevated p-3">
                <div>
                  <div className="text-[11px] text-muted">POC 關鍵價位</div>
                  <div className="tabular mt-0.5 font-mono text-xl font-bold text-amber-400">
                    {metrics.poc !== null
                      ? fmtPrice(metrics.poc, target.priceScale)
                      : "--"}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] text-muted">距 POC 偏離</div>
                  <div
                    className={`tabular mt-0.5 font-mono text-sm font-bold ${dirClass(metrics.pocDistPct ?? 0)}`}
                  >
                    {metrics.pocDistPct !== null
                      ? `${metrics.pocDistPct >= 0 ? "+" : ""}${metrics.pocDistPct.toFixed(2)}%`
                      : "--"}
                  </div>
                </div>
              </div>
            </Card>
          </div>

          {/* Card 3: 前十大權值股即時動向・加權指數點數貢獻雷達 */}
          <Card
            code="T6"
            title="前十大權值股即時動向・加權指數點數貢獻雷達"
            subtitle={
              heavyweights
                ? `合計貢獻 ${heavyweights.totalContribution >= 0 ? "+" : ""}${heavyweights.totalContribution.toFixed(2)} 點 · 漲 ${heavyweights.upCount} / 跌 ${heavyweights.downCount} · ${fmtTime(heavyweights.timestamp)}`
                : "即時追蹤台股前十大權值點數影響"
            }
            conceptId="radar"
            headerRight={
              <button
                type="button"
                onClick={() => setActiveTab("weights")}
                className="rounded-lg bg-accent/15 px-2 py-1 text-[11px] font-semibold text-accent hover:bg-accent hover:text-white"
              >
                熱力圖 →
              </button>
            }
          >
            {loadingHeavy && top10Heavyweights.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted">
                載入權值貢獻雷達中…
              </div>
            ) : top10Heavyweights.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted">
                尚無權值股即時資料
              </div>
            ) : (
              <div className="space-y-1.5">
                {top10Heavyweights.map((item) => (
                  <button
                    key={item.symbol}
                    type="button"
                    onClick={() => handleJumpLive(item.symbol)}
                    className="flex w-full items-center justify-between rounded-xl border border-line/50 bg-elevated/50 px-2.5 py-1.5 text-left text-xs transition hover:border-accent"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="font-mono font-bold text-ink">
                        {item.symbol.replace(".TW", "")}
                      </span>
                      <span className="truncate text-muted">{item.name}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2.5 font-mono">
                      <span className="text-ink">
                        {fmtPrice(item.price, 2)}
                      </span>
                      <span
                        className={`w-14 text-right ${dirClass(item.changePercent)}`}
                      >
                        {fmtPct(item.changePercent)}
                      </span>
                      <span
                        className={`w-16 text-right font-bold ${dirClass(item.contributionPoints)}`}
                      >
                        {item.contributionPoints >= 0 ? "+" : ""}
                        {item.contributionPoints.toFixed(1)}點
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
