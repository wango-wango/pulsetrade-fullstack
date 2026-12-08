import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import {
  dirClass,
  fmtChange,
  fmtPct,
  fmtPrice,
  fmtTime,
} from "../../lib/format";
import { useStore } from "../../store/useStore";
import type {
  ColorMode,
  HeavyweightItem,
  HeavyweightsResponse,
} from "../../types";
import { Card } from "../../components/Card";
import { InfoBadge } from "../../components/InfoBadge";

type SubTab = "treemap" | "ranking" | "table";

interface TreemapRect {
  item: HeavyweightItem;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Squarified treemap layout (Bruls, Huizing, van Wijk) in 0..100 percentage space.
 */
function computeSquarifiedTreemap(items: HeavyweightItem[]): TreemapRect[] {
  if (items.length === 0) return [];

  const weighted = items
    .map((item) => ({
      item,
      weight: Math.max(0.3, Math.abs(item.contributionPoints)),
    }))
    .sort((a, b) => b.weight - a.weight);

  const totalWeight = weighted.reduce((sum, w) => sum + w.weight, 0);
  if (totalWeight <= 0) return [];

  const totalArea = 100 * 100;
  const areas = weighted.map((w) => ({
    item: w.item,
    area: (w.weight / totalWeight) * totalArea,
  }));

  const rects: TreemapRect[] = [];
  let x = 0;
  let y = 0;
  let width = 100;
  let height = 100;

  const worstRatio = (row: typeof areas, shortSide: number): number => {
    if (row.length === 0 || shortSide <= 0) return Infinity;
    const sum = row.reduce((acc, r) => acc + r.area, 0);
    const maxA = Math.max(...row.map((r) => r.area));
    const minA = Math.min(...row.map((r) => r.area));
    const s2 = shortSide * shortSide;
    return Math.max((s2 * maxA) / (sum * sum), (sum * sum) / (s2 * minA));
  };

  const layoutRow = (row: typeof areas) => {
    const sum = row.reduce((acc, r) => acc + r.area, 0);
    if (width >= height) {
      const colW = height > 0 ? sum / height : 0;
      let curY = y;
      for (const r of row) {
        const rh = colW > 0 ? r.area / colW : 0;
        rects.push({ item: r.item, x, y: curY, w: colW, h: rh });
        curY += rh;
      }
      x += colW;
      width = Math.max(0, width - colW);
    } else {
      const rowH = width > 0 ? sum / width : 0;
      let curX = x;
      for (const r of row) {
        const rw = rowH > 0 ? r.area / rowH : 0;
        rects.push({ item: r.item, x: curX, y, w: rw, h: rowH });
        curX += rw;
      }
      y += rowH;
      height = Math.max(0, height - rowH);
    }
  };

  let row: typeof areas = [];
  for (const node of areas) {
    const shortSide = Math.min(width, height);
    if (row.length === 0) {
      row.push(node);
      continue;
    }
    const curWorst = worstRatio(row, shortSide);
    const nextWorst = worstRatio([...row, node], shortSide);
    if (nextWorst <= curWorst) {
      row.push(node);
    } else {
      layoutRow(row);
      row = [node];
    }
  }
  if (row.length > 0) {
    layoutRow(row);
  }

  return rects;
}

function heatColor(pct: number, colorMode: ColorMode): string {
  if (Math.abs(pct) < 0.05) {
    return "rgba(71, 85, 105, 0.72)";
  }
  const intensity = Math.min(1, Math.abs(pct) / 5);
  const alpha = 0.34 + intensity * 0.58;
  const isUp = pct > 0;
  const isRed = colorMode === "tw" ? isUp : !isUp;
  if (isRed) {
    const r = Math.round(185 + intensity * 55);
    const g = Math.round(52 - intensity * 24);
    const b = Math.round(58 - intensity * 24);
    return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
  }
  const r = Math.round(28 - intensity * 12);
  const g = Math.round(140 + intensity * 50);
  const b = Math.round(82 - intensity * 20);
  return `rgba(${r}, ${g}, ${b}, ${alpha.toFixed(2)})`;
}

export function HeavyweightsPage() {
  const colorMode = useStore((s) => s.colorMode);
  const select = useStore((s) => s.select);
  const setActiveTab = useStore((s) => s.setActiveTab);

  const [data, setData] = useState<HeavyweightsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<SubTab>("treemap");
  const [hovered, setHovered] = useState<HeavyweightItem | null>(null);

  const fetchData = useCallback(() => {
    setLoading(true);
    setErr(null);
    api
      .heavyweights()
      .then((res) => setData(res))
      .catch((e: unknown) =>
        setErr(e instanceof Error ? e.message : "無法載入權值股資料"),
      )
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const items = data?.items ?? [];

  const treemapRects = useMemo(() => computeSquarifiedTreemap(items), [items]);

  const topPullers = useMemo(
    () =>
      [...items]
        .filter((i) => i.contributionPoints > 0)
        .sort((a, b) => b.contributionPoints - a.contributionPoints)
        .slice(0, 10),
    [items],
  );

  const topDraggers = useMemo(
    () =>
      [...items]
        .filter((i) => i.contributionPoints < 0)
        .sort((a, b) => a.contributionPoints - b.contributionPoints)
        .slice(0, 10),
    [items],
  );

  const maxAbsContribution = useMemo(() => {
    const all = [...topPullers, ...topDraggers].map((i) =>
      Math.abs(i.contributionPoints),
    );
    return Math.max(...all, 1);
  }, [topPullers, topDraggers]);

  const handleSelectStock = (symbol: string) => {
    select(symbol);
    setActiveTab("live");
  };

  return (
    <div className="space-y-4">
      {/* Header & Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-lg font-extrabold tracking-tight text-ink">
            權值股即時監控
          </h1>
          <InfoBadge conceptId="radar" label="權值股貢獻說明" />
          {data?.timestamp && (
            <span className="rounded-lg bg-elevated px-2 py-0.5 font-mono text-[11px] text-muted">
              更新 {fmtTime(data.timestamp)}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={fetchData}
          disabled={loading}
          className="rounded-xl border border-line bg-elevated px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent hover:text-accent disabled:opacity-50"
        >
          {loading ? "載入中…" : "↻ 重新整理"}
        </button>
      </div>

      {err && (
        <div className="rounded-xl border border-down/40 bg-down/10 px-4 py-3 text-xs text-down">
          {err}
        </div>
      )}

      {/* Top Summary Ribbon */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="card-surface flex items-center justify-between p-4">
          <div>
            <div className="text-[11px] font-medium text-muted">加權指數</div>
            <div className="tabular mt-1 font-mono text-2xl font-bold text-ink">
              {data ? fmtPrice(data.indexPrice, 2) : "--"}
            </div>
          </div>
          <div className="text-right">
            <div
              className={`tabular font-mono text-sm font-bold ${dirClass(data?.indexChange)}`}
            >
              {data ? fmtChange(data.indexChange, 2) : "--"}
            </div>
            <div
              className={`tabular mt-0.5 font-mono text-xs ${dirClass(data?.indexChangePercent)}`}
            >
              {data ? fmtPct(data.indexChangePercent) : "--"}
            </div>
          </div>
        </div>

        <div className="card-surface flex items-center justify-between p-4">
          <div>
            <div className="text-[11px] font-medium text-muted">
              十大權值合計貢獻點數
            </div>
            <div
              className={`tabular mt-1 font-mono text-2xl font-bold ${dirClass(data?.totalContribution)}`}
            >
              {data
                ? `${data.totalContribution >= 0 ? "+" : ""}${data.totalContribution.toFixed(2)} 點`
                : "--"}
            </div>
          </div>
          <span className="rounded-xl bg-accent/15 px-2.5 py-1 text-[11px] font-semibold text-accent">
            影響大盤核心
          </span>
        </div>

        <div className="card-surface flex items-center justify-between p-4">
          <div>
            <div className="text-[11px] font-medium text-muted">
              紅 / 綠 / 平家數
            </div>
            <div className="mt-1.5 flex items-center gap-3 font-mono text-sm font-bold">
              <span className="rounded-lg bg-up/15 px-2.5 py-0.5 text-up">
                漲 {data?.upCount ?? 0}
              </span>
              <span className="rounded-lg bg-down/15 px-2.5 py-0.5 text-down">
                跌 {data?.downCount ?? 0}
              </span>
              <span className="rounded-lg bg-elevated px-2.5 py-0.5 text-muted">
                平 {data?.flatCount ?? 0}
              </span>
            </div>
          </div>
          <div className="text-right text-[11px] text-muted">
            共 {items.length} 檔成分
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-panel p-1.5">
        {(
          [
            { id: "treemap", label: "板塊矩形樹狀圖 (Treemap)" },
            { id: "ranking", label: "雙向貢獻排行（拉抬 vs 壓盤）" },
            { id: "table", label: "權重成分股完整清單" },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              subTab === t.id
                ? "bg-accent text-white shadow-sm"
                : "text-muted hover:bg-elevated hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Sub-tab 1: Squarified Treemap */}
      {subTab === "treemap" && (
        <Card
          code="W1"
          title="板塊矩形樹狀圖 (Squarified Treemap)"
          subtitle="面積依點數貢獻絕對值比例分配，色階依漲跌幅（-5% ~ +5%）；點擊任意色塊前往即時看盤"
          conceptId="radar"
          headerRight={
            <div className="flex items-center gap-1.5 text-[10px] text-muted">
              <span>-5%</span>
              <div className="flex h-2.5 w-28 overflow-hidden rounded-full">
                {[-5, -2.5, 0, 2.5, 5].map((v) => (
                  <div
                    key={v}
                    className="flex-1"
                    style={{ backgroundColor: heatColor(v, colorMode) }}
                  />
                ))}
              </div>
              <span>+5%</span>
            </div>
          }
        >
          {/* Hover detail banner */}
          <div className="mb-3 flex min-h-[38px] flex-wrap items-center justify-between gap-2 rounded-xl border border-line/70 bg-elevated/70 px-3 py-1.5 text-xs">
            {hovered ? (
              <>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="font-mono font-bold text-ink">
                    {hovered.symbol}
                  </span>
                  <span className="font-semibold text-ink">{hovered.name}</span>
                  <span className="rounded bg-panel px-1.5 py-0.5 text-[10px] text-muted">
                    {hovered.sector}
                  </span>
                  <span className="text-muted">
                    權重{" "}
                    <span className="font-mono text-ink">
                      {hovered.weightPercent.toFixed(2)}%
                    </span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-3 font-mono">
                  <span className="text-ink">
                    現價 {fmtPrice(hovered.price, 2)}
                  </span>
                  <span className={`font-bold ${dirClass(hovered.change)}`}>
                    {fmtPct(hovered.changePercent)}
                  </span>
                  <span className="text-muted">
                    成交值 {hovered.turnoverBillion.toFixed(1)} 億
                  </span>
                  <span
                    className={`font-bold ${dirClass(hovered.contributionPoints)}`}
                  >
                    貢獻 {hovered.contributionPoints >= 0 ? "+" : ""}
                    {hovered.contributionPoints.toFixed(2)} 點
                  </span>
                </div>
              </>
            ) : (
              <span className="text-muted">
                將滑鼠移至下方任一權值股方塊檢視完整資訊，或點擊直接進入個股即時看盤
              </span>
            )}
          </div>

          {loading && items.length === 0 ? (
            <div className="flex h-[460px] items-center justify-center text-xs text-muted">
              載入權值股矩形樹狀圖中…
            </div>
          ) : treemapRects.length === 0 ? (
            <div className="flex h-[460px] items-center justify-center text-xs text-muted">
              尚無權值股資料
            </div>
          ) : (
            <div className="relative h-[480px] w-full overflow-hidden rounded-xl border border-line bg-bg/70">
              {treemapRects.map(({ item, x, y, w, h }) => {
                const isLarge = w > 18 && h > 20;
                const isTiny = w < 9 || h < 11;
                return (
                  <button
                    key={item.symbol}
                    type="button"
                    onMouseEnter={() => setHovered(item)}
                    onFocus={() => setHovered(item)}
                    onClick={() => handleSelectStock(item.symbol)}
                    style={{
                      left: `${x}%`,
                      top: `${y}%`,
                      width: `${w}%`,
                      height: `${h}%`,
                      backgroundColor: heatColor(item.changePercent, colorMode),
                    }}
                    className="group absolute flex flex-col items-center justify-center overflow-hidden border border-bg/80 p-1 text-center text-white transition hover:z-10 hover:ring-2 hover:ring-white/80"
                  >
                    <div
                      className={`truncate font-bold leading-tight drop-shadow-sm ${
                        isLarge ? "text-sm" : isTiny ? "text-[10px]" : "text-xs"
                      }`}
                    >
                      {item.symbol.replace(".TW", "")} {item.name}
                    </div>
                    {!isTiny && (
                      <>
                        <div
                          className={`tabular mt-0.5 font-mono font-semibold drop-shadow-sm ${
                            isLarge ? "text-sm" : "text-[11px]"
                          }`}
                        >
                          {fmtPct(item.changePercent)}
                        </div>
                        <div className="tabular font-mono text-[10px] text-white/90 drop-shadow-sm">
                          {item.contributionPoints >= 0 ? "+" : ""}
                          {item.contributionPoints.toFixed(2)} 點
                        </div>
                      </>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </Card>
      )}

      {/* Sub-tab 2: Bidirectional Contribution Ranking */}
      {subTab === "ranking" && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <Card
            code="W2"
            title="Top 10 拉抬權值（正貢獻）"
            subtitle="對加權指數點數正貢獻前十名"
            conceptId="radar"
          >
            {topPullers.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted">
                目前無正貢獻權值股
              </div>
            ) : (
              <div className="space-y-2.5">
                {topPullers.map((item) => {
                  const pctWidth = Math.max(
                    6,
                    (Math.abs(item.contributionPoints) / maxAbsContribution) *
                      100,
                  );
                  return (
                    <button
                      key={item.symbol}
                      type="button"
                      onClick={() => handleSelectStock(item.symbol)}
                      className="block w-full rounded-xl border border-line/60 bg-elevated/50 p-2.5 text-left transition hover:border-accent"
                    >
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-ink">
                            {item.symbol}
                          </span>
                          <span className="font-medium text-ink">
                            {item.name}
                          </span>
                          <span className="text-[10px] text-muted">
                            {item.sector}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 font-mono">
                          <span className="text-up">
                            {fmtPct(item.changePercent)}
                          </span>
                          <span className="font-bold text-up">
                            +{item.contributionPoints.toFixed(2)} 點
                          </span>
                        </div>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-panel">
                        <div
                          className="h-full rounded-full bg-up"
                          style={{ width: `${pctWidth}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>

          <Card
            code="W3"
            title="Top 10 壓盤權值（負貢獻）"
            subtitle="對加權指數點數負貢獻前十名"
            conceptId="radar"
          >
            {topDraggers.length === 0 ? (
              <div className="py-10 text-center text-xs text-muted">
                目前無負貢獻權值股
              </div>
            ) : (
              <div className="space-y-2.5">
                {topDraggers.map((item) => {
                  const pctWidth = Math.max(
                    6,
                    (Math.abs(item.contributionPoints) / maxAbsContribution) *
                      100,
                  );
                  return (
                    <button
                      key={item.symbol}
                      type="button"
                      onClick={() => handleSelectStock(item.symbol)}
                      className="block w-full rounded-xl border border-line/60 bg-elevated/50 p-2.5 text-left transition hover:border-accent"
                    >
                      <div className="mb-1 flex items-center justify-between text-xs">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-bold text-ink">
                            {item.symbol}
                          </span>
                          <span className="font-medium text-ink">
                            {item.name}
                          </span>
                          <span className="text-[10px] text-muted">
                            {item.sector}
                          </span>
                        </div>
                        <div className="flex items-center gap-2.5 font-mono">
                          <span className="text-down">
                            {fmtPct(item.changePercent)}
                          </span>
                          <span className="font-bold text-down">
                            {item.contributionPoints.toFixed(2)} 點
                          </span>
                        </div>
                      </div>
                      <div className="h-2 w-full overflow-hidden rounded-full bg-panel">
                        <div
                          className="h-full rounded-full bg-down"
                          style={{ width: `${pctWidth}%` }}
                        />
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* Sub-tab 3: Full Constituent Table */}
      {subTab === "table" && (
        <Card
          code="W4"
          title="權重成分股完整清單"
          subtitle="依大盤權重與即時點數貢獻排序，點擊任一列進入即時看盤"
          conceptId="radar"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead>
                <tr className="border-b border-line text-[11px] text-muted">
                  <th className="py-2 text-left font-medium">代號 / 名稱</th>
                  <th className="py-2 text-left font-medium">產業</th>
                  <th className="py-2 font-medium">權重 %</th>
                  <th className="py-2 font-medium">現價</th>
                  <th className="py-2 font-medium">漲跌</th>
                  <th className="py-2 font-medium">漲跌幅</th>
                  <th className="py-2 font-medium">成交值 (億)</th>
                  <th className="py-2 font-medium">貢獻點數</th>
                </tr>
              </thead>
              <tbody className="tabular font-mono">
                {items.map((item) => (
                  <tr
                    key={item.symbol}
                    onClick={() => handleSelectStock(item.symbol)}
                    className="cursor-pointer border-b border-line/50 transition hover:bg-elevated/70"
                  >
                    <td className="py-2 text-left font-sans">
                      <span className="font-mono font-bold text-ink">
                        {item.symbol}
                      </span>{" "}
                      <span className="text-muted">{item.name}</span>
                    </td>
                    <td className="py-2 text-left font-sans text-muted">
                      {item.sector}
                    </td>
                    <td className="py-2 text-ink">
                      {item.weightPercent.toFixed(2)}%
                    </td>
                    <td className="py-2 font-semibold text-ink">
                      {fmtPrice(item.price, 2)}
                    </td>
                    <td className={`py-2 ${dirClass(item.change)}`}>
                      {fmtChange(item.change, 2)}
                    </td>
                    <td className={`py-2 ${dirClass(item.changePercent)}`}>
                      {fmtPct(item.changePercent)}
                    </td>
                    <td className="py-2 text-muted">
                      {item.turnoverBillion.toFixed(1)}
                    </td>
                    <td
                      className={`py-2 font-bold ${dirClass(item.contributionPoints)}`}
                    >
                      {item.contributionPoints >= 0 ? "+" : ""}
                      {item.contributionPoints.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
