import { useId, useMemo, useState } from "react";
import { dirClass, fmtPct, fmtPrice, fmtTime } from "../../lib/format";
import { useStore } from "../../store/useStore";
import type {
  DividendForecastSection,
  EquityCurveSection,
  HoldingNewsItem,
  HoldingRevenueItem,
  PositionItem,
  TodayPulseSection,
} from "../../types";

type CurveRange = "1M" | "3M" | "1Y";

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

function AdviceCallout({ text }: { text: string }) {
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

function shortMonthLabel(ym: string): string {
  if (!ym) return "";
  const cleaned = ym.replace(/[^0-9]/g, "");
  if (cleaned.length >= 6) {
    return `${Number(cleaned.slice(4, 6))}月`;
  }
  return ym;
}

function shortDateLabel(dateStr: string): string {
  if (!dateStr) return "";
  const parts = dateStr.split("-");
  if (parts.length === 3) {
    return `${parts[1]}/${parts[2]}`;
  }
  return dateStr;
}

/**
 * Card A — 今日庫存戰報頭 + 今日提醒 + 損益歸因長條
 */
export function TodayPulseCard({
  todayPulse,
  reminders,
  asOf,
  onSelectSymbol,
}: {
  todayPulse: TodayPulseSection;
  reminders: string[];
  asOf?: string;
  onSelectSymbol: (symbol: string) => void;
}) {
  const upPct = Math.max(0, Math.min(100, todayPulse.upAssetPercent));
  const downPct = Math.max(0, Math.min(100, todayPulse.downAssetPercent));
  const dominantUp = upPct >= downPct;

  const radius = 46;
  const stroke = 11;
  const circumference = 2 * Math.PI * radius;
  const upDash = (upPct / 100) * circumference;
  const downDash = (downPct / 100) * circumference;

  const maxAbsPnl = useMemo(
    () =>
      Math.max(...todayPulse.attributions.map((a) => Math.abs(a.todayPnl)), 1),
    [todayPulse.attributions],
  );

  const vsIndexPositive = todayPulse.vsIndexPercent >= 0;

  return (
    <article
      id="insights-today-pulse"
      className="card-surface overflow-hidden p-5 xl:col-span-2"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
            🔥 今日庫存戰報
          </span>
          <span className="rounded-md bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
            投資動態
          </span>
        </div>
        {asOf && (
          <span className="tabular font-mono text-[11px] text-muted">
            更新時間 {fmtTime(asOf)}
          </span>
        )}
      </div>

      {/* Top Row: Left Ring + AI Bubble, Right 3 Stacked Status Pills */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-[1.35fr_1fr]">
        <div className="flex flex-col items-center gap-4 rounded-2xl border border-line/80 bg-elevated/40 p-4 sm:flex-row sm:items-center">
          {/* SVG Ring */}
          <div className="relative h-32 w-32 shrink-0">
            <svg
              viewBox="0 0 120 120"
              className="h-full w-full -rotate-90"
              role="img"
              aria-label={`今日持股上漲占比 ${upPct.toFixed(0)}%，下跌占比 ${downPct.toFixed(0)}%`}
            >
              <circle
                cx="60"
                cy="60"
                r={radius}
                fill="none"
                stroke="rgb(var(--border-line))"
                strokeWidth={stroke}
                opacity={0.4}
              />
              {upDash > 0 && (
                <circle
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke="rgb(var(--color-up))"
                  strokeWidth={stroke}
                  strokeDasharray={`${upDash} ${circumference}`}
                  strokeDashoffset={0}
                  strokeLinecap="butt"
                />
              )}
              {downDash > 0 && (
                <circle
                  cx="60"
                  cy="60"
                  r={radius}
                  fill="none"
                  stroke="rgb(var(--color-down))"
                  strokeWidth={stroke}
                  strokeDasharray={`${downDash} ${circumference}`}
                  strokeDashoffset={-upDash}
                  strokeLinecap="butt"
                />
              )}
            </svg>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
              <span
                className={`tabular text-2xl font-black leading-none ${
                  dominantUp ? "text-up" : "text-down"
                }`}
              >
                {Math.round(dominantUp ? upPct : downPct)}%
              </span>
              <span className="mt-1 text-[11px] font-semibold text-muted">
                {dominantUp ? "持股上漲" : "持股下跌"}
              </span>
            </div>
          </div>

          {/* AI Opening Bubble */}
          <div className="flex-1 space-y-2.5">
            <div className="rounded-2xl border border-accent/35 bg-accent/[0.09] px-4 py-3">
              <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold text-accent">
                <span>🤖 今日 AI 戰報摘要</span>
              </div>
              <p className="text-sm font-bold leading-relaxed text-ink">
                {todayPulse.headline}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 px-1 text-[11px] text-muted">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-up" />
                上漲資產 {upPct.toFixed(1)}%
              </span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2 w-2 rounded-full bg-down" />
                下跌資產 {downPct.toFixed(1)}%
              </span>
            </div>
          </div>
        </div>

        {/* Right: 3 Stacked Status Pills */}
        <div className="flex flex-col justify-between gap-2.5">
          <div className="flex items-center justify-between gap-2 rounded-xl border border-line/80 bg-elevated/55 px-4 py-3">
            <div>
              <div className="text-[11px] font-medium text-muted">
                總資產・高點的 {todayPulse.peakRatioPercent.toFixed(1)}%
              </div>
              <div className="tabular mt-0.5 font-mono text-base font-extrabold text-ink">
                {fmtTwd(todayPulse.totalMarketValue)}
              </div>
            </div>
            <span className="tabular rounded-lg border border-accent/30 bg-accent/15 px-2.5 py-1 font-mono text-xs font-bold text-accent">
              {todayPulse.peakRatioPercent.toFixed(1)}%
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-line/80 bg-elevated/55 px-4 py-3">
            <div>
              <div className="text-[11px] font-medium text-muted">今日損益</div>
              <div
                className={`tabular mt-0.5 font-mono text-base font-extrabold ${dirClass(todayPulse.todayPnl)}`}
              >
                {fmtTwd(todayPulse.todayPnl, true)}
              </div>
            </div>
            <span
              className={`tabular rounded-lg px-2.5 py-1 font-mono text-xs font-bold ${
                todayPulse.todayPnlPercent > 0
                  ? "bg-up/15 text-up"
                  : todayPulse.todayPnlPercent < 0
                    ? "bg-down/15 text-down"
                    : "bg-elevated text-muted"
              }`}
            >
              {fmtPct(todayPulse.todayPnlPercent)}
            </span>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl border border-line/80 bg-elevated/55 px-4 py-3">
            <div>
              <div className="text-[11px] font-medium text-muted">
                比大盤（加權 {fmtPct(todayPulse.indexChangePercent)}）
              </div>
              <div
                className={`tabular mt-0.5 text-sm font-extrabold ${
                  vsIndexPositive ? "text-up" : "text-down"
                }`}
              >
                {vsIndexPositive ? "領先" : "落後"}{" "}
                {Math.abs(todayPulse.vsIndexPercent).toFixed(2)}%
              </div>
            </div>
            <span
              className={`rounded-lg px-2.5 py-1 text-xs font-bold ${
                vsIndexPositive ? "bg-up/15 text-up" : "bg-down/15 text-down"
              }`}
            >
              {vsIndexPositive ? "跑贏大盤" : "落後大盤"}
            </span>
          </div>
        </div>
      </div>

      {/* Bottom Row: 🔔 今日提醒 + 今日損益來源 horizontal bar chart */}
      <div className="mt-4 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Reminders */}
        <div className="rounded-xl border border-line/80 bg-elevated/35 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h4 className="text-xs font-bold text-ink">🔔 今日提醒</h4>
            <span className="text-[10px] text-muted">
              {reminders.length} 項重點
            </span>
          </div>
          {reminders.length === 0 ? (
            <p className="text-xs text-muted">
              今日持股狀態平穩，暫無特別警示。
            </p>
          ) : (
            <ol className="space-y-2.5">
              {reminders.map((tip, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 text-xs leading-relaxed text-ink/90"
                >
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-accent/20 font-mono text-[10px] font-extrabold text-accent">
                    {idx + 1}
                  </span>
                  <span>{tip}</span>
                </li>
              ))}
            </ol>
          )}
        </div>

        {/* Today P&L Attribution Horizontal Bars */}
        <div className="rounded-xl border border-line/80 bg-elevated/35 p-4">
          <div className="mb-3 flex items-center justify-between">
            <h4 className="text-xs font-bold text-ink">今日損益來源</h4>
            <span className="text-[10px] text-muted">點擊標的跳轉即時看盤</span>
          </div>
          {todayPulse.attributions.length === 0 ? (
            <p className="text-xs text-muted">暫無今日損益歸因資料。</p>
          ) : (
            <div className="space-y-2.5">
              {todayPulse.attributions.slice(0, 6).map((attr) => {
                const isUp = attr.todayPnl >= 0;
                const widthPct = Math.max(
                  6,
                  Math.min(100, (Math.abs(attr.todayPnl) / maxAbsPnl) * 100),
                );
                return (
                  <button
                    key={attr.symbol}
                    type="button"
                    onClick={() => onSelectSymbol(attr.symbol)}
                    className="group block w-full rounded-lg p-1.5 text-left transition hover:bg-elevated/80"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-1.5 truncate">
                        <span className="font-bold text-ink group-hover:text-accent">
                          {attr.name}
                        </span>
                        <span className="font-mono text-[10px] text-muted">
                          {attr.symbol}
                        </span>
                        <span className="rounded bg-panel/80 px-1.5 py-0.5 font-mono text-[10px] text-muted">
                          {attr.weightPercent.toFixed(1)}%
                        </span>
                      </div>
                      <div className="tabular flex shrink-0 items-baseline gap-2 font-mono">
                        <span
                          className={`font-bold ${dirClass(attr.todayPnl)}`}
                        >
                          {fmtTwd(attr.todayPnl, true)}
                        </span>
                        <span
                          className={`text-[10px] font-semibold ${dirClass(attr.changePercent)}`}
                        >
                          {fmtPct(attr.changePercent)}
                        </span>
                      </div>
                    </div>
                    <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-panel">
                      <div
                        style={{ width: `${widthPct}%` }}
                        className={`h-full rounded-full transition-all ${
                          isUp ? "bg-up" : "bg-down"
                        }`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

/**
 * Card B — 資產 vs 大盤曲線 ＋ 資產離高點多遠
 */
export function EquityCurveCard({
  equityCurve,
}: {
  equityCurve: EquityCurveSection;
}) {
  const [range, setRange] = useState<CurveRange>("1M");
  const portGradId = useId();
  const ddGradId = useId();

  const rebased = useMemo(() => {
    const pts = equityCurve.points ?? [];
    if (pts.length === 0) return [];
    const windowSize = range === "1M" ? 21 : range === "3M" ? 63 : pts.length;
    const sliced = pts.slice(-windowSize);
    const first = sliced[0];
    const baseP = 1 + first.portfolioReturnPercent / 100;
    const baseB = 1 + first.benchmarkReturnPercent / 100;

    return sliced.map((pt) => {
      const portRet =
        baseP > 0
          ? ((1 + pt.portfolioReturnPercent / 100) / baseP - 1) * 100
          : pt.portfolioReturnPercent - first.portfolioReturnPercent;
      const benchRet =
        baseB > 0
          ? ((1 + pt.benchmarkReturnPercent / 100) / baseB - 1) * 100
          : pt.benchmarkReturnPercent - first.benchmarkReturnPercent;
      return {
        date: pt.date,
        portfolioValue: pt.portfolioValue,
        portfolioRet: Number(portRet.toFixed(2)),
        benchmarkRet: Number(benchRet.toFixed(2)),
        drawdown: pt.drawdownPercent,
      };
    });
  }, [equityCurve.points, range]);

  const latest = rebased[rebased.length - 1];
  const relDiff = latest ? latest.portfolioRet - latest.benchmarkRet : 0;

  // Dual-line SVG geometry
  const W = 560;
  const H = 220;
  const padL = 46;
  const padR = 16;
  const padT = 16;
  const padB = 28;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const { yMin, yMax, yTicks } = useMemo(() => {
    if (rebased.length === 0) {
      return { yMin: -5, yMax: 5, yTicks: [-5, 0, 5] };
    }
    let minV = 0;
    let maxV = 0;
    for (const p of rebased) {
      minV = Math.min(minV, p.portfolioRet, p.benchmarkRet);
      maxV = Math.max(maxV, p.portfolioRet, p.benchmarkRet);
    }
    const pad = Math.max((maxV - minV) * 0.15, 1.5);
    const lo = Math.floor(minV - pad);
    const hi = Math.ceil(maxV + pad);
    const mid = Math.round(((lo + hi) / 2) * 10) / 10;
    const ticks = Array.from(new Set([lo, 0, hi, mid])).sort((a, b) => a - b);
    return { yMin: lo, yMax: hi === lo ? lo + 2 : hi, yTicks: ticks };
  }, [rebased]);

  const toX = (i: number) =>
    rebased.length <= 1 ? padL : padL + (i / (rebased.length - 1)) * plotW;
  const toY = (v: number) => padT + ((yMax - v) / (yMax - yMin || 1)) * plotH;

  const portLine = rebased
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(p.portfolioRet).toFixed(1)}`,
    )
    .join(" ");
  const portArea =
    rebased.length >= 2
      ? `${portLine} L${toX(rebased.length - 1).toFixed(1)},${(padT + plotH).toFixed(1)} L${toX(0).toFixed(1)},${(padT + plotH).toFixed(1)} Z`
      : "";
  const benchLine = rebased
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(p.benchmarkRet).toFixed(1)}`,
    )
    .join(" ");

  // Drawdown SVG geometry
  const DW = 420;
  const DH = 175;
  const dPadL = 42;
  const dPadR = 14;
  const dPadT = 14;
  const dPadB = 26;
  const dPlotW = DW - dPadL - dPadR;
  const dPlotH = DH - dPadT - dPadB;

  const ddMin = useMemo(() => {
    const lowest = rebased.reduce((acc, p) => Math.min(acc, p.drawdown), 0);
    return Math.min(-5, Math.floor(lowest - 2));
  }, [rebased]);

  const toDX = (i: number) =>
    rebased.length <= 1 ? dPadL : dPadL + (i / (rebased.length - 1)) * dPlotW;
  const toDY = (v: number) =>
    dPadT + ((0 - Math.min(0, v)) / (0 - ddMin || 1)) * dPlotH;

  const ddLine = rebased
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"}${toDX(i).toFixed(1)},${toDY(p.drawdown).toFixed(1)}`,
    )
    .join(" ");
  const ddArea =
    rebased.length >= 2
      ? `M${toDX(0).toFixed(1)},${dPadT.toFixed(1)} ${rebased
          .map(
            (p, i) => `L${toDX(i).toFixed(1)},${toDY(p.drawdown).toFixed(1)}`,
          )
          .join(
            " ",
          )} L${toDX(rebased.length - 1).toFixed(1)},${dPadT.toFixed(1)} Z`
      : "";

  const dateLabels =
    rebased.length >= 3
      ? [
          { idx: 0, label: shortDateLabel(rebased[0].date) },
          {
            idx: Math.floor(rebased.length / 2),
            label: shortDateLabel(rebased[Math.floor(rebased.length / 2)].date),
          },
          {
            idx: rebased.length - 1,
            label: shortDateLabel(rebased[rebased.length - 1].date),
          },
        ]
      : rebased.map((p, idx) => ({ idx, label: shortDateLabel(p.date) }));

  return (
    <article
      id="insights-equity-curve"
      className="card-surface p-5 xl:col-span-2"
    >
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.35fr_1fr]">
        {/* Left: 資產 vs 大盤曲線 */}
        <div className="flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
                📈 資產 vs 大盤曲線
              </span>
              <div
                className="flex items-center gap-1 rounded-xl border border-line/80 bg-elevated/60 p-0.5"
                role="group"
                aria-label="資產曲線區間切換"
              >
                {(
                  [
                    { key: "1M", label: "近一月" },
                    { key: "3M", label: "近一季" },
                    { key: "1Y", label: "近一年" },
                  ] as { key: CurveRange; label: string }[]
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setRange(opt.key)}
                    aria-pressed={range === opt.key}
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                      range === opt.key
                        ? "bg-accent text-white shadow-sm"
                        : "text-muted hover:text-ink"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <h3 className="mt-2 text-base font-extrabold leading-snug text-ink sm:text-lg">
              {equityCurve.vsBenchmarkHeadline}
            </h3>

            {/* Stat chips */}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 py-1 font-mono font-bold text-amber-300">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                你的資產 {latest ? fmtPct(latest.portfolioRet) : "--"}
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1 font-mono font-bold text-cyan-300">
                <span className="h-2 w-2 rounded-full bg-cyan-400" />
                加權指數 {latest ? fmtPct(latest.benchmarkRet) : "--"}
              </span>
              <span
                className={`tabular rounded-lg px-2.5 py-1 font-mono font-bold ${
                  relDiff >= 0 ? "bg-up/15 text-up" : "bg-down/15 text-down"
                }`}
              >
                {relDiff >= 0 ? "領先" : "落後"} {Math.abs(relDiff).toFixed(2)}%
              </span>
            </div>
          </div>

          {/* Dual-line SVG area chart */}
          <div className="mt-3 rounded-xl border border-line/70 bg-elevated/35 p-2.5">
            {rebased.length < 2 ? (
              <div className="flex h-44 items-center justify-center text-xs text-muted">
                歷史淨值資料不足，尚無法繪製資產曲線
              </div>
            ) : (
              <svg
                viewBox={`0 0 ${W} ${H}`}
                className="h-auto w-full select-none"
                role="img"
                aria-label="資產與加權指數累積報酬率對比圖"
              >
                <defs>
                  <linearGradient id={portGradId} x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.0" />
                  </linearGradient>
                </defs>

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
                        strokeOpacity={isZero ? 0.65 : 0.4}
                        strokeDasharray={isZero ? undefined : "3 4"}
                      />
                      <text
                        x={padL - 6}
                        y={y + 3.5}
                        textAnchor="end"
                        className="fill-muted font-mono text-[10px]"
                      >
                        {val > 0 ? `+${val}%` : `${val}%`}
                      </text>
                    </g>
                  );
                })}

                {portArea && <path d={portArea} fill={`url(#${portGradId})`} />}
                <path
                  d={benchLine}
                  fill="none"
                  stroke="#22d3ee"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d={portLine}
                  fill="none"
                  stroke="#f59e0b"
                  strokeWidth="2.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />

                {dateLabels.map((d) => (
                  <text
                    key={`${d.idx}-${d.label}`}
                    x={toX(d.idx)}
                    y={H - 8}
                    textAnchor={
                      d.idx === 0
                        ? "start"
                        : d.idx === rebased.length - 1
                          ? "end"
                          : "middle"
                    }
                    className="fill-muted font-mono text-[10px]"
                  >
                    {d.label}
                  </text>
                ))}
              </svg>
            )}
          </div>
        </div>

        {/* Right: 資產離高點多遠 (Drawdown) */}
        <div className="flex flex-col justify-between rounded-2xl border border-line/80 bg-elevated/35 p-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
                📉 資產離高點多遠
              </span>
              <span
                className={`tabular rounded-lg px-2.5 py-0.5 font-mono text-xs font-extrabold ${
                  equityCurve.currentDrawdownPercent < -5
                    ? "bg-down/15 text-down"
                    : equityCurve.currentDrawdownPercent < 0
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-up/15 text-up"
                }`}
              >
                {equityCurve.currentDrawdownPercent.toFixed(1)}%
              </span>
            </div>
            <h4 className="mt-2 text-sm font-extrabold leading-snug text-ink">
              {equityCurve.drawdownHeadline}
            </h4>

            <div className="mt-3 rounded-xl border border-line/70 bg-panel/60 p-2">
              {rebased.length < 2 ? (
                <div className="flex h-32 items-center justify-center text-xs text-muted">
                  暫無回撤曲線資料
                </div>
              ) : (
                <svg
                  viewBox={`0 0 ${DW} ${DH}`}
                  className="h-auto w-full select-none"
                  role="img"
                  aria-label="資產最大回撤曲線圖"
                >
                  <defs>
                    <linearGradient id={ddGradId} x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor="rgb(var(--color-down))"
                        stopOpacity="0.1"
                      />
                      <stop
                        offset="100%"
                        stopColor="rgb(var(--color-down))"
                        stopOpacity="0.38"
                      />
                    </linearGradient>
                  </defs>

                  {[0, Math.round(ddMin / 2), ddMin].map((val) => {
                    const y = toDY(val);
                    return (
                      <g key={val}>
                        <line
                          x1={dPadL}
                          x2={dPadL + dPlotW}
                          y1={y}
                          y2={y}
                          stroke="rgb(var(--border-line))"
                          strokeOpacity={val === 0 ? 0.7 : 0.4}
                          strokeDasharray={val === 0 ? undefined : "3 4"}
                        />
                        <text
                          x={dPadL - 6}
                          y={y + 3.5}
                          textAnchor="end"
                          className="fill-muted font-mono text-[10px]"
                        >
                          {val}%
                        </text>
                      </g>
                    );
                  })}

                  {ddArea && <path d={ddArea} fill={`url(#${ddGradId})`} />}
                  <path
                    d={ddLine}
                    fill="none"
                    stroke="rgb(var(--color-down))"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {dateLabels.map((d) => (
                    <text
                      key={`dd-${d.idx}-${d.label}`}
                      x={toDX(d.idx)}
                      y={DH - 6}
                      textAnchor={
                        d.idx === 0
                          ? "start"
                          : d.idx === rebased.length - 1
                            ? "end"
                            : "middle"
                      }
                      className="fill-muted font-mono text-[10px]"
                    >
                      {d.label}
                    </text>
                  ))}
                </svg>
              )}
            </div>
          </div>

          <AdviceCallout text={equityCurve.drawdownAdvice} />
        </div>
      </div>
    </article>
  );
}

/**
 * Card C — 持股股利與月配息預估
 */
export function DividendForecastCard({
  dividends,
  onSelectSymbol,
}: {
  dividends: DividendForecastSection;
  onSelectSymbol: (symbol: string) => void;
}) {
  const full12Months = useMemo(() => {
    const map = new Map(dividends.monthlyBars.map((b) => [b.month, b]));
    return Array.from({ length: 12 }, (_, idx) => {
      const m = idx + 1;
      return (
        map.get(m) ?? {
          month: m,
          amount: 0,
          contributors: [],
        }
      );
    });
  }, [dividends.monthlyBars]);

  const peakMonth = useMemo(() => {
    let best = 1;
    let bestAmt = -1;
    for (const bar of full12Months) {
      if (bar.amount > bestAmt) {
        bestAmt = bar.amount;
        best = bar.month;
      }
    }
    return best;
  }, [full12Months]);

  const [selectedMonth, setSelectedMonth] = useState<number>(peakMonth);
  const activeBar =
    full12Months.find((b) => b.month === selectedMonth) ?? full12Months[0];

  const maxAmount = Math.max(...full12Months.map((b) => b.amount), 1);

  return (
    <article
      id="insights-dividends"
      className="card-surface flex flex-col justify-between p-5"
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
            💰 持股股利與月配息預估
          </span>
          <span className="tabular rounded-lg border border-amber-400/35 bg-amber-500/15 px-2.5 py-0.5 font-mono text-[11px] font-bold text-amber-300">
            殖利率 {dividends.portfolioYieldPercent.toFixed(2)}%
          </span>
        </div>

        <h3 className="mt-2 text-base font-extrabold leading-snug text-ink sm:text-lg">
          {dividends.headline}
        </h3>

        {/* 3 KPI boxes */}
        <div className="mt-3.5 grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-line/80 bg-elevated/50 px-3 py-2.5">
            <div className="text-[11px] text-muted">預估全年</div>
            <div className="tabular mt-0.5 font-mono text-sm font-extrabold text-ink">
              {fmtTwd(dividends.estimatedAnnualTotal)}
            </div>
          </div>
          <div className="rounded-xl border border-line/80 bg-elevated/50 px-3 py-2.5">
            <div className="text-[11px] text-muted">平均月領</div>
            <div className="tabular mt-0.5 font-mono text-sm font-extrabold text-amber-300">
              {fmtTwd(dividends.monthlyAverage)}
            </div>
          </div>
          <div className="rounded-xl border border-line/80 bg-elevated/50 px-3 py-2.5">
            <div className="text-[11px] text-muted">組合殖利率</div>
            <div className="tabular mt-0.5 font-mono text-sm font-extrabold text-accent">
              {dividends.portfolioYieldPercent.toFixed(2)}%
            </div>
          </div>
        </div>

        {/* Interactive 1-12 month SVG bar chart */}
        <div className="mt-4 rounded-xl border border-line/70 bg-elevated/35 p-3">
          <svg
            viewBox="0 0 420 130"
            className="h-auto w-full select-none"
            role="img"
            aria-label="1至12月預估配息柱狀圖"
          >
            {full12Months.map((bar, idx) => {
              const colW = 420 / 12;
              const barW = 20;
              const x = idx * colW + (colW - barW) / 2;
              const maxBarH = 88;
              const barH =
                bar.amount > 0
                  ? Math.max(6, (bar.amount / maxAmount) * maxBarH)
                  : 3;
              const y = 102 - barH;
              const isSelected = bar.month === activeBar.month;

              return (
                <g
                  key={bar.month}
                  role="button"
                  tabIndex={0}
                  aria-label={`${bar.month}月 預估配息 ${fmtTwd(bar.amount)}`}
                  onClick={() => setSelectedMonth(bar.month)}
                  onMouseEnter={() => setSelectedMonth(bar.month)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedMonth(bar.month);
                    }
                  }}
                  className="cursor-pointer outline-none"
                >
                  <rect
                    x={idx * colW}
                    y={8}
                    width={colW}
                    height={118}
                    fill="transparent"
                  />
                  <rect
                    x={x}
                    y={y}
                    width={barW}
                    height={barH}
                    rx={4}
                    fill={
                      bar.amount <= 0
                        ? "rgb(var(--border-line))"
                        : isSelected
                          ? "#f59e0b"
                          : "#7c8cf8"
                    }
                    fillOpacity={bar.amount <= 0 ? 0.35 : isSelected ? 1 : 0.78}
                  />
                  <text
                    x={x + barW / 2}
                    y={119}
                    textAnchor="middle"
                    className={`font-mono text-[10px] ${
                      isSelected ? "fill-ink font-bold" : "fill-muted"
                    }`}
                  >
                    {bar.month}月
                  </text>
                </g>
              );
            })}
          </svg>

          {/* Active Month Breakdown */}
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line/60 pt-2.5 text-xs">
            <span className="font-bold text-ink">
              {activeBar.month} 月預估配息{" "}
              <span className="tabular font-mono text-amber-300">
                {fmtTwd(activeBar.amount)}
              </span>
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {activeBar.contributors.length === 0 ? (
                <span className="text-[11px] text-muted">本月暫無配息</span>
              ) : (
                activeBar.contributors.map((c) => (
                  <button
                    key={c.symbol}
                    type="button"
                    onClick={() => onSelectSymbol(c.symbol)}
                    className="rounded-md border border-line/80 bg-panel/80 px-2 py-0.5 text-[11px] transition hover:border-accent/50"
                  >
                    <span className="font-semibold text-ink">{c.name}</span>{" "}
                    <span className="tabular font-mono text-amber-300">
                      {fmtTwd(c.amount)}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Upcoming / Recent Ex-dividend events */}
      {dividends.events.length > 0 && (
        <div className="mt-4">
          <div className="mb-2 text-[11px] font-bold text-muted">
            近期除息紀錄與預估
          </div>
          <div className="space-y-1.5">
            {dividends.events.slice(0, 5).map((ev) => (
              <button
                key={`${ev.symbol}-${ev.exDate}`}
                type="button"
                onClick={() => onSelectSymbol(ev.symbol)}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-line/70 bg-elevated/40 px-3 py-2 text-left text-xs transition hover:border-accent/45 hover:bg-elevated/70"
              >
                <div className="flex items-center gap-2 truncate">
                  <span className="font-bold text-ink">{ev.name}</span>
                  <span className="font-mono text-[10px] text-muted">
                    {ev.symbol}
                  </span>
                  <span className="rounded bg-panel px-1.5 py-0.5 font-mono text-[10px] text-muted">
                    除息 {ev.exDate}
                  </span>
                </div>
                <div className="tabular flex shrink-0 items-baseline gap-2 font-mono">
                  <span className="text-[11px] text-muted">
                    每股 {ev.cashPerShare.toFixed(2)}
                  </span>
                  <span className="font-bold text-amber-300">
                    {fmtTwd(ev.estimatedAmount)}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

/**
 * Card D — 持股月營收亮點掃描
 */
export function MonthlyRevenueCard({
  revenues,
  onSelectSymbol,
}: {
  revenues: HoldingRevenueItem[];
  onSelectSymbol: (symbol: string) => void;
}) {
  const defaultSymbol = useMemo(() => {
    if (revenues.length === 0) return "";
    const sorted = [...revenues].sort(
      (a, b) =>
        (b.yoyPercent ?? Number.NEGATIVE_INFINITY) -
        (a.yoyPercent ?? Number.NEGATIVE_INFINITY),
    );
    return sorted[0].symbol;
  }, [revenues]);

  const [selectedSymbol, setSelectedSymbol] = useState<string>(defaultSymbol);
  const [hoveredYm, setHoveredYm] = useState<string | null>(null);

  const activeItem =
    revenues.find((r) => r.symbol === selectedSymbol) ??
    revenues.find((r) => r.symbol === defaultSymbol) ??
    revenues[0];

  if (!activeItem) {
    return (
      <article id="insights-revenues" className="card-surface p-5">
        <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
          📊 持股月營收亮點掃描
        </span>
        <p className="mt-3 text-xs text-muted">
          目前庫存中尚無個股月營收資料（ETF 不適用月營收指標）。
        </p>
      </article>
    );
  }

  const history = activeItem.history12m ?? [];
  const maxRev = Math.max(...history.map((h) => h.revenueBillion), 0.01);
  const hoveredPoint =
    history.find((h) => h.yearMonth === hoveredYm) ??
    history[history.length - 1];

  return (
    <article
      id="insights-revenues"
      className="card-surface flex flex-col justify-between p-5"
    >
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
            📊 持股月營收亮點掃描
          </span>
          {activeItem.growthStreakMonths > 0 && (
            <span className="rounded-lg border border-orange-400/40 bg-orange-500/15 px-2.5 py-0.5 text-[11px] font-bold text-orange-300">
              🔥 連 {activeItem.growthStreakMonths} 個月成長
            </span>
          )}
        </div>

        {/* Stock selector pills */}
        <div
          className="mt-3 flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="月營收持股切換"
        >
          {revenues.map((rev) => {
            const active = rev.symbol === activeItem.symbol;
            return (
              <button
                key={rev.symbol}
                type="button"
                onClick={() => {
                  setSelectedSymbol(rev.symbol);
                  setHoveredYm(null);
                }}
                aria-pressed={active}
                className={`flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
                  active
                    ? "bg-orange-500 text-white shadow-sm"
                    : "border border-line/80 bg-elevated/55 text-muted hover:border-orange-400/50 hover:text-ink"
                }`}
              >
                <span>{rev.name}</span>
                {rev.yoyPercent !== null && (
                  <span
                    className={`tabular font-mono text-[10px] ${
                      active ? "text-white/90" : dirClass(rev.yoyPercent)
                    }`}
                  >
                    {fmtPct(rev.yoyPercent)}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Selected stock KPIs */}
        <div className="mt-3.5 grid grid-cols-3 gap-2">
          <div className="rounded-xl border border-line/80 bg-elevated/50 px-3 py-2.5">
            <div className="text-[11px] text-muted">
              {activeItem.latestMonth} 營收
            </div>
            <div className="tabular mt-0.5 font-mono text-sm font-extrabold text-ink">
              {activeItem.revenueBillion.toFixed(2)} 億
            </div>
          </div>
          <div className="rounded-xl border border-line/80 bg-elevated/50 px-3 py-2.5">
            <div className="text-[11px] text-muted">年增 YoY</div>
            <div
              className={`tabular mt-0.5 font-mono text-sm font-extrabold ${dirClass(activeItem.yoyPercent ?? undefined)}`}
            >
              {activeItem.yoyPercent !== null
                ? fmtPct(activeItem.yoyPercent)
                : "--"}
            </div>
          </div>
          <div className="rounded-xl border border-line/80 bg-elevated/50 px-3 py-2.5">
            <div className="text-[11px] text-muted">月增 MoM</div>
            <div
              className={`tabular mt-0.5 font-mono text-sm font-extrabold ${dirClass(activeItem.momPercent ?? undefined)}`}
            >
              {activeItem.momPercent !== null
                ? fmtPct(activeItem.momPercent)
                : "--"}
            </div>
          </div>
        </div>

        {/* 12-month orange SVG bar chart */}
        <div className="mt-4 rounded-xl border border-line/70 bg-elevated/35 p-3">
          <div className="mb-2 flex items-center justify-between text-[11px]">
            <button
              type="button"
              onClick={() => onSelectSymbol(activeItem.symbol)}
              className="font-bold text-ink transition hover:text-accent"
            >
              {activeItem.name} ({activeItem.symbol}) · 帳上{" "}
              <span className={dirClass(activeItem.holdingPnlPercent)}>
                {fmtPct(activeItem.holdingPnlPercent)}
              </span>
            </button>
            {hoveredPoint && (
              <span className="tabular font-mono text-muted">
                {hoveredPoint.yearMonth}:{" "}
                <strong className="text-orange-300">
                  {hoveredPoint.revenueBillion.toFixed(2)} 億
                </strong>
                {hoveredPoint.yoyPercent !== null && (
                  <> ({fmtPct(hoveredPoint.yoyPercent)})</>
                )}
              </span>
            )}
          </div>

          {history.length === 0 ? (
            <div className="flex h-28 items-center justify-center text-xs text-muted">
              暫無近 12 個月營收資料
            </div>
          ) : (
            <svg
              viewBox="0 0 420 124"
              className="h-auto w-full select-none"
              role="img"
              aria-label={`${activeItem.name} 近12個月月營收柱狀圖`}
            >
              {history.map((pt, idx) => {
                const colW = 420 / history.length;
                const barW = Math.min(22, colW * 0.62);
                const x = idx * colW + (colW - barW) / 2;
                const maxBarH = 82;
                const barH = Math.max(
                  5,
                  (pt.revenueBillion / maxRev) * maxBarH,
                );
                const y = 98 - barH;
                const isLatest = idx === history.length - 1;
                const isHovered = hoveredPoint?.yearMonth === pt.yearMonth;

                return (
                  <g
                    key={pt.yearMonth}
                    onMouseEnter={() => setHoveredYm(pt.yearMonth)}
                    onClick={() => setHoveredYm(pt.yearMonth)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={idx * colW}
                      y={6}
                      width={colW}
                      height={112}
                      fill="transparent"
                    />
                    <rect
                      x={x}
                      y={y}
                      width={barW}
                      height={barH}
                      rx={4}
                      fill={isHovered || isLatest ? "#fb923c" : "#ea580c"}
                      fillOpacity={isHovered ? 1 : isLatest ? 0.95 : 0.72}
                    />
                    <text
                      x={x + barW / 2}
                      y={114}
                      textAnchor="middle"
                      className={`font-mono text-[9.5px] ${
                        isHovered ? "fill-ink font-bold" : "fill-muted"
                      }`}
                    >
                      {shortMonthLabel(pt.yearMonth)}
                    </text>
                  </g>
                );
              })}
            </svg>
          )}
        </div>
      </div>

      <AdviceCallout text={activeItem.advice} />
    </article>
  );
}

/**
 * Card E — 持股專屬新聞
 */
export function HoldingNewsCard({
  news,
  onSelectSymbol,
}: {
  news: HoldingNewsItem[];
  onSelectSymbol: (symbol: string) => void;
}) {
  return (
    <article id="insights-news" className="card-surface p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
          📰 持股專屬新聞
        </span>
        <span className="tabular rounded-lg bg-elevated px-2.5 py-0.5 font-mono text-[11px] font-semibold text-muted">
          {news.length} 則
        </span>
      </div>

      {news.length === 0 ? (
        <div className="mt-4 flex flex-col items-center justify-center rounded-xl border border-line/70 bg-elevated/30 px-4 py-8 text-center">
          <div className="text-lg">🗞️</div>
          <p className="mt-1.5 text-xs font-semibold text-ink">
            暫無持股相關即時新聞
          </p>
          <p className="mt-1 text-[11px] text-muted">
            系統會自動過濾與您庫存標的直接相關的最新新聞，請稍後再重新整理。
          </p>
        </div>
      ) : (
        <div className="mt-3.5 space-y-2.5">
          {news.slice(0, 8).map((item, idx) => {
            const isWin = item.unrealizedPnlPercent >= 0;
            return (
              <div
                key={`${item.symbol}-${item.date}-${idx}`}
                className="rounded-xl border border-line/80 bg-elevated/40 p-3.5 transition hover:border-accent/45 hover:bg-elevated/65"
              >
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => onSelectSymbol(item.symbol)}
                    className="font-bold text-ink transition hover:text-accent"
                  >
                    {item.name}
                  </button>
                  <span className="font-mono text-[10px] text-muted">
                    {item.symbol}
                  </span>
                  <span className="tabular rounded-md bg-panel px-1.5 py-0.5 font-mono text-[10px] text-muted">
                    占你資產 {item.weightPercent.toFixed(1)}%
                  </span>
                  <span
                    className={`tabular rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                      isWin ? "bg-up/15 text-up" : "bg-down/15 text-down"
                    }`}
                  >
                    {isWin ? "帳上獲利" : "帳上虧損"}{" "}
                    {fmtPct(item.unrealizedPnlPercent)}
                  </span>
                </div>

                <a
                  href={item.link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 block text-xs font-bold leading-snug text-ink transition hover:text-accent"
                >
                  {item.title}
                  <span className="ml-1 inline-block text-[10px] text-muted">
                    ↗
                  </span>
                </a>

                <div className="mt-1.5 flex items-center gap-2 text-[10px] text-muted">
                  <span>{item.source}</span>
                  <span>·</span>
                  <span className="tabular font-mono">{item.date}</span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </article>
  );
}

/**
 * Card F — 👁 你常看的股票
 */
export function RecentViewsCard({
  positions,
  onSelectSymbol,
}: {
  positions: PositionItem[];
  onSelectSymbol: (symbol: string) => void;
}) {
  const recentViews = useStore((s) => s.recentViews);
  const stocks = useStore((s) => s.stocks);
  const quotes = useStore((s) => s.quotes);

  const stockMap = useMemo(
    () => new Map(stocks.map((st) => [st.symbol, st])),
    [stocks],
  );
  const posMap = useMemo(
    () => new Map(positions.map((p) => [p.symbol, p])),
    [positions],
  );

  const topItems = useMemo(() => {
    return Object.entries(recentViews)
      .filter(([, entry]) => entry.count > 0)
      .sort((a, b) => {
        if (b[1].count !== a[1].count) return b[1].count - a[1].count;
        return b[1].lastViewedAt.localeCompare(a[1].lastViewedAt);
      })
      .slice(0, 6);
  }, [recentViews]);

  return (
    <article id="insights-recent-views" className="card-surface p-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-wider text-accent">
          👁 你常看的股票
        </span>
        <span className="text-[11px] text-muted">點擊跳轉即時看盤</span>
      </div>

      {topItems.length === 0 ? (
        <div className="mt-4 rounded-xl border border-line/70 bg-elevated/30 px-4 py-8 text-center">
          <p className="text-xs font-semibold text-ink">尚無瀏覽紀錄</p>
          <p className="mt-1 text-[11px] text-muted">
            在看盤或庫存中點擊個股後，系統會自動記錄你最常關注的標的。
          </p>
        </div>
      ) : (
        <div className="mt-3.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {topItems.map(([symbol, entry]) => {
            const st = stockMap.get(symbol);
            const pos = posMap.get(symbol);
            const q = quotes[symbol];
            const name = st?.name ?? pos?.name ?? symbol;
            const price = q?.price ?? pos?.currentPrice;
            const changePct = q?.changePercent ?? pos?.todayPnlPercent;
            const isHeld = Boolean(pos);

            return (
              <button
                key={symbol}
                type="button"
                onClick={() => onSelectSymbol(symbol)}
                className="flex flex-col justify-between rounded-xl border border-line/80 bg-elevated/45 p-3 text-left transition hover:border-accent/55 hover:bg-elevated/80"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-ink">
                        {name}
                      </span>
                      {isHeld && (
                        <span className="shrink-0 rounded bg-accent/20 px-1.5 py-0.5 text-[10px] font-bold text-accent">
                          你已持有
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 font-mono text-[10px] text-muted">
                      {symbol}
                    </div>
                  </div>
                  <span className="tabular shrink-0 rounded-md bg-panel px-1.5 py-0.5 font-mono text-[10px] font-semibold text-muted">
                    看過 {entry.count} 次
                  </span>
                </div>

                <div className="tabular mt-2.5 flex items-baseline justify-between border-t border-line/60 pt-2 font-mono">
                  <span className="text-sm font-extrabold text-ink">
                    {price !== undefined ? fmtPrice(price, 2) : "--"}
                  </span>
                  <span className={`text-xs font-bold ${dirClass(changePct)}`}>
                    {changePct !== undefined ? fmtPct(changePct) : "--"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </article>
  );
}
