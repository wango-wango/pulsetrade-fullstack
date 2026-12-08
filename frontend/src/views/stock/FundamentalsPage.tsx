import { useMemo, useState } from "react";
import type { LiveKnowledgeContext } from "../../lib/knowledge";
import { useQuote, useStore } from "../../store/useStore";
import type { Candle, FundamentalsResponse } from "../../types";
import { Card } from "../../components/Card";

export interface FundamentalsPageProps {
  symbol: string;
  candles: Candle[];
  fundamentals: FundamentalsResponse | null;
  loading: boolean;
}

export function FundamentalsPage({
  symbol,
  candles,
  fundamentals,
  loading,
}: FundamentalsPageProps) {
  const quote = useQuote(symbol);
  const stock = useStore((s) => s.stocks.find((x) => x.symbol === symbol));
  const [riverMode, setRiverMode] = useState<"pe" | "pb">("pe");

  const knowledgeCtx: LiveKnowledgeContext = useMemo(
    () => ({
      symbol,
      name: stock?.name,
      price: quote?.price ?? candles[candles.length - 1]?.close,
      fundamentals,
    }),
    [symbol, stock?.name, quote?.price, candles, fundamentals],
  );

  const revenues = (fundamentals?.revenues ?? []).slice(-18);
  const latestRev = revenues[revenues.length - 1];
  const maxRev = Math.max(...revenues.map((r) => r.revenue), 1);

  const valuations = useMemo(() => {
    const raw = fundamentals?.valuations ?? [];
    return raw.filter((v) =>
      riverMode === "pe"
        ? v.pe !== null && v.pe > 0 && v.pe < 120
        : v.pb !== null && v.pb > 0 && v.pb < 30,
    );
  }, [fundamentals, riverMode]);

  const riverStats = useMemo(() => {
    if (valuations.length < 3) return null;
    const vals = valuations
      .map((v) => (riverMode === "pe" ? v.pe! : v.pb!))
      .sort((a, b) => a - b);
    const pct = (p: number) => vals[Math.floor((vals.length - 1) * p)];
    const current =
      riverMode === "pe"
        ? valuations[valuations.length - 1].pe!
        : valuations[valuations.length - 1].pb!;
    const rank =
      vals.filter((v) => v <= current).length / Math.max(1, vals.length);
    return {
      min: pct(0.05),
      p25: pct(0.25),
      p50: pct(0.5),
      p75: pct(0.75),
      max: pct(0.95),
      current,
      percentile: Math.round(rank * 100),
    };
  }, [valuations, riverMode]);

  const dividends = (fundamentals?.dividends ?? []).slice(-10);
  const maxDiv = Math.max(
    ...dividends.map((d) => d.cashDividend + d.stockDividend),
    1,
  );
  const avgCashDiv =
    dividends.length > 0
      ? dividends.reduce((a, d) => a + d.cashDividend, 0) / dividends.length
      : 0;
  const price = quote?.price ?? candles[candles.length - 1]?.close ?? 0;
  const impliedYield = price > 0 ? (avgCashDiv / price) * 100 : 0;

  const foreignHoldings = (fundamentals?.foreignHoldings ?? []).slice(-60);
  const latestFH = foreignHoldings[foreignHoldings.length - 1];

  if (loading && !fundamentals) {
    return (
      <div className="card-surface py-16 text-center text-xs text-muted">
        載入 {symbol} 基本面資料中…
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      {/* 24 月營收 */}
      <Card
        code="24"
        title="月營收與年增率 (YoY)"
        subtitle={
          latestRev
            ? `最新 ${latestRev.yearMonth}：${(latestRev.revenue / 1e8).toFixed(2)} 億元`
            : "近 18 個月營收趨勢"
        }
        conceptId="revenue"
        knowledgeCtx={knowledgeCtx}
      >
        {revenues.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted">
            尚無此標的月營收資料
          </div>
        ) : (
          <div className="space-y-3">
            {latestRev && (
              <div className="grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-xl bg-elevated p-2.5">
                  <div className="text-[10px] text-muted">最新月營收</div>
                  <div className="tabular font-mono text-sm font-bold text-ink">
                    {(latestRev.revenue / 1e8).toFixed(2)} 億
                  </div>
                </div>
                <div className="rounded-xl bg-elevated p-2.5">
                  <div className="text-[10px] text-muted">年增率 (YoY)</div>
                  <div
                    className={`tabular font-mono text-sm font-bold ${
                      (latestRev.yoyPercent ?? 0) >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {latestRev.yoyPercent !== null
                      ? `${latestRev.yoyPercent >= 0 ? "+" : ""}${latestRev.yoyPercent.toFixed(1)}%`
                      : "--"}
                  </div>
                </div>
                <div className="rounded-xl bg-elevated p-2.5">
                  <div className="text-[10px] text-muted">月增率 (MoM)</div>
                  <div
                    className={`tabular font-mono text-sm font-bold ${
                      (latestRev.momPercent ?? 0) >= 0 ? "text-up" : "text-down"
                    }`}
                  >
                    {latestRev.momPercent !== null
                      ? `${latestRev.momPercent >= 0 ? "+" : ""}${latestRev.momPercent.toFixed(1)}%`
                      : "--"}
                  </div>
                </div>
              </div>
            )}

            <svg viewBox="0 0 500 175" className="h-44 w-full">
              {revenues.map((r, i) => {
                const slot = 460 / revenues.length;
                const x = 24 + i * slot;
                const bw = Math.max(8, slot - 6);
                const bh = (r.revenue / maxRev) * 125;
                const showLabel =
                  i % Math.max(1, Math.ceil(revenues.length / 6)) === 0;
                return (
                  <g key={r.yearMonth}>
                    <rect
                      x={x}
                      y={145 - bh}
                      width={bw}
                      height={Math.max(2, bh)}
                      rx="3"
                      fill="rgb(var(--accent) / 0.75)"
                    />
                    {showLabel && (
                      <text
                        x={x + bw / 2}
                        y={165}
                        textAnchor="middle"
                        className="fill-muted font-mono text-[8px]"
                      >
                        {r.yearMonth.slice(2)}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* YoY polyline */}
              {(() => {
                const yoys = revenues
                  .map((r) => r.yoyPercent)
                  .filter((v): v is number => v !== null);
                if (yoys.length < 2) return null;
                const minY = Math.min(...yoys, -10);
                const maxY = Math.max(...yoys, 10);
                const span = Math.max(maxY - minY, 1);
                const slot = 460 / revenues.length;
                const pts = revenues
                  .map((r, i) => {
                    if (r.yoyPercent === null) return null;
                    const x = 24 + i * slot + Math.max(8, slot - 6) / 2;
                    const y = 20 + (1 - (r.yoyPercent - minY) / span) * 115;
                    return `${x.toFixed(1)},${y.toFixed(1)}`;
                  })
                  .filter((p): p is string => p !== null);
                return (
                  <polyline
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="2"
                    points={pts.join(" ")}
                  />
                );
              })()}
            </svg>
            <div className="flex items-center gap-4 text-[11px] text-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-accent" />
                月營收金額
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 bg-amber-400" />
                年增率 YoY (%)
              </span>
            </div>
          </div>
        )}
      </Card>

      {/* 25 本益比 / 淨值比河流圖 */}
      <Card
        code="25"
        title={
          riverMode === "pe"
            ? "本益比河流圖 (PE River)"
            : "股價淨值比河流圖 (PB River)"
        }
        subtitle="比較當前估值與歷史分位帶"
        conceptId="peRiver"
        knowledgeCtx={knowledgeCtx}
        headerRight={
          <div className="flex items-center gap-1 rounded-xl bg-elevated p-0.5">
            {(
              [
                { id: "pe", label: "PE" },
                { id: "pb", label: "PB" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setRiverMode(m.id)}
                className={`rounded-lg px-2.5 py-0.5 text-[11px] font-semibold ${
                  riverMode === m.id
                    ? "bg-accent text-white"
                    : "text-muted hover:text-ink"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        }
      >
        {!riverStats ? (
          <div className="py-12 text-center text-xs text-muted">
            尚無足夠估值歷史資料
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-3 gap-2 text-xs">
              <div className="rounded-xl bg-elevated p-2.5">
                <div className="text-[10px] text-muted">
                  最新 {riverMode.toUpperCase()}
                </div>
                <div className="tabular font-mono text-sm font-bold text-accent">
                  {riverStats.current.toFixed(2)}x
                </div>
              </div>
              <div className="rounded-xl bg-elevated p-2.5">
                <div className="text-[10px] text-muted">歷史中位數</div>
                <div className="tabular font-mono text-sm font-bold text-ink">
                  {riverStats.p50.toFixed(2)}x
                </div>
              </div>
              <div className="rounded-xl bg-elevated p-2.5">
                <div className="text-[10px] text-muted">歷史分位</div>
                <div className="tabular font-mono text-sm font-bold text-ink">
                  PR {riverStats.percentile}
                </div>
              </div>
            </div>

            {(() => {
              const pts = valuations.slice(-60);
              const w = 500;
              const h = 165;
              const pad = { l: 38, r: 12, t: 12, b: 20 };
              const minY = Math.min(riverStats.min, riverStats.current) * 0.92;
              const maxY = Math.max(riverStats.max, riverStats.current) * 1.06;
              const span = Math.max(maxY - minY, 0.5);
              const sx = (i: number) =>
                pad.l + (i / Math.max(1, pts.length - 1)) * (w - pad.l - pad.r);
              const sy = (v: number) =>
                pad.t + (1 - (v - minY) / span) * (h - pad.t - pad.b);

              const bands = [
                {
                  low: riverStats.p75,
                  high: riverStats.max,
                  color: "rgba(240,82,82,0.16)",
                },
                {
                  low: riverStats.p50,
                  high: riverStats.p75,
                  color: "rgba(245,158,11,0.14)",
                },
                {
                  low: riverStats.p25,
                  high: riverStats.p50,
                  color: "rgba(124,140,248,0.16)",
                },
                {
                  low: riverStats.min,
                  high: riverStats.p25,
                  color: "rgba(34,197,94,0.16)",
                },
              ];

              const linePts = pts
                .map((v, i) => {
                  const val = riverMode === "pe" ? v.pe! : v.pb!;
                  return `${sx(i).toFixed(1)},${sy(val).toFixed(1)}`;
                })
                .join(" ");

              return (
                <svg viewBox={`0 0 ${w} ${h}`} className="h-44 w-full">
                  {bands.map((b, idx) => (
                    <rect
                      key={idx}
                      x={pad.l}
                      y={sy(b.high)}
                      width={w - pad.l - pad.r}
                      height={Math.max(1, sy(b.low) - sy(b.high))}
                      fill={b.color}
                    />
                  ))}
                  {[riverStats.min, riverStats.p50, riverStats.max].map(
                    (val) => (
                      <text
                        key={val}
                        x={pad.l - 5}
                        y={sy(val)}
                        textAnchor="end"
                        dominantBaseline="middle"
                        className="fill-muted font-mono text-[9px]"
                      >
                        {val.toFixed(1)}
                      </text>
                    ),
                  )}
                  <polyline
                    fill="none"
                    stroke="rgb(var(--accent))"
                    strokeWidth="2.2"
                    points={linePts}
                  />
                </svg>
              );
            })()}
          </div>
        )}
      </Card>

      {/* 26 股利與殖利率 */}
      <Card
        code="26"
        title="歷年股利與現金殖利率"
        subtitle={`近 ${dividends.length} 年平均現金股利 ${avgCashDiv.toFixed(2)} 元 · 推估殖利率 ${impliedYield.toFixed(2)}%`}
        conceptId="dividends"
        knowledgeCtx={knowledgeCtx}
      >
        {dividends.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted">
            尚無此標的歷年股利資料
          </div>
        ) : (
          <div className="space-y-2">
            <svg viewBox="0 0 500 175" className="h-44 w-full">
              {dividends.map((d, i) => {
                const slot = 450 / dividends.length;
                const x = 30 + i * slot;
                const bw = Math.max(14, slot - 12);
                const cashH = (d.cashDividend / maxDiv) * 120;
                const stockH = (d.stockDividend / maxDiv) * 120;
                return (
                  <g key={d.year}>
                    <rect
                      x={x}
                      y={142 - cashH}
                      width={bw}
                      height={Math.max(1, cashH)}
                      rx="3"
                      fill="#7c8cf8"
                    />
                    {d.stockDividend > 0 && (
                      <rect
                        x={x}
                        y={142 - cashH - stockH}
                        width={bw}
                        height={Math.max(1, stockH)}
                        rx="3"
                        fill="#f59e0b"
                      />
                    )}
                    <text
                      x={x + bw / 2}
                      y={142 - cashH - stockH - 5}
                      textAnchor="middle"
                      className="fill-ink font-mono text-[9px]"
                    >
                      {(d.cashDividend + d.stockDividend).toFixed(1)}
                    </text>
                    <text
                      x={x + bw / 2}
                      y={162}
                      textAnchor="middle"
                      className="fill-muted font-mono text-[9px]"
                    >
                      {d.year}
                    </text>
                  </g>
                );
              })}
            </svg>
            <div className="flex items-center gap-4 text-[11px] text-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[#7c8cf8]" />
                現金股利 (元)
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-sm bg-[#f59e0b]" />
                股票股利 (元)
              </span>
            </div>
          </div>
        )}
      </Card>

      {/* 27 外資持股比率 */}
      <Card
        code="27"
        title="外資持股比率趨勢"
        subtitle={
          latestFH
            ? `最新 ${latestFH.date} 外資持股 ${latestFH.foreignRatio.toFixed(2)}%`
            : "追蹤國際機構長線鎖碼動向"
        }
        conceptId="foreignHolding"
        knowledgeCtx={knowledgeCtx}
      >
        {foreignHoldings.length < 2 ? (
          <div className="py-12 text-center text-xs text-muted">
            尚無此標的外資持股比率資料
          </div>
        ) : (
          (() => {
            const w = 500;
            const h = 175;
            const pad = { l: 42, r: 16, t: 16, b: 24 };
            const ratios = foreignHoldings.map((f) => f.foreignRatio);
            const minR = Math.min(...ratios);
            const maxR = Math.max(...ratios);
            const span = Math.max(maxR - minR, 0.5);
            const sx = (i: number) =>
              pad.l + (i / (foreignHoldings.length - 1)) * (w - pad.l - pad.r);
            const sy = (v: number) =>
              pad.t + (1 - (v - minR) / span) * (h - pad.t - pad.b);

            const line = foreignHoldings
              .map(
                (f, i) =>
                  `${sx(i).toFixed(1)},${sy(f.foreignRatio).toFixed(1)}`,
              )
              .join(" ");
            const area = `M ${sx(0)},${h - pad.b} L ${line
              .split(" ")
              .join(" L ")} L ${sx(foreignHoldings.length - 1)},${h - pad.b} Z`;

            return (
              <svg viewBox={`0 0 ${w} ${h}`} className="h-44 w-full">
                {[minR, (minR + maxR) / 2, maxR].map((v) => (
                  <g key={v}>
                    <line
                      x1={pad.l}
                      x2={w - pad.r}
                      y1={sy(v)}
                      y2={sy(v)}
                      stroke="rgb(var(--border-line))"
                      strokeDasharray="3 3"
                      strokeWidth="0.8"
                    />
                    <text
                      x={pad.l - 5}
                      y={sy(v)}
                      textAnchor="end"
                      dominantBaseline="middle"
                      className="fill-muted font-mono text-[9px]"
                    >
                      {v.toFixed(1)}%
                    </text>
                  </g>
                ))}
                <path d={area} fill="rgb(var(--accent) / 0.18)" />
                <polyline
                  fill="none"
                  stroke="rgb(var(--accent))"
                  strokeWidth="2.2"
                  points={line}
                />
                <text
                  x={pad.l}
                  y={h - 6}
                  className="fill-muted font-mono text-[9px]"
                >
                  {foreignHoldings[0].date}
                </text>
                <text
                  x={w - pad.r}
                  y={h - 6}
                  textAnchor="end"
                  className="fill-muted font-mono text-[9px]"
                >
                  {foreignHoldings[foreignHoldings.length - 1].date}
                </text>
              </svg>
            );
          })()
        )}
      </Card>
    </div>
  );
}
