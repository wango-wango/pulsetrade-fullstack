import { useStore } from "../useStore";

export const useMarketStore = () => ({
  status: useStore((s) => s.status),
  overview: useStore((s) => s.overview),
  marketsOverview: useStore((s) => s.marketsOverview),
  setStatus: useStore((s) => s.setStatus),
  setOverview: useStore((s) => s.setOverview),
  setMarketsOverview: useStore((s) => s.setMarketsOverview),
});
