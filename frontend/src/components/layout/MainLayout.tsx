import { useEffect, useState } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { api } from "../../api";
import { quoteBuffer } from "../../lib/quoteBuffer";
import { useRealtime } from "../../hooks/useRealtime";
import { useStockData } from "../../hooks/useStockData";
import { pathToTab, tabToPath } from "../../router/routesMap";
import { useStore } from "../../store/useStore";
import type {
  ActiveTab,
  Candle,
  FundamentalsResponse,
  InstitutionalFlow,
  InstitutionalResponse,
} from "../../types";
import { KpiRibbon } from "../KpiRibbon";
import { Sidebar } from "./Sidebar";
import { MarketSubNav, StockDetailSubNav } from "./SubNavBars";
import { TopBar } from "./TopBar";

export interface StockOutletContext {
  selected: string;
  candles: Candle[];
  flows: InstitutionalFlow[];
  institutional: InstitutionalResponse | null;
  fundamentals: FundamentalsResponse | null;
  loadingCandles: boolean;
  loadingInstitutional: boolean;
  loadingFundamentals: boolean;
}

const MARKET_TABS: Set<ActiveTab> = new Set([
  "market",
  "news",
  "reports",
  "warroom",
  "weights",
  "flows",
]);

const STOCK_DETAIL_TABS: Set<ActiveTab> = new Set([
  "live",
  "overview",
  "momentum",
  "workbench",
  "fundamentals",
  "valuation",
  "chips",
]);

const STOCK_ANALYSIS_TABS: Set<ActiveTab> = new Set([
  "overview",
  "momentum",
  "workbench",
  "fundamentals",
  "valuation",
  "chips",
]);

export const MainLayout = () => {
  useRealtime();
  const activeTab = useStore((s) => s.activeTab);
  const setActiveTab = useStore((s) => s.setActiveTab);
  const selected = useStore((s) => s.selected);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const location = useLocation();
  const navigate = useNavigate();

  const {
    candles,
    institutional,
    fundamentals,
    loadingCandles,
    loadingInstitutional,
    loadingFundamentals,
  } = useStockData(selected);

  const flows = institutional?.flows ?? [];

  // Sync URL -> activeTab on browser navigation / direct deep-link
  useEffect(() => {
    const matched = pathToTab(location.pathname);
    if (matched && matched !== useStore.getState().activeTab) {
      setActiveTab(matched);
    }
  }, [location.pathname, setActiveTab]);

  // Sync activeTab -> URL whenever any component calls setActiveTab(...)
  useEffect(() => {
    const targetPath = tabToPath(activeTab);
    if (location.pathname !== targetPath) {
      navigate(targetPath, { replace: false });
    }
  }, [activeTab, location.pathname, navigate]);

  // Bootstrap initial market metadata, watchlists, quotes, and indices via async/await
  useEffect(() => {
    const bootstrap = async () => {
      const st = useStore.getState();

      try {
        const list = await api.stocks({ limit: 50 });
        st.mergeStocks(list);
      } catch (err) {
        console.error(err);
      }

      try {
        const lists = await api.watchlistsAll();
        if (lists.length > 0) {
          st.setWatchlists(lists);
          const allSyms = lists.flatMap((w) => w.items.map((i) => i.symbol));
          if (allSyms.includes("2330.TW")) {
            st.select("2330.TW");
          } else if (lists[0].items[0]?.symbol) {
            st.select(lists[0].items[0].symbol);
          }
        }
      } catch {
        try {
          const fallback = await api.watchlist();
          st.setWatchlists([fallback]);
        } catch (err) {
          console.error(err);
        }
      }

      try {
        const { quotes } = await api.quotes();
        quotes.forEach((q) => quoteBuffer.push(q, { resetSeq: true }));
      } catch {
        /* non-fatal initial quote snapshot */
      }

      try {
        const overview = await api.marketsOverview();
        st.setMarketsOverview(overview);
      } catch {
        /* non-fatal initial markets overview */
      }
    };

    void bootstrap();
  }, []);

  const showMarketSubNav = MARKET_TABS.has(activeTab);
  const showStockSubNav = STOCK_DETAIL_TABS.has(activeTab);
  const showKpiRibbon = STOCK_ANALYSIS_TABS.has(activeTab);

  const outletCtx: StockOutletContext = {
    selected,
    candles,
    flows,
    institutional,
    fundamentals,
    loadingCandles,
    loadingInstitutional,
    loadingFundamentals,
  };

  return (
    <div className="flex h-full overflow-hidden bg-bg text-ink">
      <Sidebar
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <TopBar onOpenMobileMenu={() => setMobileMenuOpen(true)} />

        <main className="min-h-0 flex-1 overflow-y-auto px-4 py-4 lg:px-6">
          <div className="mx-auto flex max-w-[1600px] flex-col gap-4">
            {showMarketSubNav && <MarketSubNav />}
            {showStockSubNav && <StockDetailSubNav />}
            {showKpiRibbon && <KpiRibbon symbol={selected} candles={candles} />}

            <Outlet context={outletCtx} />

            <footer className="mt-2 border-t border-line/70 py-4 text-center text-[11px] text-muted">
              資料來源：TWSE、TPEx、FinMind、Twelve
              Data。本系統所有指標、評分與模型情境僅供教學與技術分析參考，不構成投資建議。
            </footer>
          </div>
        </main>
      </div>
    </div>
  );
};
