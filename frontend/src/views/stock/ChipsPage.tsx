import { useMemo, useState } from "react";
import type { LiveKnowledgeContext } from "../../lib/knowledge";
import { useQuote, useStore } from "../../store/useStore";
import type { Candle, InstitutionalFlow } from "../../types";
import { Card } from "../../components/Card";

export interface ChipsPageProps {
  symbol: string;
  candles: Candle[];
  flows: InstitutionalFlow[];
  loading: boolean;
}

type WindowDays = 30 | 60 | 90;

function computeStreak(
  flows: InstitutionalFlow[],
  getter: (f: InstitutionalFlow) => number,
): { dir: "buy" | "sell" | "flat"; days: number } {
  if (flows.length === 0) return { dir: "flat", days: 0 };
  const lastVal = getter(flows[flows.length - 1]);
  if (lastVal === 0) return { dir: "flat", days: 0 };
  const dir = lastVal > 0 ? "buy" : "sell";
  let days = 0;
  for (let i = flows.length - 1; i >= 0; i--) {
    const v = getter(flows[i]);
    if ((dir === "buy" && v > 0) || (dir === "sell" && v < 0)) days++;
    else break;
  }
  return { dir, days };
}

export function ChipsPage({ symbol, candles, flows, loading }: ChipsPageProps) {
  const quote = useQuote(symbol);
  const stock = useStore((s) => s.stocks.find((x) => x.symbol === symbol));
  const [windowDays, setWindowDays] = useState<WindowDays>(60);

  const sliced = useMemo(() => flows.slice(-windowDays), [flows, windowDays]);

  const knowledgeCtx: LiveKnowledgeContext = useMemo(
    () => ({
      symbol,
      name: stock?.name,
      price: quote?.price ?? candles[candles.length - 1]?.close,
      flows,
    }),
    [symbol, stock?.name, quote?.price, candles, flows],
  );

  const streaks = useMemo(
    () => ({
      foreign: computeStreak(flows, (f) => f.foreignNet),
      trust: computeStreak(flows, (f) => f.trustNet),
      dealer: computeStreak(flows, (f) => f.dealerNet),
      total: computeStreak(flows, (f) => f.totalNet),
    }),
    [flows],
  );

  const cumulative = useMemo(() => {
    let fAcc = 0;
    let tAcc = 0;
    let dAcc = 0;
    return sliced.map((f) => {
      fAcc += f.foreignNet / 1000;
      tAcc += f.trustNet / 1000;
      dAcc += f.dealerNet / 1000;
      return { date: f.date, foreign: fAcc, trust: tAcc, dealer: dAcc };
    });
  }, [sliced]);

  if (loading && flows.length === 0) {
    return (
      <div className="card-surface py-16 text-center text-xs text-muted">
        載入 {symbol} 三大法人籌碼資料中…
      </div>
    );
  }

  const fmtLots = (shares: number) => {
    const lots = Math.round(shares / 1000);
    return `${lots > 0 ? "+" : ""}${lots.toLocaleString()}`;
  };

  const streakBadge = (
    title: string,
    s: { dir: "buy" | "sell" | "flat"; days: number },
    totalShares: number,
  ) => {
    const cls =
      s.dir === "buy"
        ? "border-up/40 bg-up/15 text-up"
        : s.dir === "sell"
          ? "border-down/40 bg-down/15 text-down"
          : "border-line bg-elevated text-muted";
    return (
      <div
        key={title}
        className="card-surface flex flex-col justify-between p-3.5"
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold text-muted">{title}</span>
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${cls}`}
          >
            {s.dir === "buy"
              ? `連買 ${s.days} 日`
              : s.dir === "sell"
                ? `連賣 ${s.days} 日`
                : "持平"}
          </span>
        </div>
        <div
          className={`tabular mt-2 font-mono text-lg font-bold ${
            totalShares >= 0 ? "text-up" : "text-down"
          }`}
        >
          {fmtLots(totalShares)} 張
        </div>
        <div className="text-[10px] text-muted">近 {windowDays} 日累計</div>
      </div>
    );
  };

  const sumForeign = sliced.reduce((a, f) => a + f.foreignNet, 0);
  const sumTrust = sliced.reduce((a, f) => a + f.trustNet, 0);
  const sumDealer = sliced.reduce((a, f) => a + f.dealerNet, 0);
  const sumTotal = sliced.reduce((a, f) => a + f.totalNet, 0);

  return (
    <div className="space-y-4">
      {/* Window selector + streak cards */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-muted">
          三大法人籌碼追蹤（所有張數已由股數除以 1,000 換算）
        </div>
        <div className="flex items-center gap-1 rounded-xl border border-line bg-panel p-1">
          {([30, 60, 90] as const).map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => setWindowDays(d)}
              className={`rounded-lg px-3 py-1 text-xs font-semibold transition ${
                windowDays === d
                  ? "bg-accent text-white"
                  : "text-muted hover:text-ink"
              }`}
            >
              近 {d} 日
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {streakBadge("外資", streaks.foreign, sumForeign)}
        {streakBadge("投信", streaks.trust, sumTrust)}
        {streakBadge("自營商", streaks.dealer, sumDealer)}
        {streakBadge("三大法人合計", streaks.total, sumTotal)}
      </div>

      {/* Cumulative line chart */}
      <Card
        code="30"
        title={`三大法人近 ${windowDays} 日累計買賣超曲線 (張)`}
        subtitle="觀察外資與投信中長線建倉或撤退方向"
        conceptId="institutional"
        knowledgeCtx={knowledgeCtx}
      >
        {cumulative.length < 2 ? (
          <div className="py-12 text-center text-xs text-muted">
            尚無此標的三大法人資料
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-4 text-[11px] text-muted">
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 bg-[#7c8cf8]" />
                外資累計
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 bg-[#f59e0b]" />
                投信累計
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-0.5 w-3 bg-[#22c55e]" />
                自營商累計
              </span>
            </div>

            {(() => {
              const w = 680;
              const h = 200;
              const pad = { l: 54, r: 16, t: 16, b: 24 };
              const all = cumulative.flatMap((c) => [
                c.foreign,
                c.trust,
                c.dealer,
              ]);
              const minV = Math.min(...all, 0);
              const maxV = Math.max(...all, 1);
              const span = Math.max(maxV - minV, 1);
              const sx = (i: number) =>
                pad.l + (i / (cumulative.length - 1)) * (w - pad.l - pad.r);
              const sy = (v: number) =>
                pad.t + (1 - (v - minV) / span) * (h - pad.t - pad.b);

              const line = (key: "foreign" | "trust" | "dealer") =>
                cumulative
                  .map((c, i) => `${sx(i).toFixed(1)},${sy(c[key]).toFixed(1)}`)
                  .join(" ");

              return (
                <svg viewBox={`0 0 ${w} ${h}`} className="h-52 w-full">
                  <line
                    x1={pad.l}
                    x2={w - pad.r}
                    y1={sy(0)}
                    y2={sy(0)}
                    stroke="rgb(var(--border-line))"
                    strokeWidth="1"
                  />
                  {[minV, 0, maxV].map((v) => (
                    <text
                      key={v}
                      x={pad.l - 6}
                      y={sy(v)}
                      textAnchor="end"
                      dominantBaseline="middle"
                      className="fill-muted font-mono text-[9px]"
                    >
                      {Math.round(v).toLocaleString()}
                    </text>
                  ))}
                  <polyline
                    fill="none"
                    stroke="#7c8cf8"
                    strokeWidth="2.2"
                    points={line("foreign")}
                  />
                  <polyline
                    fill="none"
                    stroke="#f59e0b"
                    strokeWidth="2"
                    points={line("trust")}
                  />
                  <polyline
                    fill="none"
                    stroke="#22c55e"
                    strokeWidth="1.6"
                    points={line("dealer")}
                  />
                </svg>
              );
            })()}
          </div>
        )}
      </Card>

      {/* Daily Net Bar Chart + Full Table */}
      <Card
        code="31"
        title="三大法人每日買賣超明細 (張)"
        subtitle={`顯示近 ${sliced.length} 個交易日`}
        conceptId="institutional"
        knowledgeCtx={knowledgeCtx}
      >
        {sliced.length === 0 ? (
          <div className="py-10 text-center text-xs text-muted">
            尚無每日明細資料
          </div>
        ) : (
          <div className="max-h-96 overflow-auto">
            <table className="w-full text-right text-xs">
              <thead className="sticky top-0 bg-panel">
                <tr className="border-b border-line text-[11px] text-muted">
                  <th className="py-2 text-left font-medium">交易日期</th>
                  <th className="py-2 font-medium">外資 (張)</th>
                  <th className="py-2 font-medium">投信 (張)</th>
                  <th className="py-2 font-medium">自營商 (張)</th>
                  <th className="py-2 font-medium">三大合計 (張)</th>
                </tr>
              </thead>
              <tbody className="tabular font-mono">
                {[...sliced].reverse().map((f) => {
                  const cls = (v: number) =>
                    v > 0 ? "text-up" : v < 0 ? "text-down" : "text-muted";
                  return (
                    <tr
                      key={f.date}
                      className="border-b border-line/40 hover:bg-elevated/40"
                    >
                      <td className="py-1.5 text-left text-muted">{f.date}</td>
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
        )}
      </Card>
    </div>
  );
}
