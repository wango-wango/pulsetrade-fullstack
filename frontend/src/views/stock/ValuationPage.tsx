import { useMemo } from "react";
import { fmtPrice } from "../../lib/format";
import type { LiveKnowledgeContext } from "../../lib/knowledge";
import { useQuote, useStore } from "../../store/useStore";
import type { Candle, FundamentalsResponse } from "../../types";
import { Card } from "../../components/Card";

export interface ValuationPageProps {
  symbol: string;
  candles: Candle[];
  fundamentals: FundamentalsResponse | null;
  loading: boolean;
}

interface ModelRange {
  label: string;
  cheap: number;
  fair: number;
  expensive: number;
  note: string;
}

export function ValuationPage({
  symbol,
  candles,
  fundamentals,
  loading,
}: ValuationPageProps) {
  const quote = useQuote(symbol);
  const stock = useStore((s) => s.stocks.find((x) => x.symbol === symbol));
  const scale = stock?.priceScale ?? 2;
  const price = quote?.price ?? candles[candles.length - 1]?.close ?? 0;

  const knowledgeCtx: LiveKnowledgeContext = useMemo(
    () => ({
      symbol,
      name: stock?.name,
      price,
      fundamentals,
    }),
    [symbol, stock?.name, price, fundamentals],
  );

  const financials = (fundamentals?.financials ?? []).slice(-12);

  // Target price valuation models
  const models = useMemo((): ModelRange[] => {
    if (!fundamentals || price <= 0) return [];
    const list: ModelRange[] = [];

    // 1. PE Method (trailing 4Q EPS or implied EPS from price/latest PE)
    const peVals = fundamentals.valuations
      .map((v) => v.pe)
      .filter((v): v is number => v !== null && v > 0 && v < 120)
      .sort((a, b) => a - b);
    const eps4Q = financials
      .slice(-4)
      .reduce((acc, q) => acc + (q.eps ?? 0), 0);
    const latestPe =
      fundamentals.valuations[fundamentals.valuations.length - 1]?.pe ?? null;
    const effectiveEps =
      eps4Q > 0 ? eps4Q : latestPe && latestPe > 0 ? price / latestPe : 0;

    if (effectiveEps > 0 && peVals.length >= 3) {
      const peLow = peVals[Math.floor(peVals.length * 0.25)];
      const peMid = peVals[Math.floor(peVals.length * 0.5)];
      const peHigh = peVals[Math.floor(peVals.length * 0.75)];
      list.push({
        label: "本益比法 (PE)",
        cheap: effectiveEps * peLow,
        fair: effectiveEps * peMid,
        expensive: effectiveEps * peHigh,
        note: `EPS ${effectiveEps.toFixed(2)} × (${peLow.toFixed(1)} / ${peMid.toFixed(1)} / ${peHigh.toFixed(1)} 倍)`,
      });
    }

    // 2. PB Method
    const pbVals = fundamentals.valuations
      .map((v) => v.pb)
      .filter((v): v is number => v !== null && v > 0 && v < 30)
      .sort((a, b) => a - b);
    const latestPb =
      fundamentals.valuations[fundamentals.valuations.length - 1]?.pb ?? null;
    if (latestPb && latestPb > 0 && pbVals.length >= 3) {
      const bvps = price / latestPb;
      const pbLow = pbVals[Math.floor(pbVals.length * 0.25)];
      const pbMid = pbVals[Math.floor(pbVals.length * 0.5)];
      const pbHigh = pbVals[Math.floor(pbVals.length * 0.75)];
      list.push({
        label: "淨值比法 (PB)",
        cheap: bvps * pbLow,
        fair: bvps * pbMid,
        expensive: bvps * pbHigh,
        note: `推估淨值 ${bvps.toFixed(1)} × (${pbLow.toFixed(2)} / ${pbMid.toFixed(2)} / ${pbHigh.toFixed(2)} 倍)`,
      });
    }

    // 3. Dividend Yield Method (6% cheap / 4.5% fair / 3% expensive)
    const divs = fundamentals.dividends.slice(-5);
    if (divs.length > 0) {
      const avgCash =
        divs.reduce((a, d) => a + d.cashDividend, 0) / divs.length;
      if (avgCash > 0) {
        list.push({
          label: "殖利率法 (Yield)",
          cheap: avgCash / 0.06,
          fair: avgCash / 0.045,
          expensive: avgCash / 0.03,
          note: `5年均息 ${avgCash.toFixed(2)} 元（6% / 4.5% / 3% 殖利率反推）`,
        });
      }
    }

    // 4. Composite Median
    if (list.length >= 2) {
      const med = (arr: number[]) => {
        const s = [...arr].sort((a, b) => a - b);
        const mid = Math.floor(s.length / 2);
        return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
      };
      list.push({
        label: "綜合中位數",
        cheap: med(list.map((m) => m.cheap)),
        fair: med(list.map((m) => m.fair)),
        expensive: med(list.map((m) => m.expensive)),
        note: "綜合上述多重估值模型之中位數區間",
      });
    }

    return list;
  }, [fundamentals, financials, price]);

  const composite = models[models.length - 1];
  const minDomain =
    Math.min(price || Infinity, ...models.map((m) => m.cheap)) * 0.88;
  const maxDomain =
    Math.max(price || 0, ...models.map((m) => m.expensive)) * 1.08;
  const domainSpan = Math.max(maxDomain - minDomain, 1);

  if (loading && !fundamentals) {
    return (
      <div className="card-surface py-16 text-center text-xs text-muted">
        載入 {symbol} 財報與估值資料中…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* 34 財報三率與 EPS */}
      <Card
        code="34"
        title="財報三率 (毛利率 / 營益率 / 淨利率) 與單季 EPS"
        subtitle="檢驗產品定價能力與本業獲利趨勢"
        conceptId="margins"
        knowledgeCtx={knowledgeCtx}
      >
        {financials.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted">
            尚無此標的季度財報資料
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm bg-accent/60" />
                單季 EPS (元)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 bg-amber-400" />
                毛利率 (%)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 bg-sky-400" />
                營益率 (%)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 bg-emerald-400" />
                淨利率 (%)
              </span>
            </div>

            {(() => {
              const w = 680;
              const h = 210;
              const pad = { l: 42, r: 42, t: 18, b: 28 };
              const epsList = financials.map((f) => f.eps ?? 0);
              const maxEps = Math.max(...epsList.map(Math.abs), 1);
              const allMargins = financials.flatMap((f) =>
                [f.grossMargin, f.operatingMargin, f.netMargin].filter(
                  (v): v is number => v !== null,
                ),
              );
              const minM = Math.min(...allMargins, 0);
              const maxM = Math.max(...allMargins, 40);
              const mSpan = Math.max(maxM - minM, 1);
              const slot = (w - pad.l - pad.r) / financials.length;

              const sx = (i: number) => pad.l + i * slot + slot / 2;
              const syM = (v: number) =>
                pad.t + (1 - (v - minM) / mSpan) * (h - pad.t - pad.b);

              const makeLine = (
                getter: (q: (typeof financials)[number]) => number | null,
              ) =>
                financials
                  .map((q, i) => {
                    const v = getter(q);
                    return v !== null
                      ? `${sx(i).toFixed(1)},${syM(v).toFixed(1)}`
                      : null;
                  })
                  .filter((p): p is string => p !== null)
                  .join(" ");

              return (
                <svg viewBox={`0 0 ${w} ${h}`} className="h-52 w-full">
                  {[minM, (minM + maxM) / 2, maxM].map((v) => (
                    <g key={v}>
                      <line
                        x1={pad.l}
                        x2={w - pad.r}
                        y1={syM(v)}
                        y2={syM(v)}
                        stroke="rgb(var(--border-line))"
                        strokeDasharray="3 3"
                        strokeWidth="0.8"
                      />
                      <text
                        x={pad.l - 6}
                        y={syM(v)}
                        textAnchor="end"
                        dominantBaseline="middle"
                        className="fill-muted font-mono text-[9px]"
                      >
                        {v.toFixed(0)}%
                      </text>
                    </g>
                  ))}

                  {/* EPS bars */}
                  {financials.map((q, i) => {
                    const eps = q.eps ?? 0;
                    const bh = (Math.max(0, eps) / maxEps) * 90;
                    const bw = Math.max(12, slot - 14);
                    return (
                      <g key={q.quarter}>
                        <rect
                          x={sx(i) - bw / 2}
                          y={h - pad.b - bh}
                          width={bw}
                          height={Math.max(2, bh)}
                          rx="3"
                          fill="rgb(var(--accent) / 0.35)"
                        />
                        <text
                          x={sx(i)}
                          y={h - 8}
                          textAnchor="middle"
                          className="fill-muted font-mono text-[9px]"
                        >
                          {q.quarter}
                        </text>
                      </g>
                    );
                  })}

                  <polyline
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="2.2"
                    points={makeLine((q) => q.grossMargin)}
                  />
                  <polyline
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="2.2"
                    points={makeLine((q) => q.operatingMargin)}
                  />
                  <polyline
                    fill="none"
                    stroke="#34d399"
                    strokeWidth="2.2"
                    points={makeLine((q) => q.netMargin)}
                  />
                </svg>
              );
            })()}

            <div className="overflow-x-auto">
              <table className="w-full text-right text-xs">
                <thead>
                  <tr className="border-b border-line text-[11px] text-muted">
                    <th className="py-1.5 text-left font-medium">季度</th>
                    <th className="py-1.5 font-medium">毛利率</th>
                    <th className="py-1.5 font-medium">營益率</th>
                    <th className="py-1.5 font-medium">淨利率</th>
                    <th className="py-1.5 font-medium">單季 EPS</th>
                  </tr>
                </thead>
                <tbody className="tabular font-mono">
                  {[...financials]
                    .reverse()
                    .slice(0, 6)
                    .map((q) => (
                      <tr key={q.quarter} className="border-b border-line/50">
                        <td className="py-1.5 text-left text-muted">
                          {q.quarter}
                        </td>
                        <td className="py-1.5 text-amber-400">
                          {q.grossMargin !== null
                            ? `${q.grossMargin.toFixed(1)}%`
                            : "--"}
                        </td>
                        <td className="py-1.5 text-sky-400">
                          {q.operatingMargin !== null
                            ? `${q.operatingMargin.toFixed(1)}%`
                            : "--"}
                        </td>
                        <td className="py-1.5 text-emerald-400">
                          {q.netMargin !== null
                            ? `${q.netMargin.toFixed(1)}%`
                            : "--"}
                        </td>
                        <td className="py-1.5 font-bold text-ink">
                          {q.eps !== null ? q.eps.toFixed(2) : "--"}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>

      {/* 35 目標價試算 */}
      <Card
        code="35"
        title="多重估值模型 · 目標價區間試算"
        subtitle="以歷史本益比、淨值比與殖利率反推便宜 / 合理 / 昂貴區間（僅供教學試算）"
        conceptId="valuation"
        knowledgeCtx={knowledgeCtx}
      >
        {models.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted">
            尚無足夠估值參數進行目標價試算
          </div>
        ) : (
          <div className="space-y-4">
            {composite && (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                <div className="rounded-xl border border-down/30 bg-down/10 p-3">
                  <div className="text-[11px] text-muted">綜合便宜價</div>
                  <div className="tabular font-mono text-base font-bold text-down">
                    {fmtPrice(composite.cheap, scale)}
                  </div>
                </div>
                <div className="rounded-xl border border-accent/30 bg-accent/10 p-3">
                  <div className="text-[11px] text-muted">綜合合理價</div>
                  <div className="tabular font-mono text-base font-bold text-accent">
                    {fmtPrice(composite.fair, scale)}
                  </div>
                </div>
                <div className="rounded-xl border border-up/30 bg-up/10 p-3">
                  <div className="text-[11px] text-muted">綜合昂貴價</div>
                  <div className="tabular font-mono text-base font-bold text-up">
                    {fmtPrice(composite.expensive, scale)}
                  </div>
                </div>
                <div className="rounded-xl border border-line bg-elevated p-3">
                  <div className="text-[11px] text-muted">目前現價</div>
                  <div className="tabular font-mono text-base font-bold text-ink">
                    {fmtPrice(price, scale)}
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-3.5 pt-1">
              {models.map((m) => {
                const toPct = (v: number) =>
                  Math.max(
                    0,
                    Math.min(100, ((v - minDomain) / domainSpan) * 100),
                  );
                const leftPct = toPct(m.cheap);
                const rightPct = toPct(m.expensive);
                const fairPct = toPct(m.fair);
                const curPct = toPct(price);

                return (
                  <div key={m.label} className="space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-bold text-ink">{m.label}</span>
                      <span className="tabular font-mono text-[11px] text-muted">
                        便宜 {fmtPrice(m.cheap, 1)} ｜ 合理{" "}
                        {fmtPrice(m.fair, 1)} ｜ 昂貴 {fmtPrice(m.expensive, 1)}
                      </span>
                    </div>
                    <div className="relative h-5 w-full rounded-full bg-elevated">
                      <div
                        className="absolute top-1 h-3 rounded-full bg-gradient-to-r from-emerald-500/70 via-accent/80 to-rose-500/70"
                        style={{
                          left: `${leftPct}%`,
                          width: `${Math.max(4, rightPct - leftPct)}%`,
                        }}
                      />
                      {/* Fair marker */}
                      <div
                        className="absolute top-0.5 h-4 w-1 rounded bg-white/90"
                        style={{ left: `${fairPct}%` }}
                        title={`合理價 ${fmtPrice(m.fair, 1)}`}
                      />
                      {/* Current price dashed vertical marker */}
                      <div
                        className="absolute -top-0.5 h-6 w-0.5 border-l-2 border-dashed border-amber-400"
                        style={{ left: `${curPct}%` }}
                        title={`現價 ${fmtPrice(price, scale)}`}
                      />
                    </div>
                    <div className="text-[10px] text-muted">{m.note}</div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
