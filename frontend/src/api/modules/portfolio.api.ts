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

  deleteTrade: async (id: string): Promise<void> =>
    apiInterceptors<void>("delete", `/api/v1/trades/${encodeURIComponent(id)}`),

  portfolio: async (): Promise<PortfolioSummary> =>
    apiInterceptors<PortfolioSummary>("get", "/api/v1/portfolio"),

  portfolioHealth: async (): Promise<PortfolioHealthResponse> =>
    apiInterceptors<PortfolioHealthResponse>("get", "/api/v1/portfolio/health"),

  portfolioInsights: async (): Promise<PortfolioInsightsResponse> =>
    apiInterceptors<PortfolioInsightsResponse>(
      "get",
      "/api/v1/portfolio/insights",
    ),
};
