import { authApi } from "./modules/auth.api";
import { marketApi } from "./modules/market.api";
import { portfolioApi } from "./modules/portfolio.api";
import { reportApi } from "./modules/report.api";
import { stockApi, type StocksQuery } from "./modules/stock.api";
import { watchlistApi } from "./modules/watchlist.api";
import { ApiError, apiInterceptors, http, type HttpMethod } from "./request";

export {
  ApiError,
  apiInterceptors,
  authApi,
  http,
  marketApi,
  portfolioApi,
  reportApi,
  stockApi,
  watchlistApi,
  type HttpMethod,
  type StocksQuery,
};

/** Unified API facade composed from domain modules. */
export const api = {
  ...authApi,
  ...marketApi,
  ...stockApi,
  ...watchlistApi,
  ...portfolioApi,
  ...reportApi,
};
