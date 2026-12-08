import { useId, useMemo, useState } from "react";
import { dirClass, fmtPct, fmtPrice, fmtTime } from "../../lib/format";
import type {
  PortfolioHealthResponse,
  PortfolioInsightsResponse,
  PositionItem,
  PricePositionItem,
  QuadrantPoint,
} from "../../types";
import {
  DividendForecastCard,
  EquityCurveCard,
  HoldingNewsCard,
  MonthlyRevenueCard,
  RecentViewsCard,
  TodayPulseCard,
} from "./PortfolioInsightsCards";

export type HealthSectionFilter =
  | "all"
  | "today"
  | "curve"
  | "dividends"
  | "revenues"
  | "news"
  | "concentration_etf"
  | "quadrant_stress"
  | "price_perf";

type PerfSortKey = "week1" | "month1" | "quarter1";
type SortDir = "desc" | "asc";

interface PortfolioHealthPanelProps {
  health: PortfolioHealthResponse | null;
  loading: boolean;
  error: string | null;
  insights?: PortfolioInsightsResponse | null;
  insightsLoading?: boolean;
  insightsError?: string | null;
  positions?: PositionItem[];
  onRefresh: () => void;
  onSelectSymbol: (symbol: string) => void;
}

const FILTER_PILLS: { key: HealthSectionFilter; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "today", label: "今日動態" },
  { key: "curve", label: "比大盤與回撤" },
  { key: "dividends", label: "股利預估" },
  { key: "revenues", label: "月營收" },
  { key: "news", label: "持股新聞" },
  { key: "concentration_etf", label: "集中度與ETF" },
  { key: "quadrant_stress", label: "賺賠與壓力" },
  { key: "price_perf", label: "位置與表現" },
];

const CONCENTRATION_PALETTE = [
  "#7c8cf8", // indigo
  "#38bdf8", // sky
  "#f59e0b", // amber
  "#a855f7", // violet
  "#14b8a6", // teal
];

function fmtTwd(n: number | undefined, signed = false): string {
  if (n === undefined || Number.isNaN(n)) return "--";
  const abs = Math.abs(Math.round(n));
  const formatted = abs.toLocaleString("en-US");
  if (signed) {
    if (n > 0) return `+NT$ ${formatted}`;
    if (n < 0) return `-NT$ ${formatted}`;
    return "NT$ 0";
  }
  return n < 0 ? `-NT$ ${formatted}` : `NT$ ${formatted}`;
}

function fmtWan(n: number | undefined): string {
  if (n === undefined || Number.isNaN(n)) return "--";
  const sign = n < 0 ? "-" : n > 0 ? "+" : "";
  const wan = Math.abs(n) / 10_000;
  return `${sign}${wan.toFixed(wan >= 100 ? 1 : 2)} 萬`;
}

function AiAdviceBox({ text }: { text: string }) {
  if (!text) return null;
  return (
    <div className="mt-4 rounded-xl border border-accent/30 bg-accent/[0.08] px-3.5 py-3">
      <div className="flex items-start gap-2.5">
        <span className="mt-0.5 inline-flex shrink-0 items-center rounded-lg bg-accent/20 px-2 py-0.5 text-[11px] font-bold text-accent">
          🤖 健檢建議
        </span>
        <p className="text-xs leading-relaxed text-ink/90">{text}</p>
      </div>
    </div>
  );
}

function tagBadgeClass(tag: string): string {
  if (tag.includes("破線") || tag.includes("弱勢")) {
    return "border-down/35 bg-down/15 text-down";
  }
  if (tag.includes("回落") || tag.includes("注意") || tag.includes("套牢")) {
    return "border-amber-400/35 bg-amber-500/15 text-amber-300";
  }
  if (tag.includes("創高") || tag.includes("強勢")) {
    return "border-up/35 bg-up/15 text-up";
  }
  return "border-accent/35 bg-accent/15 text-accent";
}

function MiniSparkline({
  values,
  positive,
}: {
  values: number[];
  positive: boolean;
}) {
  const gradId = useId();
  if (!values || values.length < 2) {
    return (
      <div className="flex h-10 w-28 items-center justify-center rounded-lg bg-elevated/50 text-[10px] text-muted">
        無走勢
      </div>
    );
  }
  const w = 120;
  const h = 40;
  const padX = 3;
  const padY = 4;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const coords = values.map((v, idx) => {
    const x = padX + (idx / (values.length - 1)) * (w - padX * 2);
    const y = h - padY - ((v - min) / span) * (h - padY * 2);
    return { x, y };
  });
  const linePath = coords
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const areaPath = `${linePath} L${coords[coords.length - 1].x.toFixed(1)},${h - padY} L${coords[0].x.toFixed(1)},${h - padY} Z`;
  const strokeColor = positive
    ? "rgb(var(--color-up))"
    : "rgb(var(--color-down))";
  const last = coords[coords.length - 1];

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="h-10 w-28 shrink-0 overflow-visible"
      role="img"
      aria-label="近 30 日股價走勢圖"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0.0" />
        </linearGradient>
      </defs>
      <path d={areaPath} fill={`url(#${gradId})`} />
      <path
        d={linePath}
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx={last.x} cy={last.y} r="2.6" fill={strokeColor} />
    </svg>
  );
}

function QuadrantBubbleChart({
  points,
  largeThresholdPercent,
  onSelectSymbol,
}: {
  points: QuadrantPoint[];
  largeThresholdPercent: number;
  onSelectSymbol: (symbol: string) => void;
}) {
  const [hovered, setHovered] = useState<QuadrantPoint | null>(null);
  const glowUpId = useId();
  const glowDownId = useId();

  const W = 680;
  const H = 360;
  const padL = 56;
  const padR = 28;
  const padT = 26;
  const padB = 46;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const { xMax, yMin, yMax } = useMemo(() => {
    const maxW = points.reduce((acc, p) => Math.max(acc, p.weightPercent), 0);
    const minP = points.reduce((acc, p) => Math.min(acc, p.pnlPercent), 0);
    const maxP = points.reduce((acc, p) => Math.max(acc, p.pnlPercent), 0);

    const computedXMax = Math.max(
      Math.ceil(Math.max(maxW * 1.18, largeThresholdPercent * 2.1, 28) / 5) * 5,
      30,
    );
    const computedYMin = Math.min(-30, Math.floor((minP - 8) / 10) * 10);
    const computedYMax = Math.max(100, Math.ceil((maxP + 10) / 20) * 20);
    return { xMax: computedXMax, yMin: computedYMin, yMax: computedYMax };
  }, [points, largeThresholdPercent]);

  const toX = (wPct: number) =>
    padL + (Math.max(0, Math.min(wPct, xMax)) / xMax) * plotW;
  const toY = (pnlPct: number) =>
    padT +
    ((yMax - Math.max(yMin, Math.min(pnlPct, yMax))) / (yMax - yMin)) * plotH;

  const threshX = toX(largeThresholdPercent);
  const zeroY = toY(0);

  const yTicks = useMemo(() => {
    const ticks = new Set<number>([yMin, 0, yMax]);
    const step = yMax - yMin > 160 ? 40 : 25;
    for (let v = Math.ceil(yMin / step) * step; v < yMax; v += step) {
      ticks.add(v);
    }
    return Array.from(ticks).sort((a, b) => a - b);
  }, [yMin, yMax]);

  return (
    <div className="mt-4 space-y-2">
      <div className="relative overflow-x-auto rounded-xl border border-line/80 bg-elevated/35 p-2">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="h-auto w-full min-w-[540px] select-none"
          role="img"
          aria-label="持股賺賠四象限氣泡圖"
        >
          <defs>
            <filter id={glowUpId} x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
            <filter
              id={glowDownId}
              x="-50%"
              y="-50%"
              width="200%"
              height="200%"
            >
              <feGaussianBlur stdDeviation="4" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Top-right zone: 大部位賺 */}
          <rect
            x={threshX}
            y={padT}
            width={padL + plotW - threshX}
            height={Math.max(0, zeroY - padT)}
            fill="rgb(var(--color-up))"
            fillOpacity={0.08}
          />
          {/* Bottom-right zone: 危險注意區 (amber warning) */}
          <rect
            x={threshX}
            y={zeroY}
            width={padL + plotW - threshX}
            height={Math.max(0, padT + plotH - zeroY)}
            fill="#f59e0b"
            fillOpacity={0.11}
          />

          {/* Horizontal Y gridlines & labels */}
          {yTicks.map((val) => {
            const y = toY(val);
            const isZero = val === 0;
            return (
              <g key={val}>
                <line
                  x1={padL}
                  x2={padL + plotW}
                  y1={y}
                  y2={y}
                  stroke={
                    isZero
                      ? "rgb(var(--text-muted))"
                      : "rgb(var(--border-line))"
                  }
                  strokeOpacity={isZero ? 0.7 : 0.45}
                  strokeWidth={isZero ? 1.2 : 1}
                  strokeDasharray={isZero ? undefined : "3 4"}
                />
                <text
                  x={padL - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-muted text-[10px] font-mono"
                >
                  {val > 0 ? `+${val}%` : `${val}%`}
                </text>
              </g>
            );
          })}

          {/* Vertical threshold line */}
          <line
            x1={threshX}
            x2={threshX}
            y1={padT}
            y2={padT + plotH}
            stroke="rgb(var(--accent))"
            strokeOpacity={0.7}
            strokeWidth={1.5}
            strokeDasharray="5 4"
          />

          {/* Quadrant labels */}
          <text
            x={padL + 10}
            y={padT + 18}
            className="fill-muted text-[11px] font-semibold"
            opacity={0.8}
          >
            小部位賺
          </text>
          <text
            x={padL + plotW - 10}
            y={padT + 18}
            textAnchor="end"
            fill="rgb(var(--color-up))"
            className="text-[11px] font-bold"
          >
            大部位賺 · 核心引擎
          </text>
          <text
            x={padL + 10}
            y={padT + plotH - 10}
            className="fill-muted text-[11px] font-semibold"
            opacity={0.8}
          >
            小部位賠
          </text>
          <text
            x={padL + plotW - 10}
            y={padT + plotH - 10}
            textAnchor="end"
            fill="#fbbf24"
            className="text-[11px] font-bold"
          >
            ⚠ 危險注意區
          </text>

          {/* X-axis bottom labels */}
          <text
            x={padL}
            y={H - 14}
            textAnchor="start"
            className="fill-muted text-[11px]"
          >
            ← 占比小
          </text>
          <text
            x={threshX}
            y={H - 14}
            textAnchor="middle"
            fill="rgb(var(--accent))"
            className="text-[11px] font-bold"
          >
            大部位 ≥ {largeThresholdPercent}%
          </text>
          <text
            x={padL + plotW}
            y={H - 14}
            textAnchor="end"
            className="fill-muted text-[11px]"
          >
            占比大 →
          </text>

          {/* Bubbles */}
          {points.map((pt) => {
            const cx = toX(pt.weightPercent);
            const cy = toY(pt.pnlPercent);
            const r = Math.max(
              9,
              Math.min(22, 8 + Math.sqrt(Math.max(pt.weightPercent, 1)) * 2.4),
            );
            const isWin = pt.pnlPercent >= 0;
            const color = isWin
              ? "rgb(var(--color-up))"
              : "rgb(var(--color-down))";
            const isHovered = hovered?.symbol === pt.symbol;
            const labelOnLeft = cx > padL + plotW - 95;

            return (
              <g
                key={pt.symbol}
                role="button"
                tabIndex={0}
                aria-label={`${pt.name} (${pt.symbol}) 占比 ${pt.weightPercent.toFixed(1)}% 報酬 ${fmtPct(pt.pnlPercent)}`}
                onClick={() => onSelectSymbol(pt.symbol)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectSymbol(pt.symbol);
                  }
                }}
                onMouseEnter={() => setHovered(pt)}
                onMouseLeave={() => setHovered(null)}
                className="cursor-pointer outline-none"
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={r + (isHovered ? 6 : 3)}
                  fill={color}
                  fillOpacity={isHovered ? 0.32 : 0.16}
                />
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHovered ? r + 1.5 : r}
                  fill={color}
                  fillOpacity={0.85}
                  stroke="rgb(var(--text-primary))"
                  strokeWidth={isHovered ? 2 : 1}
                  strokeOpacity={isHovered ? 0.95 : 0.35}
                  filter={`url(#${isWin ? glowUpId : glowDownId})`}
                />
                <text
                  x={labelOnLeft ? cx - r - 6 : cx + r + 6}
                  y={cy + 4}
                  textAnchor={labelOnLeft ? "end" : "start"}
                  className="fill-ink text-[11px] font-semibold"
                >
                  {pt.name}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Interactive hover bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/70 bg-elevated/40 px-3 py-2 text-[11px]">
        {hovered ? (
          <>
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-ink">
                {hovered.symbol}
              </span>
              <span className="font-semibold text-ink">{hovered.name}</span>
              <span className="rounded bg-elevated px-1.5 py-0.5 font-mono text-[10px] text-muted">
                占比 {hovered.weightPercent.toFixed(1)}%
              </span>
            </div>
            <div className="tabular flex items-center gap-3 font-mono">
              <span className={`font-bold ${dirClass(hovered.pnlPercent)}`}>
                報酬 {fmtPct(hovered.pnlPercent)}
              </span>
              <span className={`font-semibold ${dirClass(hovered.pnlAmount)}`}>
                {fmtTwd(hovered.pnlAmount, true)}
              </span>
              <span className="text-muted">點擊查看即時報價 →</span>
            </div>
          </>
        ) : (
          <span className="text-muted">
            滑鼠移至任一氣泡查看詳細損益，點擊氣泡即可跳轉至即時看盤
          </span>
        )}
      </div>
    </div>
  );
}

export function PortfolioHealthPanel({
  health,
  loading,
  error,
  insights = null,
  insightsLoading = false,
  insightsError = null,
  positions = [],
  onRefresh,
  onSelectSymbol,
}: PortfolioHealthPanelProps) {
  const [filter, setFilter] = useState<HealthSectionFilter>("all");
  const [perfSortKey, setPerfSortKey] = useState<PerfSortKey>("month1");
  const [perfSortDir, setPerfSortDir] = useState<SortDir>("desc");

  const showSection = (key: Exclude<HealthSectionFilter, "all">) =>
    filter === "all" || filter === key;

  const handleSortToggle = (key: PerfSortKey) => {
    if (perfSortKey === key) {
      setPerfSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setPerfSortKey(key);
      setPerfSortDir("desc");
    }
  };

  const sortedPerformanceRows = useMemo(() => {
    const rows = health?.performance.rows ?? [];
    const benchmark = rows.filter((r) => r.isBenchmark);
    const holdings = rows.filter((r) => !r.isBenchmark);
    holdings.sort((a, b) => {
      const av = a[perfSortKey] ?? Number.NEGATIVE_INFINITY;
      const bv = b[perfSortKey] ?? Number.NEGATIVE_INFINITY;
      return perfSortDir === "desc" ? bv - av : av - bv;
    });
    return [...benchmark, ...holdings];
  }, [health?.performance.rows, perfSortKey, perfSortDir]);

  if (loading && !health) {
    return (
      <div className="space-y-3 p-4">
        <div className="h-10 animate-pulse rounded-xl bg-elevated/60" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-52 animate-pulse rounded-2xl border border-line bg-elevated/40"
            />
          ))}
        </div>
      </div>
    );
  }

  if (error && !health) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 px-4 py-12 text-center">
        <div className="text-sm font-semibold text-down">
          無法載入庫存健檢報告
        </div>
        <p className="text-xs text-muted">{error}</p>
        <button
          type="button"
          onClick={onRefresh}
          className="rounded-xl bg-accent px-3.5 py-1.5 text-xs font-bold text-white hover:bg-accentSoft"
        >
          重新載入
        </button>
      </div>
    );
  }

  if (!health || health.positionCount === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-2 px-4 py-14 text-center">
        <div className="text-2xl">🏥</div>
        <div className="text-sm font-bold text-ink">尚無可健檢的庫存持股</div>
        <p className="max-w-sm text-xs text-muted">
          新增台股或 ETF 買進交易後，系統將自動為您進行集中度、ETF
          成分股穿透、四象限損益與大盤壓力測試診斷。
        </p>
      </div>
    );
  }

  const {
    concentration,
    etfLookThrough,
    quadrant,
    stressTest,
    pricePositions,
    performance,
  } = health;

  const maxEtfExposure = Math.max(
    ...etfLookThrough.exposures.map((e) => e.totalPercent),
    35,
  );
  const maxStressAbsPct = Math.max(
    ...stressTest.scenarios.map((s) => Math.abs(s.impactPercent)),
    10,
  );

  return (
    <div className="space-y-4 p-4">
      {/* Quick-filter anchor pills & metadata */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-line/80 bg-elevated/40 px-3 py-2.5">
        <div
          className="flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="健檢項目快速篩選"
        >
          {FILTER_PILLS.map((pill) => {
            const active = filter === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                onClick={() => setFilter(pill.key)}
                aria-pressed={active}
                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? "bg-accent text-white shadow-sm"
                    : "border border-line/80 bg-panel/70 text-muted hover:border-accent/40 hover:text-ink"
                }`}
              >
                {pill.label}
              </button>
            );
          })}
        </div>
        <div className="tabular flex items-center gap-2 font-mono text-[11px] text-muted">
          <span>總持股 {health.positionCount} 檔</span>
          <span>·</span>
          <span>市值 {fmtTwd(health.totalMarketValue)}</span>
          {health.asOf && (
            <>
              <span>·</span>
              <span>健檢時間 {fmtTime(health.asOf)}</span>
            </>
          )}
        </div>
      </div>

      {/* Phase 2 + Phase 1 Indigo Night Cards */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
        {/* Phase 2 Insights non-blocking error / loading banner */}
        {insightsError && !insights && (
          <div
            role="alert"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-2.5 text-xs text-ink xl:col-span-2"
          >
            <span>投資動態載入失敗：{insightsError}</span>
            <button
              type="button"
              onClick={onRefresh}
              className="rounded-lg bg-accent/20 px-2.5 py-1 text-[11px] font-bold text-accent hover:bg-accent/30"
            >
              重試
            </button>
          </div>
        )}

        {insightsLoading && !insights && (
          <div className="h-56 animate-pulse rounded-2xl border border-line bg-elevated/40 xl:col-span-2" />
        )}

        {/* Phase 2 Card A: 今日庫存戰報頭 + 今日提醒 + 損益歸因長條 */}
        {insights && showSection("today") && (
          <TodayPulseCard
            todayPulse={insights.todayPulse}
            reminders={insights.reminders}
            asOf={insights.asOf}
            onSelectSymbol={onSelectSymbol}
          />
        )}

        {/* Phase 2 Card B: 資產 vs 大盤曲線 ＋ 資產離高點多遠 */}
        {insights && showSection("curve") && (
          <EquityCurveCard equityCurve={insights.equityCurve} />
        )}

        {/* Phase 2 Card C: 持股股利與月配息預估 */}
        {insights && showSection("dividends") && (
          <DividendForecastCard
            dividends={insights.dividends}
            onSelectSymbol={onSelectSymbol}
          />
        )}

        {/* Phase 2 Card D: 持股月營收亮點掃描 */}
        {insights && showSection("revenues") && (
          <MonthlyRevenueCard
            revenues={insights.revenues}
            onSelectSymbol={onSelectSymbol}
          />
        )}

        {/* Phase 2 Card E: 持股專屬新聞 */}
        {insights && showSection("news") && (
          <HoldingNewsCard
            news={insights.news}
            onSelectSymbol={onSelectSymbol}
          />
        )}

        {/* Phase 2 Card F: 你常看的股票 */}
        {showSection("today") && (
          <RecentViewsCard
            positions={positions}
            onSelectSymbol={onSelectSymbol}
          />
        )}

        {/* Card 1: 持股集中度 */}
        {showSection("concentration_etf") && (
          <article
            id="health-concentration"
            className="card-surface flex flex-col justify-between p-5"
          >
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
                  01 · 持股集中度
                </span>
                <span className="tabular rounded-lg bg-elevated px-2.5 py-0.5 font-mono text-[11px] font-semibold text-ink">
                  前 3 大占 {concentration.top3Percent.toFixed(1)}%
                </span>
              </div>
              <h3 className="mt-2 text-base font-extrabold leading-snug text-ink sm:text-lg">
                {concentration.summary}
              </h3>

              {/* Multi-color horizontal stacked proportion bar */}
              <div
                className="mt-4 flex h-8 w-full overflow-hidden rounded-xl border border-line/70 bg-elevated/60"
                role="img"
                aria-label="持股集中度堆疊比例條"
              >
                {concentration.topItems.map((item, idx) => {
                  const color =
                    CONCENTRATION_PALETTE[idx % CONCENTRATION_PALETTE.length];
                  return (
                    <div
                      key={item.symbol}
                      style={{
                        width: `${Math.max(item.weightPercent, 0)}%`,
                        backgroundColor: color,
                      }}
                      title={`${item.name} (${item.symbol}) ${item.weightPercent.toFixed(1)}%`}
                      className="flex items-center justify-center overflow-hidden px-1 text-[11px] font-bold text-white transition-all"
                    >
                      {item.weightPercent >= 10 && (
                        <span className="tabular truncate">
                          {item.weightPercent.toFixed(0)}%
                        </span>
                      )}
                    </div>
                  );
                })}
                {concentration.restPercent > 0 && (
                  <div
                    style={{ width: `${concentration.restPercent}%` }}
                    title={`其餘持股 ${concentration.restPercent.toFixed(1)}%`}
                    className="flex items-center justify-center overflow-hidden bg-slate-600/50 px-1 text-[11px] font-semibold text-slate-200"
                  >
                    {concentration.restPercent >= 10 && (
                      <span className="tabular truncate">
                        {concentration.restPercent.toFixed(0)}%
                      </span>
                    )}
                  </div>
                )}
              </div>

              {/* Color-coded legend */}
              <div className="mt-3.5 flex flex-wrap gap-2">
                {concentration.topItems.map((item, idx) => {
                  const color =
                    CONCENTRATION_PALETTE[idx % CONCENTRATION_PALETTE.length];
                  return (
                    <button
                      key={item.symbol}
                      type="button"
                      onClick={() => onSelectSymbol(item.symbol)}
                      className="flex items-center gap-1.5 rounded-lg border border-line/80 bg-elevated/50 px-2.5 py-1 text-xs transition hover:border-accent/50 hover:bg-elevated"
                    >
                      <span
                        className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm"
                        style={{ backgroundColor: color }}
                      />
                      <span className="font-semibold text-ink">
                        {item.name}
                      </span>
                      <span className="tabular font-mono font-bold text-accent">
                        {item.weightPercent.toFixed(1)}%
                      </span>
                    </button>
                  );
                })}
                {concentration.restPercent > 0 && (
                  <div className="flex items-center gap-1.5 rounded-lg border border-line/60 bg-elevated/30 px-2.5 py-1 text-xs text-muted">
                    <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-sm bg-slate-500/70" />
                    <span>其餘持股</span>
                    <span className="tabular font-mono font-semibold">
                      {concentration.restPercent.toFixed(1)}%
                    </span>
                  </div>
                )}
              </div>
            </div>

            <AiAdviceBox text={concentration.advice} />
          </article>
        )}

        {/* Card 2: 看透 ETF 實際持股 */}
        {showSection("concentration_etf") && (
          <article
            id="health-etf"
            className="card-surface flex flex-col justify-between p-5"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
                  02 · 看透 ETF 實際持股
                </span>
                <div className="flex items-center gap-3 text-[11px] text-muted">
                  <span className="flex items-center gap-1">
                    <span className="inline-block h-2.5 w-2.5 rounded-sm bg-orange-500" />
                    直接持有
                  </span>
                  <span className="flex items-center gap-1">
                    <span
                      className="inline-block h-2.5 w-2.5 rounded-sm border border-amber-300/60"
                      style={{
                        backgroundImage:
                          "repeating-linear-gradient(135deg, #fbbf24 0px, #fbbf24 3px, rgba(251,191,36,0.35) 3px, rgba(251,191,36,0.35) 6px)",
                      }}
                    />
                    透過 ETF
                  </span>
                </div>
              </div>

              <h3 className="mt-2 text-base font-extrabold leading-snug text-ink sm:text-lg">
                {etfLookThrough.headline}
              </h3>

              {/* Stacked horizontal bars per stock */}
              <div className="mt-4 space-y-3">
                {etfLookThrough.exposures.length === 0 ? (
                  <p className="text-xs text-muted">
                    目前持股無明顯重複的 ETF 穿透成分股。
                  </p>
                ) : (
                  etfLookThrough.exposures.map((exp) => {
                    const directW = (exp.directPercent / maxEtfExposure) * 100;
                    const etfW = (exp.etfPercent / maxEtfExposure) * 100;
                    return (
                      <div key={exp.symbol} className="space-y-1">
                        <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => onSelectSymbol(exp.symbol)}
                              className="font-bold text-ink transition hover:text-accent"
                            >
                              {exp.name}
                            </button>
                            <span className="font-mono text-[10px] text-muted">
                              {exp.symbol}
                            </span>
                            {exp.etfSources.map((src) => (
                              <span
                                key={src}
                                className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-medium text-amber-300"
                              >
                                {src}
                              </span>
                            ))}
                          </div>
                          <div className="tabular flex items-baseline gap-1.5 font-mono">
                            <span className="text-[10px] text-muted">
                              直 {exp.directPercent.toFixed(1)}% + ETF{" "}
                              {exp.etfPercent.toFixed(1)}%
                            </span>
                            <span className="font-extrabold text-amber-300">
                              {exp.totalPercent.toFixed(1)}%
                            </span>
                          </div>
                        </div>

                        <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-elevated/80">
                          {exp.directPercent > 0 && (
                            <div
                              style={{ width: `${directW}%` }}
                              className="h-full bg-orange-500 transition-all"
                              title={`直接持有 ${exp.directPercent.toFixed(1)}%`}
                            />
                          )}
                          {exp.etfPercent > 0 && (
                            <div
                              style={{
                                width: `${etfW}%`,
                                backgroundImage:
                                  "repeating-linear-gradient(135deg, #fbbf24 0px, #fbbf24 4px, rgba(251,191,36,0.45) 4px, rgba(251,191,36,0.45) 8px)",
                              }}
                              className="h-full transition-all"
                              title={`透過 ETF ${exp.etfPercent.toFixed(1)}%`}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <AiAdviceBox text={etfLookThrough.advice} />
          </article>
        )}

        {/* Card 3: 持股賺賠四象限 */}
        {showSection("quadrant_stress") && (
          <article
            id="health-quadrant"
            className="card-surface p-5 xl:col-span-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
                03 · 持股賺賠四象限
              </span>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span className="tabular rounded-lg border border-up/30 bg-up/15 px-2.5 py-0.5 font-semibold text-up">
                  大部位賺 {quadrant.largeWinningCount} 檔（占資產{" "}
                  {quadrant.largeWinningAssetPercent.toFixed(1)}%）
                </span>
                <span
                  className={`tabular rounded-lg border px-2.5 py-0.5 font-semibold ${
                    quadrant.dangerCount > 0
                      ? "border-amber-400/40 bg-amber-500/15 text-amber-300"
                      : "border-line bg-elevated text-muted"
                  }`}
                >
                  危險注意區 {quadrant.dangerCount} 檔
                </span>
              </div>
            </div>

            <h3 className="mt-2 text-base font-extrabold leading-snug text-ink sm:text-lg">
              {quadrant.headline}
            </h3>

            <QuadrantBubbleChart
              points={quadrant.points}
              largeThresholdPercent={quadrant.largeThresholdPercent}
              onSelectSymbol={onSelectSymbol}
            />
          </article>
        )}

        {/* Card 4: 大盤下跌壓力測試 */}
        {showSection("quadrant_stress") && (
          <article
            id="health-stress"
            className="card-surface flex flex-col justify-between p-5"
          >
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
                  04 · 大盤下跌壓力測試
                </span>
                <span className="tabular rounded-lg border border-accent/35 bg-accent/15 px-2.5 py-0.5 font-mono text-[11px] font-bold text-accent">
                  組合加權 Beta {stressTest.portfolioBeta.toFixed(2)}
                </span>
              </div>

              <h3 className="mt-2 text-base font-extrabold leading-snug text-ink sm:text-lg">
                {stressTest.headline}
              </h3>

              {/* Quick impact summary chips */}
              <div className="mt-3 grid grid-cols-2 gap-2.5">
                <div className="rounded-xl border border-line/80 bg-elevated/50 px-3 py-2">
                  <div className="text-[11px] text-muted">台股大盤 -5%</div>
                  <div className="tabular mt-0.5 font-mono text-sm font-extrabold text-down">
                    {fmtWan(stressTest.twDrop5Impact)}
                  </div>
                </div>
                <div className="rounded-xl border border-line/80 bg-elevated/50 px-3 py-2">
                  <div className="text-[11px] text-muted">台股大盤 -10%</div>
                  <div className="tabular mt-0.5 font-mono text-sm font-extrabold text-down">
                    {fmtWan(stressTest.twDrop10Impact)}
                  </div>
                </div>
              </div>

              {/* Scenario horizontal impact bars */}
              <div className="mt-4 space-y-3">
                {stressTest.scenarios.map((sc) => {
                  const pctWidth = Math.min(
                    100,
                    (Math.abs(sc.impactPercent) / maxStressAbsPct) * 100,
                  );
                  return (
                    <div
                      key={sc.label}
                      className="rounded-xl border border-line/70 bg-elevated/35 p-3"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-ink">
                            {sc.label}
                          </div>
                          <div className="text-[11px] text-muted">
                            {sc.sublabel}
                          </div>
                        </div>
                        <div className="tabular text-right font-mono">
                          <div className="text-xs font-extrabold text-down">
                            {fmtTwd(sc.impactAmount, true)}
                          </div>
                          <div className="text-[11px] font-semibold text-down/90">
                            {fmtPct(sc.impactPercent)}
                          </div>
                        </div>
                      </div>
                      <div className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-panel">
                        <div
                          style={{ width: `${Math.max(pctWidth, 4)}%` }}
                          className="h-full rounded-full bg-gradient-to-r from-amber-500 to-down transition-all"
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </article>
        )}

        {/* Card 5: 股價位置與破線警報 */}
        {showSection("price_perf") && (
          <article id="health-price" className="card-surface p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
                05 · 股價位置與破線警報
              </span>
              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="tabular rounded-lg border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 font-semibold text-amber-300">
                  回落 &gt;15% · {pricePositions.pullbackCount} 檔
                </span>
                <span className="tabular rounded-lg border border-down/35 bg-down/15 px-2 py-0.5 font-semibold text-down">
                  破 20MA · {pricePositions.belowMa20Count} 檔
                </span>
              </div>
            </div>

            <h3 className="mt-2 text-base font-extrabold leading-snug text-ink sm:text-lg">
              {pricePositions.headline}
            </h3>

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {pricePositions.items.map((item: PricePositionItem) => (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => onSelectSymbol(item.symbol)}
                  className="flex flex-col justify-between rounded-xl border border-line/80 bg-elevated/45 p-3.5 text-left transition hover:border-accent/55 hover:bg-elevated/80"
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-ink">
                            {item.name}
                          </span>
                          <span className="font-mono text-[10px] text-muted">
                            {item.symbol}
                          </span>
                        </div>
                        <div className="tabular mt-1 flex items-baseline gap-1.5 font-mono">
                          <span className="text-sm font-extrabold text-ink">
                            {fmtPrice(item.price, 2)}
                          </span>
                          <span
                            className={`text-[11px] font-bold ${dirClass(item.changePercent)}`}
                          >
                            {fmtPct(item.changePercent)}
                          </span>
                        </div>
                      </div>
                      <MiniSparkline
                        values={item.sparkline}
                        positive={item.monthChangePercent >= 0}
                      />
                    </div>

                    {/* Status badges */}
                    <div className="mt-2 flex flex-wrap items-center gap-1">
                      {item.tags.map((tag) => (
                        <span
                          key={tag}
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${tagBadgeClass(tag)}`}
                        >
                          {tag}
                        </span>
                      ))}
                      <span className="tabular rounded-md bg-panel/80 px-1.5 py-0.5 font-mono text-[10px] text-muted">
                        距年高 -
                        {Math.abs(item.drawdownFrom52wHighPercent).toFixed(1)}%
                      </span>
                      {item.belowMa20 && (
                        <span className="rounded-md bg-down/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-down">
                          破20MA
                        </span>
                      )}
                      {item.belowMa60 && (
                        <span className="rounded-md bg-down/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-down">
                          破60MA
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="mt-2.5 border-t border-line/60 pt-2 text-[11px] leading-relaxed text-ink/85">
                    {item.advice}
                  </p>
                </button>
              ))}
            </div>
          </article>
        )}

        {/* Card 6: 個股多區間表現對照表 */}
        {showSection("price_perf") && (
          <article
            id="health-performance"
            className="card-surface overflow-hidden p-5 xl:col-span-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
                06 · 個股多區間表現對照表
              </span>
              <span className="text-[11px] text-muted">
                點擊欄位標題可排序 · 點擊個股列跳轉即時看盤
              </span>
            </div>

            <h3 className="mt-2 text-base font-extrabold leading-snug text-ink sm:text-lg">
              {performance.headline}
            </h3>

            <div className="mt-4 overflow-x-auto rounded-xl border border-line/80">
              <table className="w-full min-w-[520px] text-left text-xs">
                <thead className="border-b border-line bg-elevated/60 text-[11px] text-muted">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">標的</th>
                    {(
                      [
                        { key: "week1", label: "近一週" },
                        { key: "month1", label: "近一月" },
                        { key: "quarter1", label: "近一季" },
                      ] as { key: PerfSortKey; label: string }[]
                    ).map((col) => {
                      const active = perfSortKey === col.key;
                      return (
                        <th key={col.key} className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => handleSortToggle(col.key)}
                            className={`inline-flex items-center gap-1 font-semibold transition hover:text-ink ${
                              active ? "text-accent" : "text-muted"
                            }`}
                          >
                            <span>{col.label}</span>
                            <span className="text-[10px]">
                              {active
                                ? perfSortDir === "desc"
                                  ? "▼"
                                  : "▲"
                                : "⇅"}
                            </span>
                          </button>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {sortedPerformanceRows.map((row) => {
                    const cells = [row.week1, row.month1, row.quarter1];
                    return (
                      <tr
                        key={`${row.symbol}-${row.isBenchmark ? "bench" : "pos"}`}
                        onClick={
                          row.isBenchmark
                            ? undefined
                            : () => onSelectSymbol(row.symbol)
                        }
                        className={
                          row.isBenchmark
                            ? "bg-accent/[0.12] font-semibold"
                            : "cursor-pointer transition hover:bg-elevated/60"
                        }
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-ink">
                              {row.name}
                            </span>
                            <span className="font-mono text-[11px] text-muted">
                              {row.symbol}
                            </span>
                            {row.isBenchmark && (
                              <span className="rounded bg-accent/25 px-1.5 py-0.5 text-[10px] font-bold text-accent">
                                基準
                              </span>
                            )}
                          </div>
                        </td>
                        {cells.map((val, idx) => (
                          <td
                            key={idx}
                            className="tabular px-3 py-2.5 text-right font-mono"
                          >
                            {val === null || val === undefined ? (
                              <span className="text-muted">--</span>
                            ) : (
                              <span
                                className={`inline-block rounded-md px-2 py-0.5 font-bold ${
                                  val > 0
                                    ? "bg-up/12 text-up"
                                    : val < 0
                                      ? "bg-down/12 text-down"
                                      : "bg-elevated text-muted"
                                }`}
                              >
                                {fmtPct(val)}
                              </span>
                            )}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </article>
        )}
      </div>
    </div>
  );
}
