import type { RouteObject } from "react-router-dom";
import { Button } from "../../components/ui";
import { useStore } from "../../store/useStore";
import { PortfolioPage } from "../../views/portfolio/PortfolioPage";
import { Watchlist } from "../../views/portfolio/Watchlist";
import { StockDetail } from "../../views/stock/StockDetail";

const WatchlistRoute = () => {
  const setActiveTab = useStore((s) => s.setActiveTab);

  return (
    <div className="grid min-h-[640px] grid-cols-1 gap-4 lg:grid-cols-[360px_1fr]">
      <Watchlist
        onSelectStock={() => {
          if (typeof window !== "undefined" && window.innerWidth < 1024) {
            setActiveTab("overview");
          }
        }}
      />
      <div className="card-surface hidden min-h-0 flex-col overflow-hidden lg:flex">
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <span className="text-xs font-semibold text-muted">
            即時五檔與分時 K 線預覽
          </span>
          <Button
            variant="primary"
            size="xs"
            onClick={() => setActiveTab("overview")}
          >
            前往 AI 總覽分析 →
          </Button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          <StockDetail />
        </div>
      </div>
    </div>
  );
};

export const portfolioRoutes: RouteObject[] = [
  { path: "portfolio", element: <PortfolioPage /> },
  { path: "watchlist", element: <WatchlistRoute /> },
];
