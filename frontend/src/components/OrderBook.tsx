import { useEffect } from "react";
import { api } from "../lib/api";
import { fmtPrice } from "../lib/format";
import { useDepthStream } from "../hooks/useRealtime";
import { useStore } from "../store/useStore";
import type { DepthLevel } from "../types";

function Side({
  levels,
  max,
  color,
  bar,
  scale,
}: {
  levels: DepthLevel[];
  max: number;
  color: string;
  bar: string;
  scale: number;
}) {
  return (
    <>
      {levels.map((l, idx) => (
        <div
          key={`${l.price}-${idx}`}
          className="relative flex justify-between px-3 py-0.5 font-mono text-xs"
        >
          <div
            className={`absolute inset-y-0 right-0 ${bar}`}
            style={{ width: `${(l.size / max) * 100}%` }}
          />
          <span className={`tabular relative ${color}`}>
            {fmtPrice(l.price, scale)}
          </span>
          <span className="tabular relative">{l.size}</span>
        </div>
      ))}
    </>
  );
}

export function OrderBook() {
  const symbol = useStore((s) => s.selected);
  const depth = useStore((s) => s.depth);
  const scale = useStore(
    (s) => s.stocks.find((x) => x.symbol === symbol)?.priceScale ?? 2,
  );
  useDepthStream(symbol);

  // Initial snapshot until the first push arrives.
  useEffect(() => {
    let cancelled = false;
    api
      .depth(symbol)
      .then((d) => {
        if (!cancelled && useStore.getState().selected === symbol) {
          useStore.getState().setDepth(d);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [symbol]);

  const d = depth && depth.symbol === symbol ? depth : null;
  const bids = d?.bids ?? [];
  const asks = d?.asks ?? [];
  const max = Math.max(
    1,
    ...bids.map((l) => l.size),
    ...asks.map((l) => l.size),
  );
  const spread =
    bids.length && asks.length ? asks[0].price - bids[0].price : undefined;

  return (
    <section className="min-h-0 flex-1 overflow-y-auto bg-panel py-3">
      <h2 className="mb-2 px-3 text-xs font-medium tracking-wide text-muted">
        五檔報價 · {symbol}
      </h2>
      <div className="flex justify-between px-3 pb-1 text-[10px] text-muted">
        <span>價格</span>
        <span>張數 / 量</span>
      </div>
      {/* asks shown best-ask nearest the spread */}
      <Side
        levels={[...asks].reverse()}
        max={max}
        color="text-down"
        bar="bg-down/15"
        scale={scale}
      />
      <div className="tabular my-1 border-y border-line px-3 py-1 text-center text-xs text-muted">
        價差{" "}
        {spread === undefined ? "--" : fmtPrice(spread, Math.max(scale, 2))}
      </div>
      <Side
        levels={bids}
        max={max}
        color="text-up"
        bar="bg-up/15"
        scale={scale}
      />
      {!d && <div className="px-3 pt-2 text-xs text-muted">等待五檔報價…</div>}
    </section>
  );
}
