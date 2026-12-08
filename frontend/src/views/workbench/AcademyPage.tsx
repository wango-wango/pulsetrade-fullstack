import { useMemo, useState } from "react";
import {
  KNOWLEDGE_LIST,
  type KnowledgeCategory,
  type KnowledgeEntry,
} from "../../lib/knowledge";
import { useStore } from "../../store/useStore";

const CATEGORIES: ("全部" | KnowledgeCategory)[] = [
  "全部",
  "技術面",
  "籌碼面",
  "基本面",
  "估值與風險",
];

export function AcademyPage() {
  const select = useStore((s) => s.select);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const setLearnMode = useStore((s) => s.setLearnMode);
  const learnMode = useStore((s) => s.learnMode);

  const [category, setCategory] = useState<"全部" | KnowledgeCategory>("全部");
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>("ma");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return KNOWLEDGE_LIST.filter((entry) => {
      if (category !== "全部" && entry.category !== category) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.subtitle.toLowerCase().includes(q) ||
        entry.whatIsIt.toLowerCase().includes(q) ||
        entry.shortHint.toLowerCase().includes(q)
      );
    });
  }, [category, query]);

  const jumpToExample = (entry: KnowledgeEntry) => {
    select("2330.TW");
    setLearnMode(true);
    setActiveTab(entry.relatedTab);
  };

  return (
    <div className="space-y-4">
      {/* Hero Banner */}
      <div className="card-surface flex flex-wrap items-center justify-between gap-4 bg-gradient-to-r from-panel via-panel to-accent/15 p-5">
        <div className="max-w-2xl">
          <span className="inline-block rounded-full bg-accent/20 px-3 py-0.5 text-xs font-semibold text-accent">
            🎓 邊看盤邊學看盤知識
          </span>
          <h2 className="mt-2 text-lg font-extrabold text-ink">
            台股實戰看盤知識庫 ({KNOWLEDGE_LIST.length} 大核心指標)
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-muted">
            每個圖表卡片右上角都附有{" "}
            <span className="font-bold text-accent">?</span>{" "}
            按鈕，點擊即可結合當前個股數字即時解讀；開啟「教學模式」更會在每張卡片上方顯示一針見血的判讀口訣。
          </p>
        </div>

        <button
          type="button"
          onClick={() => setLearnMode(!learnMode)}
          className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
            learnMode
              ? "bg-accent text-white shadow-md"
              : "border border-accent text-accent hover:bg-accent/15"
          }`}
        >
          {learnMode ? "✓ 教學模式已開啟" : "立即開啟全站教學模式"}
        </button>
      </div>

      {/* Filter & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                category === c
                  ? "bg-accent text-white"
                  : "border border-line bg-panel text-muted hover:text-ink"
              }`}
            >
              {c}
            </button>
          ))}
        </div>

        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜尋指標名稱或關鍵字（如 RSI、布林、法人、本益比）…"
          aria-label="搜尋看盤知識"
          className="w-full rounded-xl border border-line bg-panel px-3.5 py-2 text-xs text-ink outline-none placeholder:text-muted focus:border-accent sm:w-72"
        />
      </div>

      {/* Cards Grid */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        {filtered.map((entry) => {
          const isOpen = expandedId === entry.id;
          return (
            <article
              key={entry.id}
              className="card-surface flex flex-col justify-between p-4"
            >
              <div>
                <div className="mb-2 flex items-start justify-between gap-2">
                  <div>
                    <span className="rounded-md bg-accent/15 px-2 py-0.5 text-[10px] font-semibold text-accent">
                      {entry.category}
                    </span>
                    <h3 className="mt-1 text-sm font-bold text-ink">
                      {entry.title}
                    </h3>
                    <p className="text-[11px] text-muted">{entry.subtitle}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : entry.id)}
                    className="shrink-0 rounded-lg border border-line bg-elevated px-2.5 py-1 text-[11px] font-medium text-ink hover:border-accent"
                  >
                    {isOpen ? "收合" : "展開詳解"}
                  </button>
                </div>

                <div className="rounded-xl border border-accent/20 bg-accent/10 px-3 py-2 text-xs text-ink">
                  <span className="mr-1.5 font-semibold text-accent">
                    💡 口訣
                  </span>
                  {entry.shortHint}
                </div>

                {isOpen && (
                  <div className="mt-3 space-y-2.5 border-t border-line pt-3 text-xs leading-relaxed">
                    <div>
                      <div className="font-semibold text-ink">這是什麼？</div>
                      <p className="mt-0.5 text-muted">{entry.whatIsIt}</p>
                    </div>
                    <div>
                      <div className="font-semibold text-ink">怎麼判讀？</div>
                      <ul className="mt-1 space-y-1 text-muted">
                        {entry.howToRead.map((item) => (
                          <li key={item} className="flex items-start gap-2">
                            <span className="text-accent">•</span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-2.5">
                      <div className="font-semibold text-amber-400">
                        ⚠ 新手常見誤區
                      </div>
                      <ul className="mt-1 space-y-1 text-muted">
                        {entry.pitfalls.map((item) => (
                          <li key={item} className="flex items-start gap-2">
                            <span className="text-amber-400">!</span>
                            <span>{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-3 flex items-center justify-end border-t border-line/60 pt-2.5">
                <button
                  type="button"
                  onClick={() => jumpToExample(entry)}
                  className="rounded-lg bg-accent/15 px-3 py-1 text-xs font-semibold text-accent transition hover:bg-accent hover:text-white"
                >
                  帶我去看 2330 實例 →
                </button>
              </div>
            </article>
          );
        })}
      </div>

      {filtered.length === 0 && (
        <div className="card-surface py-12 text-center text-xs text-muted">
          找不到符合「{query}」的知識條目
        </div>
      )}
    </div>
  );
}
