import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import { dirClass, fmtPct, fmtPrice, fmtTime } from "../../lib/format";
import { useStore } from "../../store/useStore";
import type {
  ColorMode,
  SectorFlowItem,
  SectorFlowsResponse,
  SectorQuadrant,
} from "../../types";
import { Card } from "../../components/Card";
import { InfoBadge } from "../../components/InfoBadge";

interface QuadrantMeta {
  id: SectorQuadrant;
  title: string;
  cornerLabel: string;
  desc: string;
}

const QUADRANTS: QuadrantMeta[] = [
  {
    id: "SURGE",
    title: "加速流入",
    cornerLabel: "漲潮 加速流入",
    desc: "資金淨流入且動能持續擴大",
  },
  {
    id: "ROTATE",
    title: "流入放緩",
    cornerLabel: "輪動 流入但放緩",
    desc: "仍處淨流入，但短線買盤力道收斂",
  },
  {
    id: "WATCH",
    title: "流出放緩",
    cornerLabel: "觀望 流出但放緩",
    desc: "資金仍淨流出，但賣壓開始減緩",
  },
  {
    id: "EBB",
    title: "加速流出",
    cornerLabel: "退潮 加速流出",
    desc: "資金淨流出且賣壓持續擴大",
  },
];

function quadrantColors(
  quadrant: SectorQuadrant,
  colorMode: ColorMode,
): { fill: string; stroke: string; badgeCls: string } {
  const upHex = colorMode === "tw" ? "#f05252" : "#22c55e";
  const downHex = colorMode === "tw" ? "#22c55e" : "#ef4444";
  switch (quadrant) {
    case "SURGE":
      return {
        fill: upHex,
        stroke: upHex,
        badgeCls: "bg-up/15 text-up border-up/30",
      };
    case "ROTATE":
      return {
        fill: "#f59e0b",
        stroke: "#fbbf24",
        badgeCls: "bg-amber-500/15 text-amber-400 border-amber-400/30",
      };
    case "WATCH":
      return {
        fill: "#7c8cf8",
        stroke: "#a5b4fc",
        badgeCls: "bg-accent/15 text-accent border-accent/30",
      };
    case "EBB":
      return {
        fill: downHex,
        stroke: downHex,
        badgeCls: "bg-down/15 text-down border-down/30",
      };
  }
}

export function SectorFlowsPage() {
  const colorMode = useStore((s) => s.colorMode);
  const select = useStore((s) => s.select);
  const setActiveTab = useStore((s) => s.setActiveTab);

  const [data, setData] = useState<SectorFlowsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [selectedSectorName, setSelectedSectorName] = useState<string | null>(
    null,
  );
  const [quadrantFilter, setQuadrantFilter] = useState<SectorQuadrant | null>(
    null,
  );
  const [zoom, setZoom] = useState(1);

  const fetchData = useCallback(() => {
    setLoading(true);
    setErr(null);
    api
      .sectorFlows()
      .then((res) => {
        setData(res);
        setSelectedSectorName((prev) => {
          if (prev && res.sectors.some((s) => s.sector === prev)) return prev;
          return res.sectors[0]?.sector ?? null;
        });
      })
      .catch((e: unknown) =>
        setErr(e instanceof Error ? e.message : "無法載入資金流向資料"),
      )
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const sectors = data?.sectors ?? [];

  const visibleSectors = useMemo(
    () =>
      quadrantFilter
        ? sectors.filter((s) => s.quadrant === quadrantFilter)
        : sectors,
    [sectors, quadrantFilter],
  );

  const quadrantStats = useMemo(() => {
    const map: Record<SectorQuadrant, { count: number; totalFlow: number }> = {
      SURGE: { count: 0, totalFlow: 0 },
      ROTATE: { count: 0, totalFlow: 0 },
      WATCH: { count: 0, totalFlow: 0 },
      EBB: { count: 0, totalFlow: 0 },
    };
    for (const s of sectors) {
      map[s.quadrant].count += 1;
      map[s.quadrant].totalFlow += s.netFlowBillion;
    }
    return map;
  }, [sectors]);

  const selectedSector: SectorFlowItem | null = useMemo(
    () =>
      sectors.find((s) => s.sector === selectedSectorName) ??
      visibleSectors[0] ??
      null,
    [sectors, visibleSectors, selectedSectorName],
  );

  // SVG coordinate system
  const svgW = 800;
  const svgH = 480;
  const pad = { l: 56, r: 44, t: 40, b: 44 };
  const plotW = svgW - pad.l - pad.r;
  const plotH = svgH - pad.t - pad.b;
  const cx = pad.l + plotW / 2;
  const cy = pad.t + plotH / 2;

  const { maxAbsX, maxAbsY, maxAbsFlow } = useMemo(() => {
    let mx = 1;
    let my = 1;
    let mf = 1;
    for (const s of sectors) {
      mx = Math.max(mx, Math.abs(s.netFlowBillion));
      my = Math.max(my, Math.abs(s.momentumBillion));
      mf = Math.max(mf, Math.abs(s.netFlowBillion));
    }
    return { maxAbsX: mx * 1.25, maxAbsY: my * 1.25, maxAbsFlow: mf };
  }, [sectors]);

  const toX = (val: number) => cx + (val / (maxAbsX / zoom)) * (plotW / 2);
  const toY = (val: number) => cy - (val / (maxAbsY / zoom)) * (plotH / 2);
  const toR = (flow: number) =>
    18 + (Math.sqrt(Math.abs(flow)) / Math.sqrt(maxAbsFlow)) * 26;

  const handleResetView = () => {
    setZoom(1);
    setQuadrantFilter(null);
  };

  const handleSelectStock = (symbol: string) => {
    select(symbol);
    setActiveTab("live");
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-lg font-extrabold tracking-tight text-ink">
            資金流向輪動
          </h1>
          <InfoBadge conceptId="institutional" label="資金流向四象限說明" />
          {data?.tradeDate && (
            <span className="rounded-lg bg-elevated px-2 py-0.5 font-mono text-[11px] text-muted">
              交易日 {data.tradeDate} · 更新 {fmtTime(data.timestamp)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              setZoom((z) => Math.min(2.2, +(z + 0.25).toFixed(2)))
            }
            className="rounded-xl border border-line bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
          >
            + 放大
          </button>
          <button
            type="button"
            onClick={() =>
              setZoom((z) => Math.max(0.6, +(z - 0.25).toFixed(2)))
            }
            className="rounded-xl border border-line bg-elevated px-2.5 py-1.5 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
          >
            - 縮小
          </button>
          <button
            type="button"
            onClick={handleResetView}
            className="rounded-xl border border-line bg-elevated px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent hover:text-accent"
          >
            ↺ 重置視角
          </button>
          <button
            type="button"
            onClick={fetchData}
            disabled={loading}
            className="rounded-xl border border-line bg-elevated px-3 py-1.5 text-xs font-medium text-ink transition hover:border-accent hover:text-accent disabled:opacity-50"
          >
            {loading ? "載入中…" : "↻ 重新整理"}
          </button>
        </div>
      </div>

      {err && (
        <div className="rounded-xl border border-down/40 bg-down/10 px-4 py-3 text-xs text-down">
          {err}
        </div>
      )}

      {/* Top 4 Quadrant Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {QUADRANTS.map((q) => {
          const stat = quadrantStats[q.id];
          const colors = quadrantColors(q.id, colorMode);
          const isActive = quadrantFilter === q.id;
          return (
            <button
              key={q.id}
              type="button"
              onClick={() =>
                setQuadrantFilter((prev) => (prev === q.id ? null : q.id))
              }
              className={`card-surface flex flex-col justify-between p-3.5 text-left transition ${
                isActive
                  ? "ring-2 ring-accent"
                  : "hover:border-accent/60 hover:bg-elevated/40"
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`rounded-lg border px-2 py-0.5 text-[11px] font-bold ${colors.badgeCls}`}
                >
                  {q.title}
                </span>
                <span className="tabular font-mono text-xl font-extrabold text-ink">
                  {stat.count}
                  <span className="ml-0.5 text-xs font-normal text-muted">
                    類股
                  </span>
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px]">
                <span className="text-muted">{q.desc}</span>
                <span
                  className={`tabular shrink-0 font-mono font-semibold ${dirClass(stat.totalFlow)}`}
                >
                  {stat.totalFlow >= 0 ? "+" : ""}
                  {stat.totalFlow.toFixed(1)}億
                </span>
              </div>
            </button>
          );
        })}
      </div>

      {/* Main Content: 4-Quadrant Bubble Chart + Selected Sector Top Stocks */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        <Card
          code="F1"
          title="類股資金四象限輪動圖"
          subtitle="泡泡大小代表淨流向金額絕對值（億元），點擊泡泡檢視該類股指標成分股"
          conceptId="institutional"
          className="xl:col-span-8"
        >
          {loading && sectors.length === 0 ? (
            <div className="flex h-[460px] items-center justify-center text-xs text-muted">
              載入類股資金流向圖中…
            </div>
          ) : sectors.length === 0 ? (
            <div className="flex h-[460px] items-center justify-center text-xs text-muted">
              尚無資金流向資料
            </div>
          ) : (
            <div className="w-full overflow-hidden rounded-xl border border-line/70 bg-bg/60">
              <svg
                viewBox={`0 0 ${svgW} ${svgH}`}
                className="h-[460px] w-full select-none"
                role="img"
                aria-label="資金流向四象限氣泡圖"
              >
                <defs>
                  <filter
                    id="bubble-glow"
                    x="-40%"
                    y="-40%"
                    width="180%"
                    height="180%"
                  >
                    <feGaussianBlur stdDeviation="4" result="blur" />
                    <feMerge>
                      <feMergeNode in="blur" />
                      <feMergeNode in="SourceGraphic" />
                    </feMerge>
                  </filter>
                  <clipPath id="plot-clip">
                    <rect x={pad.l} y={pad.t} width={plotW} height={plotH} />
                  </clipPath>
                </defs>

                {/* Subtle quadrant background tints */}
                <rect
                  x={cx}
                  y={pad.t}
                  width={plotW / 2}
                  height={plotH / 2}
                  fill={colorMode === "tw" ? "#f05252" : "#22c55e"}
                  fillOpacity="0.06"
                />
                <rect
                  x={cx}
                  y={cy}
                  width={plotW / 2}
                  height={plotH / 2}
                  fill="#f59e0b"
                  fillOpacity="0.04"
                />
                <rect
                  x={pad.l}
                  y={pad.t}
                  width={plotW / 2}
                  height={plotH / 2}
                  fill="#7c8cf8"
                  fillOpacity="0.05"
                />
                <rect
                  x={pad.l}
                  y={cy}
                  width={plotW / 2}
                  height={plotH / 2}
                  fill={colorMode === "tw" ? "#22c55e" : "#ef4444"}
                  fillOpacity="0.06"
                />

                {/* Grid lines */}
                {[-0.5, 0.5].map((f) => (
                  <g key={f}>
                    <line
                      x1={cx + f * (plotW / 2)}
                      x2={cx + f * (plotW / 2)}
                      y1={pad.t}
                      y2={pad.t + plotH}
                      stroke="rgb(var(--border-line))"
                      strokeDasharray="3 4"
                      strokeOpacity="0.6"
                    />
                    <line
                      x1={pad.l}
                      x2={pad.l + plotW}
                      y1={cy + f * (plotH / 2)}
                      y2={cy + f * (plotH / 2)}
                      stroke="rgb(var(--border-line))"
                      strokeDasharray="3 4"
                      strokeOpacity="0.6"
                    />
                  </g>
                ))}

                {/* Center X and Y axes */}
                <line
                  x1={pad.l}
                  x2={pad.l + plotW}
                  y1={cy}
                  y2={cy}
                  stroke="rgb(var(--muted))"
                  strokeOpacity="0.55"
                  strokeWidth="1.5"
                />
                <line
                  x1={cx}
                  x2={cx}
                  y1={pad.t}
                  y2={pad.t + plotH}
                  stroke="rgb(var(--muted))"
                  strokeOpacity="0.55"
                  strokeWidth="1.5"
                />

                {/* Quadrant corner labels */}
                <text
                  x={pad.l + plotW - 10}
                  y={pad.t + 20}
                  textAnchor="end"
                  className="fill-up text-[11px] font-bold"
                >
                  漲潮 加速流入
                </text>
                <text
                  x={pad.l + plotW - 10}
                  y={pad.t + plotH - 12}
                  textAnchor="end"
                  className="fill-amber-400 text-[11px] font-bold"
                >
                  輪動 流入但放緩
                </text>
                <text
                  x={pad.l + 10}
                  y={pad.t + 20}
                  textAnchor="start"
                  className="fill-accent text-[11px] font-bold"
                >
                  觀望 流出但放緩
                </text>
                <text
                  x={pad.l + 10}
                  y={pad.t + plotH - 12}
                  textAnchor="start"
                  className="fill-down text-[11px] font-bold"
                >
                  退潮 加速流出
                </text>

                {/* Axis labels */}
                <text
                  x={cx}
                  y={pad.t - 12}
                  textAnchor="middle"
                  className="fill-muted text-[11px] font-semibold"
                >
                  ↑ 比平常更偏買
                </text>
                <text
                  x={cx}
                  y={svgH - 12}
                  textAnchor="middle"
                  className="fill-muted text-[11px] font-semibold"
                >
                  ← 資金流出(億) ｜ 資金流入(億) →
                </text>

                {/* Bubbles */}
                <g clipPath="url(#plot-clip)">
                  {visibleSectors.map((s) => {
                    const bx = Math.min(
                      pad.l + plotW - 24,
                      Math.max(pad.l + 24, toX(s.netFlowBillion)),
                    );
                    const by = Math.min(
                      pad.t + plotH - 24,
                      Math.max(pad.t + 24, toY(s.momentumBillion)),
                    );
                    const r = toR(s.netFlowBillion);
                    const colors = quadrantColors(s.quadrant, colorMode);
                    const isSelected = selectedSector?.sector === s.sector;
                    return (
                      <g
                        key={s.sector}
                        onClick={() => setSelectedSectorName(s.sector)}
                        className="cursor-pointer"
                        role="button"
                        tabIndex={0}
                        aria-label={`${s.sector} ${s.netFlowBillion >= 0 ? "+" : ""}${s.netFlowBillion.toFixed(1)}億`}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            setSelectedSectorName(s.sector);
                          }
                        }}
                      >
                        <circle
                          cx={bx}
                          cy={by}
                          r={isSelected ? r + 3 : r}
                          fill={colors.fill}
                          fillOpacity={isSelected ? 0.45 : 0.28}
                          stroke={isSelected ? "#ffffff" : colors.stroke}
                          strokeWidth={isSelected ? 2.5 : 1.5}
                          filter="url(#bubble-glow)"
                        />
                        <text
                          x={bx}
                          y={by - 3}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          className="pointer-events-none fill-white text-[11px] font-bold"
                        >
                          {s.sector}
                        </text>
                        <text
                          x={bx}
                          y={by + 11}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          className="pointer-events-none fill-white/90 font-mono text-[10px]"
                        >
                          {s.netFlowBillion >= 0 ? "+" : ""}
                          {s.netFlowBillion.toFixed(1)}億
                        </text>
                      </g>
                    );
                  })}
                </g>
              </svg>
            </div>
          )}
        </Card>

        {/* Selected Sector Constituent Top Stocks */}
        <Card
          code="F2"
          title={
            selectedSector
              ? `${selectedSector.sector} · 代表個股資金動向`
              : "類股代表個股"
          }
          subtitle={
            selectedSector
              ? `${selectedSector.category} · 平均漲跌 ${fmtPct(selectedSector.avgChangePercent)} · 漲 ${selectedSector.upCount} / 跌 ${selectedSector.downCount}`
              : "點擊左側氣泡檢視類股成分"
          }
          conceptId="institutional"
          className="xl:col-span-4"
        >
          {!selectedSector ? (
            <div className="py-12 text-center text-xs text-muted">
              請點選任一類股氣泡
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div className="rounded-xl bg-elevated p-2.5">
                  <div className="text-[11px] text-muted">類股淨流向</div>
                  <div
                    className={`tabular mt-0.5 font-mono text-base font-bold ${dirClass(selectedSector.netFlowBillion)}`}
                  >
                    {selectedSector.netFlowBillion >= 0 ? "+" : ""}
                    {selectedSector.netFlowBillion.toFixed(2)} 億
                  </div>
                </div>
                <div className="rounded-xl bg-elevated p-2.5">
                  <div className="text-[11px] text-muted">動能變化</div>
                  <div
                    className={`tabular mt-0.5 font-mono text-base font-bold ${dirClass(selectedSector.momentumBillion)}`}
                  >
                    {selectedSector.momentumBillion >= 0 ? "+" : ""}
                    {selectedSector.momentumBillion.toFixed(2)} 億
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-semibold text-muted">
                  指標成分股（點擊進入即時看盤）
                </div>
                {selectedSector.topStocks.length === 0 ? (
                  <div className="py-6 text-center text-xs text-muted">
                    無成分股明細
                  </div>
                ) : (
                  selectedSector.topStocks.map((st) => (
                    <button
                      key={st.symbol}
                      type="button"
                      onClick={() => handleSelectStock(st.symbol)}
                      className="flex w-full items-center justify-between rounded-xl border border-line/60 bg-elevated/60 px-3 py-2 text-left text-xs transition hover:border-accent"
                    >
                      <div>
                        <div className="font-mono font-bold text-ink">
                          {st.symbol}
                        </div>
                        <div className="text-[11px] text-muted">{st.name}</div>
                      </div>
                      <div className="text-right font-mono">
                        <div className="font-semibold text-ink">
                          {fmtPrice(st.price, 2)}
                        </div>
                        <div className="flex items-center justify-end gap-2 text-[11px]">
                          <span className={dirClass(st.changePercent)}>
                            {fmtPct(st.changePercent)}
                          </span>
                          <span
                            className={`font-semibold ${dirClass(st.flowBillion)}`}
                          >
                            {st.flowBillion >= 0 ? "+" : ""}
                            {st.flowBillion.toFixed(1)}億
                          </span>
                        </div>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
