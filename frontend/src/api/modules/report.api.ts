import type { DailyReport, ReportMarket } from "../../types";
import { apiInterceptors } from "../request";

export const reportApi = {
  reports: async (
    market: ReportMarket = "TW",
    limit = 30,
  ): Promise<DailyReport[]> =>
    apiInterceptors<DailyReport[]>("get", "/api/v1/reports", { market, limit }),

  latestReport: async (market: ReportMarket = "TW"): Promise<DailyReport> =>
    apiInterceptors<DailyReport>("get", "/api/v1/reports/latest", { market }),

  generateReport: async (market: ReportMarket = "TW"): Promise<DailyReport> =>
    apiInterceptors<DailyReport>(
      "post",
      `/api/v1/reports/generate?market=${encodeURIComponent(market)}`,
    ),
};
