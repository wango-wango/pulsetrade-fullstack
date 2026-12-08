import { useMemo } from "react";
import { fmtPrice } from "../../lib/format";
import {
  computeRadarScores,
  type RadarDimension,
  type ScenarioFan,
} from "../../lib/indicators";
import type { LiveKnowledgeContext } from "../../lib/knowledge";
import { useQuote, useStore } from "../../store/useStore";
import type { Candle, InstitutionalFlow } from "../../types";
import { Card } from "../../components/Card";
import { MainCandleChart } from "../../components/MainCandleChart";

export interface OverviewPageProps {
  symbol: string;
  candles: Candle[];
  flows: InstitutionalFlow[];
  loading: boolean;
}

function RadarSvg({ dimensions }: { dimensions: RadarDimension[] }) {
  const size = 210;
  const cx = size / 2;
  const cy = size / 2;
  const radius = 74;
  const count = dimensions.length;

  const pointAt = (idx: number, ratio: number) => {
    const angle = (Math.PI * 2 * idx) / count - Math.PI / 2;
    return [
      cx + Math.cos(angle) * radius * ratio,
      cy + Math.sin(angle) * radius * ratio,
    ];
  };

  const rings = [0.25, 0.5, 0.75, 1];
  const polyPoints = dimensions
    .map((d, i) => pointAt(i, d.score / 100).join(","))
    .join(" ");

  return (
    <svg viewBox={`0 0 ${size} ${size}`} className="mx-auto h-52 w-52">
      {rings.map((r) => (
        <polygon
          key={r}
          points={dimensions.map((_, i) => pointAt(i, r).join(",")).join(" ")}
          fill="none"
          stroke="rgb(var(--border-line))"
          strokeWidth="1"
        />
      ))}
      {dimensions.map((d, i) => {
        const [x, y] = pointAt(i, 1);
        const [lx, ly] = pointAt(i, 1.24);
        return (
          <g key={d.key}>
            <line
              x1={cx}
              y1={cy}
              x2={x}
              y2={y}
              stroke="rgb(var(--border-line))"
              strokeWidth="1"
            />
            <text
              x={lx}
              y={ly}
              textAnchor="middle"
              dominantBaseline="middle"
              className="fill-muted text-[10px] font-medium"
            >
              {d.label}
            </text>
          </g>
        );
      })}
      <polygon
        points={polyPoints}
        fill="rgb(var(--accent) / 0.28)"
        stroke="rgb(var(--accent))"
        strokeWidth="2"
      />
      {dimensions.map((d, i) => {
        const [x, y] = pointAt(i, d.score / 100);
        return (
          <circle key={d.key} cx={x} cy={y} r="3.2" fill="rgb(var(--accent))" />
        );
      })}
    </svg>
  );
}

function ScenarioFanSvg({ fan }: { fan: ScenarioFan }) {
  const w = 360;
  const h = 150;
  const pad = { l: 44, r: 16, t: 14, b: 24 };
  const allVals = [...fan.upperPath, ...fan.lowerPath];
  const minV = Math.min(...allVals);
  const maxV = Math.max(...allVals);
  const span = Math.max(maxV - minV, 1);

  const sx = (i: number) => pad.l + (i / fan.days) * (w - pad.l - pad.r);
  const sy = (v: number) =>
    pad.t + (1 - (v - minV) / span) * (h - pad.t - pad.b);

  const upperPts = fan.upperPath.map((v, i) => `${sx(i)},${sy(v)}`);
  const lowerPts = [...fan.lowerPath]
    .reverse()
    .map((v, i) => `${sx(fan.days - i)},${sy(v)}`);
  const areaPath = `M ${upperPts.join(" L ")} L ${lowerPts.join(" L ")} Z`;
  const medLine = fan.medianPath
    .map((v, i) => `${i === 0 ? "M" : "L"} ${sx(i)},${sy(v)}`)
    .join(" ");

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-40 w-full">
      {[0, 0.5, 1].map((t) => {
        const val = minV + span * (1 - t);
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
              {val.toFixed(0)}
            </text>
          </g>
        );
      })}
      <path d={areaPath} fill="rgb(var(--accent) / 0.22)" />
      <path
        d={medLine}
        fill="none"
        stroke="rgb(var(--accent))"
        strokeWidth="2"
      />
      {[0, 5, 10].map((d) => (
        <text
          key={d}
          x={sx(d)}
          y={h - 6}
          textAnchor="middle"
          className="fill-muted font-mono text-[9px]"
        >
          {d === 0 ? "今日" : `+${d}日`}
        </text>
      ))}
    </svg>
  );
}

export function OverviewPage({
  symbol,
  candles,
  flows,
  loading,
}: OverviewPageProps) {
  const quote = useQuote(symbol);
  const stock = useStore((s) => s.stocks.find((x) => x.symbol === symbol));
  const scale = stock?.priceScale ?? 2;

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

  const recentFlows15 = flows.slice(-15);
  const recentFlows5 = flows.slice(-5).reverse();
  const maxAbsFlow = Math.max(
    ...recentFlows15.map((f) =>
      Math.max(Math.abs(f.foreignNet), Math.abs(f.trustNet)),
    ),
    1000,
  );

  const stanceCls =
    radar.aiDecision.stanceTone === "bull"
      ? "bg-up/20 text-up border-up/40"
      : radar.aiDecision.stanceTone === "bear"
        ? "bg-down/20 text-down border-down/40"
        : "bg-amber-500/20 text-amber-400 border-amber-400/40";

  return (
    <div className="space-y-4">
      {/* Top Row: 01 主K線圖 + 02 AI 決策核心 */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card
          code="01"
          title="主 K 線圖 · 均線 / 布林 / 支撐壓力"
          subtitle={`${symbol} ${stock?.name ?? ""} · 近 ${candles.length} 個交易日`}
          conceptId="ma"
          knowledgeCtx={knowledgeCtx}
          className="xl:col-span-8"
        >
          {loading && candles.length === 0 ? (
            <div className="flex h-[460px] items-center justify-center text-xs text-muted">
              載入日 K 線資料中…
            </div>
          ) : (
            <MainCandleChart
              candles={candles}
              priceScale={scale}
              height={460}
              showMA
              showBollinger
              showLevels
            />
          )}
        </Card>

        <Card
          code="02"
          title="AI 決策核心"
          subtitle="整合技術趨勢、價量籌碼與三大法人判讀"
          conceptId="radar"
          knowledgeCtx={knowledgeCtx}
          headerRight={
            <span
              className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${stanceCls}`}
            >
              {radar.aiDecision.stance}
            </span>
          }
          className="xl:col-span-4"
        >
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl bg-elevated p-2.5">
                <div className="text-[11px] text-muted">籌碼健康度</div>
                <div className="tabular mt-0.5 font-mono text-lg font-bold text-accent">
                  {radar.aiDecision.chipHealth}
                  <span className="text-xs font-normal text-muted">/100</span>
                </div>
              </div>
              <div className="rounded-xl bg-elevated p-2.5">
                <div className="text-[11px] text-muted">風險評分</div>
                <div className="tabular mt-0.5 font-mono text-lg font-bold text-ink">
                  {radar.aiDecision.riskScore}
                  <span className="ml-1.5 text-[11px] font-medium text-muted">
                    {radar.aiDecision.riskLevel}
                  </span>
                </div>
              </div>
            </div>

            <dl className="space-y-2 rounded-xl border border-line/70 bg-elevated/50 p-3">
              <div className="flex justify-between gap-2">
                <dt className="shrink-0 text-muted">趨勢判斷</dt>
                <dd className="text-right font-medium text-ink">
                  {radar.aiDecision.trend}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="shrink-0 text-muted">短線狀態</dt>
                <dd className="text-right font-medium text-ink">
                  {radar.aiDecision.shortTerm}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="shrink-0 text-muted">主力行為</dt>
                <dd className="text-right font-medium text-ink">
                  {radar.aiDecision.mainForce}
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="shrink-0 text-muted">籌碼結構</dt>
                <dd className="text-right font-medium text-ink">
                  {radar.aiDecision.chipStructure}
                </dd>
              </div>
            </dl>

            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-down/30 bg-down/10 px-3 py-2">
                <div className="text-[10px] text-muted">預估支撐價</div>
                <div className="tabular font-mono text-sm font-bold text-down">
                  {fmtPrice(radar.aiDecision.support, scale)}
                </div>
              </div>
              <div className="rounded-xl border border-up/30 bg-up/10 px-3 py-2">
                <div className="text-[10px] text-muted">預估壓力價</div>
                <div className="tabular font-mono text-sm font-bold text-up">
                  {fmtPrice(radar.aiDecision.resistance, scale)}
                </div>
              </div>
            </div>
          </div>
        </Card>
      </div>

      {/* Middle Row: 03 多維度判讀 + 04 籌碼熱區圖 + 05 短線風險評估 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card
          code="03"
          title="多維度判讀雷達"
          subtitle="6 大面向即時量化評分"
          conceptId="radar"
          knowledgeCtx={knowledgeCtx}
          headerRight={
            <span className="rounded-lg bg-accent/15 px-2 py-0.5 font-mono text-xs font-bold text-accent">
              評等 {radar.grade} · {radar.overallScore}/100
            </span>
          }
        >
          <RadarSvg dimensions={radar.dimensions} />
          <div className="mt-2 grid grid-cols-3 gap-1.5 text-center text-[11px]">
            {radar.dimensions.map((d) => (
              <div key={d.key} className="rounded-lg bg-elevated px-2 py-1">
                <span className="text-muted">{d.label}</span>{" "}
                <span className="tabular font-mono font-bold text-ink">
                  {d.score}
                </span>
              </div>
            ))}
          </div>
        </Card>

        <Card
          code="04"
          title="籌碼熱區圖"
          subtitle="近 90 日價格區間成交量分布 (Volume Profile)"
          conceptId="supportResistance"
          knowledgeCtx={knowledgeCtx}
        >
          {radar.heatZones.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted">
              尚無足夠價量資料
            </div>
          ) : (
            <div className="space-y-2.5">
              {radar.heatZones.map((z) => {
                const barCls =
                  z.role === "heavy"
                    ? "bg-accent"
                    : z.role === "pressure"
                      ? "bg-up/75"
                      : z.role === "support"
                        ? "bg-down/75"
                        : "bg-indigo-400/60";
                return (
                  <div key={`${z.low}-${z.high}`} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="tabular font-mono text-ink">
                        {z.low.toFixed(1)} ~ {z.high.toFixed(1)}
                      </span>
                      <span className="text-muted">
                        {z.label} ({z.sharePct.toFixed(1)}%)
                      </span>
                    </div>
                    <div className="h-2.5 w-full overflow-hidden rounded-full bg-elevated">
                      <div
                        className={`h-full rounded-full ${barCls}`}
                        style={{
                          width: `${Math.min(100, Math.max(6, z.sharePct * 2.6))}%`,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card
          code="05"
          title="短線風險評估"
          subtitle="異常賣壓、換手、波動與乖離四維度監控"
          conceptId="bias"
          knowledgeCtx={knowledgeCtx}
          headerRight={
            <span className="rounded-lg bg-elevated px-2 py-0.5 text-[11px] font-semibold text-ink">
              {radar.aiDecision.riskLevel}
            </span>
          }
        >
          <div className="space-y-3.5 pt-1">
            {[
              {
                label: "主力賣出異常",
                value: radar.riskBreakdown.mainSellAnomaly,
                desc: "近 5 日三大法人賣超天數與力道",
              },
              {
                label: "量能換手風險",
                value: radar.riskBreakdown.turnoverRisk,
                desc: "最新成交量相對於 20 日均量倍數",
              },
              {
                label: "價格波動風險",
                value: radar.riskBreakdown.volatilityRisk,
                desc: "近 30 日日報酬標準差波動程度",
              },
              {
                label: "月線乖離風險",
                value: radar.riskBreakdown.biasRisk,
                desc: `目前 20 日乖離率 ${radar.bias20 !== null ? `${radar.bias20 >= 0 ? "+" : ""}${radar.bias20.toFixed(2)}%` : "--"}`,
              },
            ].map((item) => {
              const barCls =
                item.value >= 65
                  ? "bg-up"
                  : item.value >= 40
                    ? "bg-amber-400"
                    : "bg-down";
              return (
                <div key={item.label} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-ink">{item.label}</span>
                    <span className="tabular font-mono font-bold text-ink">
                      {item.value}/100
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-elevated">
                    <div
                      className={`h-full rounded-full ${barCls}`}
                      style={{ width: `${item.value}%` }}
                    />
                  </div>
                  <div className="text-[10px] text-muted">{item.desc}</div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>

      {/* Bottom Row: 06 累積型機率路徑圖 + 07 法人行為計量 */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card
          code="06"
          title="累積型機率路徑圖 (10日波動模擬)"
          subtitle="依歷史 30 日報酬率與波動率常態分佈模擬，僅供風險教學參考"
          conceptId="atr"
          knowledgeCtx={knowledgeCtx}
          className="lg:col-span-5"
        >
          <div className="mb-3 grid grid-cols-3 gap-2 text-center text-xs">
            <div className="rounded-xl border border-up/30 bg-up/10 py-1.5">
              <div className="text-[10px] text-muted">偏多情境 (&gt;+2%)</div>
              <div className="tabular font-mono font-bold text-up">
                {radar.scenarioFan.pUp}%
              </div>
            </div>
            <div className="rounded-xl border border-line bg-elevated py-1.5">
              <div className="text-[10px] text-muted">區間震盪</div>
              <div className="tabular font-mono font-bold text-ink">
                {radar.scenarioFan.pSideways}%
              </div>
            </div>
            <div className="rounded-xl border border-down/30 bg-down/10 py-1.5">
              <div className="text-[10px] text-muted">回檔情境 (&lt;-2%)</div>
              <div className="tabular font-mono font-bold text-down">
                {radar.scenarioFan.pDown}%
              </div>
            </div>
          </div>
          {candles.length > 5 ? (
            <ScenarioFanSvg fan={radar.scenarioFan} />
          ) : (
            <div className="py-10 text-center text-xs text-muted">
              尚無足夠歷史資料進行模擬
            </div>
          )}
        </Card>

        <Card
          code="07"
          title="法人行為計量 (外資 / 投信買賣超)"
          subtitle="單位：張（1 張 = 1,000 股）"
          conceptId="institutional"
          knowledgeCtx={knowledgeCtx}
          className="lg:col-span-7"
        >
          {recentFlows15.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted">
              尚無此標的三大法人買賣超資料（美股或部分指數不適用）
            </div>
          ) : (
            <div className="space-y-3">
              {/* Bar chart */}
              <svg viewBox="0 0 520 120" className="h-28 w-full">
                <line
                  x1="0"
                  x2="520"
                  y1="60"
                  y2="60"
                  stroke="rgb(var(--border-line))"
                  strokeWidth="1"
                />
                {recentFlows15.map((f, idx) => {
                  const slot = 520 / recentFlows15.length;
                  const x = idx * slot + 4;
                  const bw = Math.max(4, (slot - 10) / 2);
                  const fH = (Math.abs(f.foreignNet) / maxAbsFlow) * 50;
                  const tH = (Math.abs(f.trustNet) / maxAbsFlow) * 50;
                  return (
                    <g key={f.date}>
                      <rect
                        x={x}
                        y={f.foreignNet >= 0 ? 60 - fH : 60}
                        width={bw}
                        height={Math.max(1, fH)}
                        rx="2"
                        fill={f.foreignNet >= 0 ? "#7c8cf8" : "#64748b"}
                      />
                      <rect
                        x={x + bw + 2}
                        y={f.trustNet >= 0 ? 60 - tH : 60}
                        width={bw}
                        height={Math.max(1, tH)}
                        rx="2"
                        fill={f.trustNet >= 0 ? "#f59e0b" : "#22c55e"}
                      />
                    </g>
                  );
                })}
              </svg>
              <div className="flex items-center gap-4 text-[11px] text-muted">
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-[#7c8cf8]" />
                  外資買超
                </span>
                <span className="flex items-center gap-1">
                  <span className="h-2 w-2 rounded-sm bg-[#f59e0b]" />
                  投信買超
                </span>
              </div>

              {/* Compact 5-day table */}
              <div className="overflow-x-auto">
                <table className="w-full text-right text-xs">
                  <thead>
                    <tr className="border-b border-line text-[11px] text-muted">
                      <th className="py-1.5 text-left font-medium">日期</th>
                      <th className="py-1.5 font-medium">外資 (張)</th>
                      <th className="py-1.5 font-medium">投信 (張)</th>
                      <th className="py-1.5 font-medium">自營商 (張)</th>
                      <th className="py-1.5 font-medium">合計 (張)</th>
                    </tr>
                  </thead>
                  <tbody className="tabular font-mono">
                    {recentFlows5.map((f) => {
                      const fmtLots = (v: number) => {
                        const lots = Math.round(v / 1000);
                        return `${lots > 0 ? "+" : ""}${lots.toLocaleString()}`;
                      };
                      const cls = (v: number) =>
                        v > 0 ? "text-up" : v < 0 ? "text-down" : "text-muted";
                      return (
                        <tr key={f.date} className="border-b border-line/50">
                          <td className="py-1.5 text-left text-muted">
                            {f.date}
                          </td>
                          <td className={`py-1.5 ${cls(f.foreignNet)}`}>
                            {fmtLots(f.foreignNet)}
                          </td>
                          <td className={`py-1.5 ${cls(f.trustNet)}`}>
                            {fmtLots(f.trustNet)}
                          </td>
                          <td className={`py-1.5 ${cls(f.dealerNet)}`}>
                            {fmtLots(f.dealerNet)}
                          </td>
                          <td className={`py-1.5 font-bold ${cls(f.totalNet)}`}>
                            {fmtLots(f.totalNet)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
