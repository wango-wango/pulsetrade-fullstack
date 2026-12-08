import { useQuote, useStockAnalytics, useStore } from "../useStore";

export const useStockStore = () => ({
  stocks: useStore((s) => s.stocks),
  quotes: useStore((s) => s.quotes),
  flashes: useStore((s) => s.flashes),
  liveTicks: useStore((s) => s.liveTicks),
  depth: useStore((s) => s.depth),
  selected: useStore((s) => s.selected),
  interval: useStore((s) => s.interval),
  analytics: useStore((s) => s.analytics),
  recentViews: useStore((s) => s.recentViews),
  setStocks: useStore((s) => s.setStocks),
  mergeStocks: useStore((s) => s.mergeStocks),
  applyQuotes: useStore((s) => s.applyQuotes),
  setDepth: useStore((s) => s.setDepth),
  select: useStore((s) => s.select),
  setInterval: useStore((s) => s.setInterval),
  patchAnalytics: useStore((s) => s.patchAnalytics),
});

export { useQuote, useStockAnalytics };
