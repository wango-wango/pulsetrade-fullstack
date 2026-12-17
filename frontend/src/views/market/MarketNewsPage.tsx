import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../api";
import { Badge, Button, Card } from "../../components/ui";
import { fmtTime } from "../../lib/format";
import { useStore } from "../../store/useStore";
import type {
  MarketNewsBriefingResponse,
  MarketNewsCategory,
  ProductFlowDirection,
} from "../../types";

const CATEGORY_TABS: { id: MarketNewsCategory; label: string }[] = [
  { id: "ALL", label: "全部" },
  { id: "INTL", label: "國際政經" },
  { id: "US", label: "美股焦點" },
  { id: "TW", label: "台股快訊" },
];

const directionMeta = (
  dir: ProductFlowDirection,
): { label: string; variant: "up" | "down" | "neutral" } => {
  switch (dir) {
    case "BULLISH":
      return { label: "▲ 資金利多", variant: "up" };
    case "BEARISH":
      return { label: "▼ 承壓警戒", variant: "down" };
    default:
      return { label: "● 中性觀察", variant: "neutral" };
  }
};

const categoryLabel = (cat: string): string => {
  switch (cat.toUpperCase()) {
    case "INTL":
      return "國際";
    case "US":
      return "美股";
    case "TW":
      return "台股";
    default:
      return cat;
  }
};

const fmtPublished = (iso: string): string => {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export const MarketNewsPage = () => {
  const selectStock = useStore((s) => s.select);
  const setActiveTab = useStore((s) => s.setActiveTab);

  const [briefing, setBriefing] = useState<MarketNewsBriefingResponse | null>(
    null,
  );
  const [category, setCategory] = useState<MarketNewsCategory>("ALL");
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBriefing = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const data = await api.marketNews("ALL", forceRefresh);
      setBriefing(data);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "無法載入最新國際新聞與流向分析",
      );
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadBriefing(false);
  }, [loadBriefing]);

  const filteredNews = useMemo(() => {
    const list = briefing?.news ?? [];
    const q = keyword.trim().toLowerCase();
    return list.filter((item) => {
      if (category !== "ALL" && item.category.toUpperCase() !== category) {
        return false;
      }
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.source.toLowerCase().includes(q)
      );
    });
  }, [briefing, category, keyword]);

  const handleJumpSymbol = (symbol: string) => {
    selectStock(symbol);
    setActiveTab("overview");
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-extrabold tracking-tight text-ink">
              全球最新消息與產品流向焦點
            </h1>
            {briefing?.generatedBy && (
              <Badge
                variant={briefing.generatedBy === "GEMINI" ? "accent" : "warn"}
              >
                {briefing.generatedBy === "GEMINI"
                  ? "✦ Gemini AI 分析"
                  : "⚙ 規則引擎摘要"}
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs text-muted">
            聚合鉅亨網 Anue 與國際財經新聞，自動解析目前資金與產品供應鏈流向 ·{" "}
            {briefing?.asOf ? `更新時間 ${fmtTime(briefing.asOf)}` : "載入中"}
          </p>
        </div>

        <Button
          variant="primary"
          size="sm"
          disabled={loading || refreshing}
          onClick={() => void loadBriefing(true)}
        >
          {refreshing ? "AI 分析更新中..." : "↻ 重新抓取與 AI 分析"}
        </Button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-down/40 bg-down/10 px-4 py-2.5 text-xs text-ink"
        >
          {error}
        </div>
      )}

      {/* Section 1: Daily Focus Headline & Takeaways */}
      <Card
        code="AI"
        title="今日全球焦點摘要"
        subtitle={
          briefing?.sourcesUsed?.length
            ? `資料來源：${briefing.sourcesUsed.slice(0, 5).join("、")}`
            : "即時彙整國際政經、美股與台股新聞"
        }
      >
        {loading && !briefing ? (
          <div className="py-6 text-center text-xs text-muted">
            正在抓取國際新聞並進行 AI 產品流向分析...
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-xl border border-accent/30 bg-accent/10 px-4 py-3 text-sm font-bold text-ink">
              📌 {briefing?.headline ?? "尚無摘要"}
            </div>
            {briefing?.keyTakeaways && briefing.keyTakeaways.length > 0 && (
              <ul className="grid grid-cols-1 gap-2 md:grid-cols-2">
                {briefing.keyTakeaways.map((point, idx) => (
                  <li
                    key={`${idx}-${point.slice(0, 16)}`}
                    className="flex items-start gap-2 rounded-xl border border-line/70 bg-elevated/50 px-3 py-2 text-xs leading-relaxed text-ink"
                  >
                    <span className="mt-0.5 font-mono text-[11px] font-bold text-accent">
                      0{idx + 1}
                    </span>
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </Card>

      {/* Section 2: Product & Supply-Chain Flow Radar */}
      <Card
        code="FLOW"
        title="產品與產業供應鏈流向雷達"
        subtitle="依最新國際時事推演受惠／承壓產品線，點擊代號可直接跳轉個股分析"
      >
        {!briefing || briefing.productFlows.length === 0 ? (
          <div className="py-6 text-center text-xs text-muted">
            {loading ? "分析產品流向中..." : "目前尚無產品流向主題"}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {briefing.productFlows.map((flow) => {
              const meta = directionMeta(flow.direction);
              return (
                <div
                  key={flow.theme}
                  className="flex flex-col justify-between gap-2.5 rounded-xl border border-line bg-elevated/55 p-3.5 transition hover:border-accent/40"
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <h3 className="text-sm font-bold text-ink">
                        {flow.theme}
                      </h3>
                      <Badge variant={meta.variant}>{meta.label}</Badge>
                    </div>
                    <p className="text-xs text-muted">
                      <span className="font-semibold text-ink">驅動時事：</span>
                      {flow.driver}
                    </p>
                    <p className="text-xs leading-relaxed text-ink/90">
                      <span className="font-semibold text-accent">
                        供應鏈影響：
                      </span>
                      {flow.supplyChainImpact}
                    </p>
                  </div>

                  {flow.relatedSymbols.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 border-t border-line/60 pt-2">
                      <span className="text-[10px] text-muted">關聯標的：</span>
                      {flow.relatedSymbols.map((sym) => (
                        <Button
                          key={sym}
                          variant="secondary"
                          size="xs"
                          onClick={() => handleJumpSymbol(sym)}
                        >
                          {sym} →
                        </Button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Section 3: Live Categorized News Feed */}
      <Card
        code="NEWS"
        title="即時國際與台美股新聞流"
        subtitle={`共 ${filteredNews.length} 則符合條件的新聞`}
        headerRight={
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              {CATEGORY_TABS.map((t) => (
                <Button
                  key={t.id}
                  variant="ghost"
                  size="xs"
                  active={category === t.id}
                  onClick={() => setCategory(t.id)}
                >
                  {t.label}
                </Button>
              ))}
            </div>
            <input
              type="search"
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="搜尋新聞關鍵字..."
              aria-label="搜尋新聞關鍵字"
              className="w-40 rounded-lg border border-line bg-elevated px-2.5 py-1 text-xs text-ink outline-none placeholder:text-muted focus:border-accent"
            />
          </div>
        }
      >
        {filteredNews.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted">
            {loading ? "載入新聞清單中..." : "查無符合條件的新聞"}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5 lg:grid-cols-2">
            {filteredNews.map((item) => (
              <a
                key={item.id}
                href={item.link}
                target="_blank"
                rel="noopener noreferrer"
                className="group flex flex-col justify-between gap-2 rounded-xl border border-line/80 bg-elevated/40 p-3.5 transition hover:border-accent/50 hover:bg-elevated/80"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="accent">
                        {categoryLabel(item.category)}
                      </Badge>
                      <span className="text-[11px] font-medium text-muted">
                        {item.source}
                      </span>
                    </div>
                    <span className="tabular font-mono text-[10px] text-muted">
                      {fmtPublished(item.publishedAt)}
                    </span>
                  </div>
                  <h3 className="text-xs font-bold leading-snug text-ink group-hover:text-accent">
                    {item.title}
                  </h3>
                  {item.summary && (
                    <p className="line-clamp-2 text-[11px] leading-relaxed text-muted">
                      {item.summary}
                    </p>
                  )}
                </div>
              </a>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
};
