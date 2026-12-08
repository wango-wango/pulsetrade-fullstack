import { useStore } from "../useStore";

export const usePortfolioStore = () => ({
  watchlists: useStore((s) => s.watchlists),
  activeWatchlistId: useStore((s) => s.activeWatchlistId),
  watchlist: useStore((s) => s.watchlist),
  setWatchlists: useStore((s) => s.setWatchlists),
  setActiveWatchlistId: useStore((s) => s.setActiveWatchlistId),
  setWatchlist: useStore((s) => s.setWatchlist),
});
