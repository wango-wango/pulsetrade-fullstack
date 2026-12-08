import type {
  CandlesResponse,
  Depth,
  FundamentalsResponse,
  InstitutionalResponse,
  Interval,
  Quote,
  QuotesResponse,
  Stock,
} from "../../types";
import { apiInterceptors } from "../request";

export interface StocksQuery {
  q?: string;
  market?: string;
  limit?: number;
}

export const stockApi = {
  stocks: async (params?: StocksQuery): Promise<Stock[]> => {
    const query: Record<string, string | number> = {};
    if (params?.q !== undefined && params.q !== "") query.q = params.q;
    if (params?.market) query.market = params.market;
    if (params?.limit !== undefined) query.limit = params.limit;
    return apiInterceptors<Stock[]>("get", "/api/v1/stocks", query);
  },

  quotes: async (): Promise<QuotesResponse> =>
    apiInterceptors<QuotesResponse>("get", "/api/v1/quotes"),

  quote: async (symbol: string): Promise<Quote> =>
    apiInterceptors<Quote>(
      "get",
      `/api/v1/quotes/${encodeURIComponent(symbol)}`,
    ),

  candles: async (
    symbol: string,
    interval: Interval,
    limit = 260,
  ): Promise<CandlesResponse> =>
    apiInterceptors<CandlesResponse>(
      "get",
      `/api/v1/stocks/${encodeURIComponent(symbol)}/candles`,
      { interval, limit },
    ),

  depth: async (symbol: string): Promise<Depth> =>
    apiInterceptors<Depth>(
      "get",
      `/api/v1/stocks/${encodeURIComponent(symbol)}/depth`,
    ),

  institutional: async (
    symbol: string,
    days = 120,
  ): Promise<InstitutionalResponse> =>
    apiInterceptors<InstitutionalResponse>(
      "get",
      `/api/v1/stocks/${encodeURIComponent(symbol)}/institutional`,
      { days },
    ),

  fundamentals: async (symbol: string): Promise<FundamentalsResponse> =>
    apiInterceptors<FundamentalsResponse>(
      "get",
      `/api/v1/stocks/${encodeURIComponent(symbol)}/fundamentals`,
    ),
};
