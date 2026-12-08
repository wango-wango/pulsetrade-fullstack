import { useMemo } from "react";
import { computeRadarScores } from "../../lib/indicators";
import type { LiveKnowledgeContext } from "../../lib/knowledge";
import { useQuote, useStore } from "../../store/useStore";
import type { Candle, InstitutionalFlow } from "../../types";
import { Card } from "../../components/Card";

export interface MomentumPageProps {
  symbol: string;
  candles: Candle[];
  flows: InstitutionalFlow[];
}

function RadialGauge({
  label,
  value,
  color,
}: {
  label: string;
  value: number;
  color: string;
}) {
  const r = 34;
  const circ = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, value));
  const offset = circ * (1 - clamped / 100);

  return (
    <div className="flex flex-col items-center rounded-xl bg-elevated/70 p-3">
      <svg viewBox="0 0 88 88" className="h-20 w-20">
        <circle
          cx="44"
          cy="44"
          r={r}
          fill="none"
          stroke="rgb(var(--border-line))"
          strokeWidth="7"
        />
        <circle
          cx="44"
          cy="44"
          r={r}
          fill="none"
          stroke={color}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          transform="rotate(-90 44 44)"
        />
        <text
          x="44"
          y="46"
          textAnchor="middle"
          dominantBaseline="middle"
          className="fill-ink font-mono text-sm font-bold"
        >
          {clamped}
        </text>
      </svg>
      <span className="mt-1 text-xs font-medium text-muted">{label}</span>
    </div>
  );
}

export function MomentumPage({ symbol, candles, flows }: MomentumPageProps) {
  const quote = useQuote(symbol);
  const stock = useStore((s) => s.stocks.find((x) => x.symbol === symbol));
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

  // 20-day Bull/Bear volume energy
  const energy = useMemo(() => {
    const slice = candles.slice(-20);
    let bullVol = 0;
    let bearVol = 0;
    for (const c of slice) {
      if (c.close >= c.open) bullVol += c.volume;
      else bearVol += c.volume;
    }
    const total = bullVol + bearVol;
    const bullPct = total > 0 ? (bullVol / total) * 100 : 50;
    const bearPct = 100 - bullPct;
    const ratio = bearVol > 0 ? bullVol / bearVol : bullVol > 0 ? 9.9 : 1;
    return { bullVol, bearVol, bullPct, bearPct, ratio };
  }, [candles]);

  // Institutional summary & sparkline
  const instStats = useMemo(() => {
    const last = flows[flows.length - 1];
    const last20 = flows.slice(-20);
    const sum = (fn: (f: InstitutionalFlow) => number) =>
      Math.round(last20.reduce((a, f) => a + fn(f), 0) / 1000);
    const cumSeries: number[] = [];
    let acc = 0;
    for (const f of last20) {
      acc += f.totalNet / 1000;
      cumSeries.push(acc);
    }

    // Institutional buy share vs non-institutional
    const recent10 = flows.slice(-10);
    const totalBuy = recent10.reduce((a, f) => a + Math.max(0, f.totalBuy), 0);
    const totalSell = recent10.reduce(
      (a, f) => a + Math.max(0, f.totalSell),
      0,
    );
    const candleVol10 = candles
      .slice(-10)
      .reduce((a, c) => a + Math.max(0, c.volume), 0);
    const instBuyShare =
      candleVol10 > 0 ? Math.min(95, (totalBuy / candleVol10) * 100) : 0;
    const instSellShare =
      candleVol10 > 0 ? Math.min(95, (totalSell / candleVol10) * 100) : 0;

    return {
      latestForeign: last ? Math.round(last.foreignNet / 1000) : 0,
      latestTrust: last ? Math.round(last.trustNet / 1000) : 0,
      latestDealer: last ? Math.round(last.dealerNet / 1000) : 0,
      sum20Foreign: sum((f) => f.foreignNet),
      sum20Trust: sum((f) => f.trustNet),
      sum20Dealer: sum((f) => f.dealerNet),
      cumSeries,
      instBuyShare,
      instSellShare,
    };
  }, [flows, candles]);

  const signals = [
    {
      label: "技術趨勢",
      score: radar.dimensions[0]?.score ?? 50,
      text: radar.aiDecision.trend,
    },
    {
      label: "籌碼結構",
      score: radar.dimensions[2]?.score ?? 50,
      text: radar.aiDecision.chipStructure,
    },
    {
      label: "資金動能",
      score: radar.dimensions[1]?.score ?? 50,
      text: radar.aiDecision.shortTerm,
    },
    {
      label: "風險控管",
      score: 100 - radar.aiDecision.riskScore,
      text: `綜合風險評分 ${radar.aiDecision.riskScore}/100（${radar.aiDecision.riskLevel}）`,
    },
  ];

  const sparkPath = useMemo(() => {
    const pts = instStats.cumSeries;
    if (pts.length < 2) return "";
    const min = Math.min(...pts);
    const max = Math.max(...pts);
    const span = Math.max(max - min, 1);
    return pts
      .map((v, i) => {
        const x = (i / (pts.length - 1)) * 280;
        const y = 64 - ((v - min) / span) * 52;
        return `${i === 0 ? "M" : "L"} ${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(" ");
  }, [instStats.cumSeries]);

  const price = quote?.price ?? candles[candles.length - 1]?.close ?? 0;
  const vwapDiffPct =
    radar.vwap20 && price > 0
      ? ((price - radar.vwap20) / radar.vwap20) * 100
      : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 10 多空能量條 */}
        <Card
          code="10"
          title="多空能量條 (近 20 日紅黑 K 量能比)"
          subtitle="比較收紅日與收黑日累積成交量"
          conceptId="obv"
          knowledgeCtx={knowledgeCtx}
          className="lg:col-span-5"
        >
          <div className="space-y-4 pt-2">
            <div className="flex items-end justify-between">
              <div>
                <div className="text-[11px] text-muted">多方量能占比</div>
                <div className="tabular font-mono text-2xl font-bold text-up">
                  {energy.bullPct.toFixed(1)}%
                </div>
              </div>
              <div className="rounded-xl bg-elevated px-3 py-1.5 text-center">
                <div className="text-[10px] text-muted">多空量比</div>
                <div className="tabular font-mono text-sm font-bold text-ink">
                  {energy.ratio.toFixed(2)}x
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-muted">空方量能占比</div>
                <div className="tabular font-mono text-2xl font-bold text-down">
                  {energy.bearPct.toFixed(1)}%
                </div>
              </div>
            </div>

            <div className="flex h-4 w-full overflow-hidden rounded-full bg-elevated">
              <div
                className="h-full bg-up transition-all"
                style={{ width: `${energy.bullPct}%` }}
              />
              <div
                className="h-full bg-down transition-all"
                style={{ width: `${energy.bearPct}%` }}
              />
            </div>

            <div className="flex justify-between text-[11px] text-muted">
              <span className="tabular font-mono">
                紅K總量 {Math.round(energy.bullVol / 1000).toLocaleString()} 張
              </span>
              <span className="tabular font-mono">
                黑K總量 {Math.round(energy.bearVol / 1000).toLocaleString()} 張
              </span>
            </div>
          </div>
        </Card>

        {/* 11 健康度綜合評估表 */}
        <Card
          code="11"
          title="健康度綜合評估表"
          subtitle="籌碼、技術結構、動能與風險穩定度四項儀表"
          conceptId="radar"
          knowledgeCtx={knowledgeCtx}
          className="lg:col-span-7"
        >
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <RadialGauge
              label="籌碼健康度"
              value={radar.dimensions[2]?.score ?? 50}
              color="#7c8cf8"
            />
            <RadialGauge
              label="技術結構度"
              value={radar.dimensions[0]?.score ?? 50}
              color="#38bdf8"
            />
            <RadialGauge
              label="資金動能度"
              value={radar.dimensions[1]?.score ?? 50}
              color="#f59e0b"
            />
            <RadialGauge
              label="波動穩定度"
              value={radar.dimensions[4]?.score ?? 50}
              color="#22c55e"
            />
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 12 主力動態信號燈 */}
        <Card
          code="12"
          title="主力動態信號燈"
          subtitle="四維度即時紅綠黃燈判讀"
          conceptId="rsi"
          knowledgeCtx={knowledgeCtx}
          className="lg:col-span-5"
        >
          <div className="space-y-2.5">
            {signals.map((s) => {
              const tone =
                s.score >= 65 ? "bull" : s.score >= 42 ? "warn" : "bear";
              const dotCls =
                tone === "bull"
                  ? "bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.7)]"
                  : tone === "warn"
                    ? "bg-amber-400 shadow-[0_0_10px_rgba(251,191,36,0.7)]"
                    : "bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,0.7)]";
              const tagText =
                tone === "bull"
                  ? "正向"
                  : tone === "warn"
                    ? "中性觀察"
                    : "警戒";
              return (
                <div
                  key={s.label}
                  className="flex items-start justify-between gap-3 rounded-xl border border-line/70 bg-elevated/60 px-3 py-2.5"
                >
                  <div className="flex items-start gap-2.5">
                    <span
                      className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${dotCls}`}
                    />
                    <div>
                      <div className="text-xs font-bold text-ink">
                        {s.label}
                      </div>
                      <div className="text-[11px] text-muted">{s.text}</div>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-md bg-panel px-2 py-0.5 text-[10px] font-semibold text-ink">
                    {tagText}
                  </span>
                </div>
              );
            })}
          </div>
        </Card>

        {/* 13 籌碼異動摘要 */}
        <Card
          code="13"
          title="籌碼異動摘要 (近 20 日法人累計)"
          subtitle="最新單日與近 20 日累計買賣超張數"
          conceptId="institutional"
          knowledgeCtx={knowledgeCtx}
          className="lg:col-span-7"
        >
          {flows.length === 0 ? (
            <div className="py-12 text-center text-xs text-muted">
              尚無法人籌碼資料
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-3 gap-2.5 text-xs">
                {[
                  {
                    name: "外資",
                    day: instStats.latestForeign,
                    sum20: instStats.sum20Foreign,
                  },
                  {
                    name: "投信",
                    day: instStats.latestTrust,
                    sum20: instStats.sum20Trust,
                  },
                  {
                    name: "自營商",
                    day: instStats.latestDealer,
                    sum20: instStats.sum20Dealer,
                  },
                ].map((item) => (
                  <div
                    key={item.name}
                    className="rounded-xl border border-line/70 bg-elevated/60 p-3"
                  >
                    <div className="text-[11px] text-muted">{item.name}</div>
                    <div
                      className={`tabular mt-1 font-mono text-base font-bold ${
                        item.sum20 >= 0 ? "text-up" : "text-down"
                      }`}
                    >
                      {item.sum20 >= 0 ? "+" : ""}
                      {item.sum20.toLocaleString()} 張
                    </div>
                    <div className="tabular mt-0.5 font-mono text-[10px] text-muted">
                      最新單日 {item.day >= 0 ? "+" : ""}
                      {item.day.toLocaleString()} 張
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-xl bg-elevated/50 p-3">
                <div className="mb-1 text-[11px] text-muted">
                  三大法人近 20 日累積買賣超走勢
                </div>
                <svg viewBox="0 0 280 72" className="h-20 w-full">
                  <path
                    d={sparkPath}
                    fill="none"
                    stroke="rgb(var(--accent))"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* 14 買賣力分布 */}
        <Card
          code="14"
          title="買賣力分布 (近 10 日法人參與度)"
          subtitle="三大法人買進／賣出佔市場總成交量比例"
          conceptId="institutional"
          knowledgeCtx={knowledgeCtx}
          className="lg:col-span-5"
        >
          <div className="grid grid-cols-2 gap-3 pt-1">
            <RadialGauge
              label="法人買盤占比 (%)"
              value={Math.round(instStats.instBuyShare)}
              color="#f05252"
            />
            <RadialGauge
              label="法人賣盤占比 (%)"
              value={Math.round(instStats.instSellShare)}
              color="#22c55e"
            />
          </div>
          <p className="mt-3 text-[11px] text-muted">
            非法人（散戶、中實戶、公司派）參與比重約{" "}
            <span className="tabular font-mono font-semibold text-ink">
              {Math.max(
                0,
                100 -
                  Math.round(
                    (instStats.instBuyShare + instStats.instSellShare) / 2,
                  ),
              )}
              %
            </span>
          </p>
        </Card>

        {/* 15 主力追蹤總評 */}
        <Card
          code="15"
          title="主力追蹤總評"
          subtitle="白話彙整近 5 日法人、VWAP 成本線與 RSI 動能"
          conceptId="vwap"
          knowledgeCtx={knowledgeCtx}
          className="lg:col-span-7"
        >
          <div className="space-y-2.5 text-xs leading-relaxed text-ink">
            <p className="rounded-xl border border-line/70 bg-elevated/60 p-3">
              <span className="font-bold text-accent">1. 法人動向：</span>
              {radar.aiDecision.mainForce}。
              {instStats.sum20Foreign > 0 && instStats.sum20Trust > 0
                ? "近 20 日外資與投信呈現同步偏多佈局（土洋合作）。"
                : instStats.sum20Foreign < 0 && instStats.sum20Trust < 0
                  ? "近 20 日外資與投信同步調節，建議保守等待賣壓消化。"
                  : "外資與投信操作略有分歧，需留意籌碼換手方向。"}
            </p>
            <p className="rounded-xl border border-line/70 bg-elevated/60 p-3">
              <span className="font-bold text-accent">
                2. 成本結構 (VWAP)：
              </span>
              {vwapDiffPct !== null
                ? `現價與 20 日均價線 (${radar.vwap20?.toFixed(2)}) 差距為 ${vwapDiffPct >= 0 ? "+" : ""}${vwapDiffPct.toFixed(2)}%，${vwapDiffPct >= 0 ? "多數近月買盤處於獲利狀態" : "短線籌碼略顯套牢壓力"}。`
                : "尚無足夠價量資料計算 20 日成本線。"}
            </p>
            <p className="rounded-xl border border-line/70 bg-elevated/60 p-3">
              <span className="font-bold text-accent">3. 動能節奏 (RSI)：</span>
              {radar.aiDecision.shortTerm}。
            </p>
          </div>
        </Card>
      </div>
    </div>
  );
}
