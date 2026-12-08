import { fmtCompact, fmtPrice } from "../lib/format";
import { useQuote, useStore } from "../store/useStore";

export function KeyMetrics() {
  const symbol = useStore((s) => s.selected);
  const scale = useStore(
    (s) => s.stocks.find((x) => x.symbol === symbol)?.priceScale ?? 2,
  );
  const q = useQuote(symbol);
  const spread = q && q.ask > 0 && q.bid > 0 ? q.ask - q.bid : undefined;
  const rows: [string, string][] = [
    [
      "委買",
      q?.bid ? `${fmtPrice(q.bid, scale)} × ${q.bidSize ?? "--"}` : "--",
    ],
    [
      "委賣",
      q?.ask ? `${fmtPrice(q.ask, scale)} × ${q.askSize ?? "--"}` : "--",
    ],
    [
      "價差",
      spread !== undefined ? fmtPrice(spread, Math.max(scale, 2)) : "--",
    ],
    ["最高", fmtPrice(q?.high, scale)],
    ["最低", fmtPrice(q?.low, scale)],
    ["開盤", fmtPrice(q?.open, scale)],
    ["昨收", fmtPrice(q?.prevClose, scale)],
    ["成交量", fmtCompact(q?.volume)],
    [
      "市值",
      q && q.marketCap ? `${fmtCompact(q.marketCap)} ${q.currency}` : "--",
    ],
  ];

  return (
    <section className="bg-panel p-3">
      <h2 className="mb-2 text-xs font-medium tracking-wide text-muted">
        即時數據 · {symbol}
      </h2>
      <dl className="space-y-1 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex justify-between">
            <dt className="text-muted">{k}</dt>
            <dd className="tabular font-mono">{v}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
