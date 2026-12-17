import type {
  CreateTradeRequest,
  PortfolioHealthResponse,
  PortfolioInsightsResponse,
  PortfolioSummary,
  TradeRecord,
} from "../../types";
import { apiInterceptors } from "../request";

export const portfolioApi = {
  trades: async (): Promise<TradeRecord[]> =>
    apiInterceptors<TradeRecord[]>("get", "/api/v1/trades"),

  createTrade: async (payload: CreateTradeRequest): Promise<TradeRecord> =>
    apiInterceptors<TradeRecord>("post", "/api/v1/trades", payload),

  updateTrade: async (
    id: string,
    payload: CreateTradeRequest,
  ): Promise<TradeRecord> =>
    apiInterceptors<TradeRecord>(
      "put",
      `/api/v1/trades/${encodeURIComponent(id)}`,
      payload,
    ),

  deleteTrade: async (id: string): Promise<void> =>
    apiInterceptors<void>("delete", `/api/v1/trades/${encodeURIComponent(id)}`),

  portfolio: async (refresh = false): Promise<PortfolioSummary> =>
    apiInterceptors<PortfolioSummary>(
      "get",
      refresh ? "/api/v1/portfolio?refresh=true" : "/api/v1/portfolio",
    ),

  portfolioHealth: async (): Promise<PortfolioHealthResponse> =>
    apiInterceptors<PortfolioHealthResponse>("get", "/api/v1/portfolio/health"),

  portfolioInsights: async (): Promise<PortfolioInsightsResponse> =>
    apiInterceptors<PortfolioInsightsResponse>(
      "get",
      "/api/v1/portfolio/insights",
    ),
};
