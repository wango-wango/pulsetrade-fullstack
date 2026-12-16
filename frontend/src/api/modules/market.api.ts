import type {
  FeedStatus,
  HeavyweightsResponse,
  MarketIndex,
  MarketNewsBriefingResponse,
  MarketNewsCategory,
  MarketRegion,
  MarketsOverview,
  SectorFlowsResponse,
} from "../../types";
import { apiInterceptors } from "../request";

export const marketApi = {
  feedStatus: async (): Promise<FeedStatus> =>
    apiInterceptors<FeedStatus>("get", "/api/v1/markets/feed-status"),

  marketsOverview: async (): Promise<MarketsOverview> =>
    apiInterceptors<MarketsOverview>("get", "/api/v1/markets/overview"),

  heavyweights: async (): Promise<HeavyweightsResponse> =>
    apiInterceptors<HeavyweightsResponse>(
      "get",
      "/api/v1/markets/heavyweights",
    ),

  sectorFlows: async (): Promise<SectorFlowsResponse> =>
    apiInterceptors<SectorFlowsResponse>("get", "/api/v1/markets/sector-flows"),

  marketIndices: async (region: MarketRegion): Promise<MarketIndex[]> =>
    apiInterceptors<MarketIndex[]>("get", `/api/v1/markets/${region}/indices`),

  marketNews: async (
    category: MarketNewsCategory = "ALL",
    refresh = false,
  ): Promise<MarketNewsBriefingResponse> =>
    apiInterceptors<MarketNewsBriefingResponse>("get", "/api/v1/markets/news", {
      category,
      refresh,
    }),
};
