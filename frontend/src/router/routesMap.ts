import type { ActiveTab } from "../types";

export const TAB_TO_PATH: Record<ActiveTab, string> = {
  market: "/market",
  news: "/market/news",
  reports: "/market/reports",
  warroom: "/market/warroom",
  weights: "/market/weights",
  flows: "/market/flows",
  portfolio: "/portfolio",
  watchlist: "/watchlist",
  live: "/stock/live",
  overview: "/stock/overview",
  momentum: "/stock/momentum",
  fundamentals: "/stock/fundamentals",
  valuation: "/stock/valuation",
  chips: "/stock/chips",
  workbench: "/workbench",
  academy: "/academy",
};

const PATH_TO_TAB: Record<string, ActiveTab> = Object.entries(
  TAB_TO_PATH,
).reduce(
  (acc, [tab, path]) => {
    acc[path] = tab as ActiveTab;
    return acc;
  },
  {} as Record<string, ActiveTab>,
);

export const pathToTab = (pathname: string): ActiveTab | null => {
  const normalized = pathname.replace(/\/+$/, "") || "/";
  return PATH_TO_TAB[normalized] ?? null;
};

export const tabToPath = (tab: ActiveTab): string =>
  TAB_TO_PATH[tab] ?? "/market";
