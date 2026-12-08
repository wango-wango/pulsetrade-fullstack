import type { Watchlist, WatchlistItem } from "../../types";
import { apiInterceptors } from "../request";

export const watchlistApi = {
  watchlist: async (): Promise<Watchlist> =>
    apiInterceptors<Watchlist>("get", "/api/v1/watchlists"),

  addWatchlistItem: async (symbol: string): Promise<WatchlistItem> =>
    apiInterceptors<WatchlistItem>("post", "/api/v1/watchlists/items", {
      symbol,
    }),

  removeWatchlistItem: async (symbol: string): Promise<void> =>
    apiInterceptors<void>(
      "delete",
      `/api/v1/watchlists/items/${encodeURIComponent(symbol)}`,
    ),

  watchlistsAll: async (): Promise<Watchlist[]> =>
    apiInterceptors<Watchlist[]>("get", "/api/v1/watchlists/all"),

  createWatchlist: async (name: string): Promise<Watchlist> =>
    apiInterceptors<Watchlist>("post", "/api/v1/watchlists", { name }),

  renameWatchlist: async (id: string, name: string): Promise<Watchlist> =>
    apiInterceptors<Watchlist>(
      "put",
      `/api/v1/watchlists/${encodeURIComponent(id)}`,
      { name },
    ),

  deleteWatchlist: async (id: string): Promise<void> =>
    apiInterceptors<void>(
      "delete",
      `/api/v1/watchlists/${encodeURIComponent(id)}`,
    ),

  addWatchlistItemById: async (
    id: string,
    symbol: string,
  ): Promise<WatchlistItem> =>
    apiInterceptors<WatchlistItem>(
      "post",
      `/api/v1/watchlists/${encodeURIComponent(id)}/items`,
      { symbol },
    ),

  removeWatchlistItemById: async (id: string, symbol: string): Promise<void> =>
    apiInterceptors<void>(
      "delete",
      `/api/v1/watchlists/${encodeURIComponent(id)}/items/${encodeURIComponent(symbol)}`,
    ),
};
