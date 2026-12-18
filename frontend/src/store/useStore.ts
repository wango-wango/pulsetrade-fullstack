import { create } from "zustand";
import type {
  ActiveTab,
  Candle,
  ColorMode,
  ConnectionStatus,
  Depth,
  FeedStatus,
  FundamentalsResponse,
  InstitutionalResponse,
  Interval,
  LiveTick,
  MarketOverview,
  MarketsOverview,
  Quote,
  RecentViewEntry,
  Stock,
  ThemeMode,
  UserRole,
  Watchlist,
} from "../types";

export interface Flash {
  dir: "up" | "down";
  n: number; // bump to restart the CSS animation
}

export interface StockAnalyticsCache {
  candles: Candle[];
  institutional: InstitutionalResponse | null;
  fundamentals: FundamentalsResponse | null;
  candlesLoaded: boolean;
  institutionalLoaded: boolean;
  fundamentalsLoaded: boolean;
  loadingCandles: boolean;
  loadingInstitutional: boolean;
  loadingFundamentals: boolean;
  error?: string;
}

const COLOR_MODE_KEY = "pulsetrade:colorMode";
const THEME_KEY = "pulsetrade:theme";
const LEARN_MODE_KEY = "pulsetrade:learnMode";
const AUTH_TOKEN_KEY = "pulsetrade:token";
const RECENT_VIEWS_KEY = "pulsetrade:recentViews";

function loadRecentViews(): Record<string, RecentViewEntry> {
  try {
    const raw = localStorage.getItem(RECENT_VIEWS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }
    const result: Record<string, RecentViewEntry> = {};
    for (const [sym, val] of Object.entries(
      parsed as Record<string, unknown>,
    )) {
      if (
        sym &&
        val &&
        typeof val === "object" &&
        typeof (val as RecentViewEntry).count === "number" &&
        typeof (val as RecentViewEntry).lastViewedAt === "string"
      ) {
        result[sym] = {
          count: (val as RecentViewEntry).count,
          lastViewedAt: (val as RecentViewEntry).lastViewedAt,
        };
      }
    }
    return result;
  } catch {
    return {};
  }
}

function saveRecentViews(views: Record<string, RecentViewEntry>) {
  try {
    localStorage.setItem(RECENT_VIEWS_KEY, JSON.stringify(views));
  } catch {
    /* ignore storage errors */
  }
}

function loadAuthToken(): string | null {
  try {
    return sessionStorage.getItem(AUTH_TOKEN_KEY);
  } catch {
    return null;
  }
}

function saveAuthToken(token: string | null) {
  try {
    if (token) {
      sessionStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch {
    /* ignore storage errors */
  }
}

function loadColorMode(): ColorMode {
  try {
    const saved = localStorage.getItem(COLOR_MODE_KEY);
    if (saved === "tw" || saved === "us") return saved;
  } catch {
    /* ignore storage errors */
  }
  return "tw";
}

function loadTheme(): ThemeMode {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === "dark" || saved === "light") return saved;
  } catch {
    /* ignore */
  }
  return "dark";
}

function loadLearnMode(): boolean {
  try {
    return localStorage.getItem(LEARN_MODE_KEY) === "1";
  } catch {
    return false;
  }
}

function syncColorModeDom(mode: ColorMode) {
  try {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.colorMode = mode;
    }
    localStorage.setItem(COLOR_MODE_KEY, mode);
  } catch {
    /* ignore */
  }
}

function syncThemeDom(theme: ThemeMode) {
  try {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.theme = theme;
      document.documentElement.classList.toggle("dark", theme === "dark");
    }
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* ignore */
  }
}

const initialColorMode = loadColorMode();
const initialTheme = loadTheme();
const initialLearnMode = loadLearnMode();
const initialAuthToken = loadAuthToken();
const initialRecentViews = loadRecentViews();

if (typeof document !== "undefined") {
  document.documentElement.dataset.colorMode = initialColorMode;
  document.documentElement.dataset.theme = initialTheme;
  document.documentElement.classList.toggle("dark", initialTheme === "dark");
}

interface State {
  stocks: Stock[];
  quotes: Record<string, Quote>;
  flashes: Record<string, Flash>;
  liveTicks: Record<string, LiveTick[]>;
  overview: MarketOverview | null;
  marketsOverview: MarketsOverview | null;
  depth: Depth | null;
  watchlists: Watchlist[];
  activeWatchlistId: string | null;
  watchlist: string[];
  selected: string;
  interval: Interval;
  status: ConnectionStatus;
  activeTab: ActiveTab;
  returnTab: ActiveTab;
  colorMode: ColorMode;
  theme: ThemeMode;
  learnMode: boolean;
  authToken: string | null;
  authRole: UserRole;
  authUsername: string | null;
  authReady: boolean;
  feedStatus: FeedStatus | null;
  analytics: Record<string, StockAnalyticsCache>;
  recentViews: Record<string, RecentViewEntry>;
  setStocks: (s: Stock[]) => void;
  mergeStocks: (s: Stock[]) => void;
  /** Called once per animation frame by QuoteBuffer (ADR-003). */
  applyQuotes: (batch: Quote[]) => void;
  setOverview: (o: MarketOverview) => void;
  setMarketsOverview: (m: MarketsOverview) => void;
  setDepth: (d: Depth) => void;
  setWatchlists: (lists: Watchlist[]) => void;
  setActiveWatchlistId: (id: string) => void;
  setWatchlist: (symbols: string[]) => void;
  select: (symbol: string) => void;
  setInterval: (i: Interval) => void;
  setStatus: (s: ConnectionStatus) => void;
  setActiveTab: (tab: ActiveTab) => void;
  setColorMode: (mode: ColorMode) => void;
  toggleColorMode: () => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setLearnMode: (on: boolean) => void;
  toggleLearnMode: () => void;
  setAuth: (token: string, username: string, role: UserRole) => void;
  clearAuth: () => void;
  setAuthReady: (ready: boolean) => void;
  setFeedStatus: (feedStatus: FeedStatus | null) => void;
  patchAnalytics: (symbol: string, patch: Partial<StockAnalyticsCache>) => void;
}

const emptyAnalytics = (): StockAnalyticsCache => ({
  candles: [],
  institutional: null,
  fundamentals: null,
  candlesLoaded: false,
  institutionalLoaded: false,
  fundamentalsLoaded: false,
  loadingCandles: false,
  loadingInstitutional: false,
  loadingFundamentals: false,
});

export const useStore = create<State>((set) => ({
  stocks: [],
  quotes: {},
  flashes: {},
  liveTicks: {},
  overview: null,
  marketsOverview: null,
  depth: null,
  watchlists: [],
  activeWatchlistId: null,
  watchlist: [],
  selected: "2330.TW",
  interval: "1D",
  status: "connecting",
  activeTab: "market",
  returnTab: "market",
  colorMode: initialColorMode,
  theme: initialTheme,
  learnMode: initialLearnMode,
  authToken: initialAuthToken,
  authRole: "ROLE_GUEST",
  authUsername: null,
  authReady: !initialAuthToken,
  feedStatus: null,
  analytics: {},
  recentViews: initialRecentViews,

  setStocks: (stocks) => set({ stocks }),
  mergeStocks: (incoming) =>
    set((s) => {
      if (incoming.length === 0) return s;
      const bySym = new Map(s.stocks.map((x) => [x.symbol, x]));
      for (const st of incoming) {
        bySym.set(st.symbol, st);
      }
      return { stocks: [...bySym.values()] };
    }),

  applyQuotes: (batch) =>
    set((s) => {
      const quotes = { ...s.quotes };
      const flashes = { ...s.flashes };
      let liveTicks = s.liveTicks;
      let ticksMutated = false;

      for (const q of batch) {
        const prev = quotes[q.symbol];
        if (prev && q.price !== prev.price) {
          flashes[q.symbol] = {
            dir: q.price > prev.price ? "up" : "down",
            n: (flashes[q.symbol]?.n ?? 0) + 1,
          };
        }
        quotes[q.symbol] = q;

        const isNewTick =
          q.price > 0 &&
          (!prev ||
            q.seq !== prev.seq ||
            q.price !== prev.price ||
            q.volume !== prev.volume ||
            q.timestamp !== prev.timestamp);

        if (isNewTick) {
          const parsedMs = q.timestamp ? Date.parse(q.timestamp) : NaN;
          const time = Number.isFinite(parsedMs) ? parsedMs : Date.now();
          const tickVol =
            prev && q.volume > prev.volume ? q.volume - prev.volume : 0;
          let side: LiveTick["side"] = "neutral";
          if (q.ask > 0 && q.price >= q.ask) {
            side = "outer";
          } else if (q.bid > 0 && q.price <= q.bid) {
            side = "inner";
          } else if (prev && q.price > prev.price) {
            side = "outer";
          } else if (prev && q.price < prev.price) {
            side = "inner";
          }

          if (!ticksMutated) {
            liveTicks = { ...s.liveTicks };
            ticksMutated = true;
          }
          const existing = liveTicks[q.symbol] ?? [];
          const next = [
            ...existing,
            {
              time,
              timestamp: q.timestamp || new Date(time).toISOString(),
              price: q.price,
              bid: q.bid,
              ask: q.ask,
              volume: q.volume,
              tickVol,
              side,
            },
          ];
          liveTicks[q.symbol] = next.length > 360 ? next.slice(-360) : next;
        }
      }
      return ticksMutated
        ? { quotes, flashes, liveTicks }
        : { quotes, flashes };
    }),

  setOverview: (overview) => set({ overview }),
  setMarketsOverview: (marketsOverview) => set({ marketsOverview }),
  setDepth: (depth) => set({ depth }),

  setWatchlists: (watchlists) =>
    set((s) => {
      const exists = watchlists.some((w) => w.id === s.activeWatchlistId);
      const activeId = exists
        ? s.activeWatchlistId
        : (watchlists[0]?.id ?? null);
      const active = watchlists.find((w) => w.id === activeId);
      const symbols = active ? active.items.map((i) => i.symbol) : s.watchlist;
      return {
        watchlists,
        activeWatchlistId: activeId,
        watchlist: symbols,
      };
    }),

  setActiveWatchlistId: (id) =>
    set((s) => {
      const active = s.watchlists.find((w) => w.id === id);
      return {
        activeWatchlistId: id,
        watchlist: active ? active.items.map((i) => i.symbol) : [],
      };
    }),

  setWatchlist: (watchlist) =>
    set((s) => {
      if (!s.activeWatchlistId) return { watchlist };
      const watchlists = s.watchlists.map((w) =>
        w.id === s.activeWatchlistId
          ? {
              ...w,
              items: watchlist.map((symbol, idx) => {
                const existing = w.items.find((i) => i.symbol === symbol);
                return (
                  existing ?? {
                    symbol,
                    position: idx,
                    addedAt: new Date().toISOString(),
                  }
                );
              }),
            }
          : w,
      );
      return { watchlist, watchlists };
    }),

  select: (selected) =>
    set((s) => {
      const sym = selected.trim();
      if (!sym) {
        return { selected, depth: null };
      }
      const prev = s.recentViews[sym];
      const nextRecentViews: Record<string, RecentViewEntry> = {
        ...s.recentViews,
        [sym]: {
          count: (prev?.count ?? 0) + 1,
          lastViewedAt: new Date().toISOString(),
        },
      };
      saveRecentViews(nextRecentViews);
      return { selected, depth: null, recentViews: nextRecentViews };
    }),
  setInterval: (interval) => set({ interval }),
  setStatus: (status) => set({ status }),
  setActiveTab: (activeTab) =>
    set((s) => {
      const stockTabs: ActiveTab[] = [
        "live",
        "overview",
        "workbench",
        "momentum",
        "fundamentals",
        "valuation",
        "chips",
      ];
      const enteringStock =
        stockTabs.includes(activeTab) && !stockTabs.includes(s.activeTab);
      return enteringStock
        ? { activeTab, returnTab: s.activeTab }
        : { activeTab };
    }),

  setColorMode: (colorMode) => {
    syncColorModeDom(colorMode);
    set({ colorMode });
  },
  toggleColorMode: () =>
    set((s) => {
      const next: ColorMode = s.colorMode === "tw" ? "us" : "tw";
      syncColorModeDom(next);
      return { colorMode: next };
    }),

  setTheme: (theme) => {
    syncThemeDom(theme);
    set({ theme });
  },
  toggleTheme: () =>
    set((s) => {
      const next: ThemeMode = s.theme === "dark" ? "light" : "dark";
      syncThemeDom(next);
      return { theme: next };
    }),

  setLearnMode: (learnMode) => {
    try {
      localStorage.setItem(LEARN_MODE_KEY, learnMode ? "1" : "0");
    } catch {
      /* ignore */
    }
    set({ learnMode });
  },
  toggleLearnMode: () =>
    set((s) => {
      const next = !s.learnMode;
      try {
        localStorage.setItem(LEARN_MODE_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return { learnMode: next };
    }),

  setAuth: (token, username, role) => {
    saveAuthToken(token);
    set({
      authToken: token,
      authUsername: username,
      authRole: role,
      authReady: true,
    });
  },
  clearAuth: () => {
    saveAuthToken(null);
    set({
      authToken: null,
      authUsername: null,
      authRole: "ROLE_GUEST",
      authReady: true,
    });
  },
  setAuthReady: (authReady) => set({ authReady }),
  setFeedStatus: (feedStatus) => set({ feedStatus }),

  patchAnalytics: (symbol, patch) =>
    set((s) => ({
      analytics: {
        ...s.analytics,
        [symbol]: {
          ...(s.analytics[symbol] ?? emptyAnalytics()),
          ...patch,
        },
      },
    })),
}));

const EMPTY_TICKS: LiveTick[] = [];

export const useQuote = (symbol: string) => useStore((s) => s.quotes[symbol]);
export const useFlash = (symbol: string) => useStore((s) => s.flashes[symbol]);
export const useLiveTicks = (symbol: string) =>
  useStore((s) => s.liveTicks[symbol] ?? EMPTY_TICKS);
export const useStockAnalytics = (symbol: string) =>
  useStore((s) => s.analytics[symbol]);
