import { useEffect } from "react";
import { useStockAnalytics, useStore } from "../store/useStore";
import { api } from "../lib/api";

/**
 * Fetches & caches daily candles (260 bars), institutional flows (120 days),
 * and fundamentals for the currently selected symbol so all dashboard tabs share
 * instant, consistent data.
 */
export function useStockData(symbol: string) {
  const entry = useStockAnalytics(symbol);
  const patchAnalytics = useStore((s) => s.patchAnalytics);

  useEffect(() => {
    if (!symbol) return;
    const cur = useStore.getState().analytics[symbol];
    let cancelled = false;

    if (!cur?.candlesLoaded && !cur?.loadingCandles) {
      patchAnalytics(symbol, { loadingCandles: true, error: undefined });
      api
        .candles(symbol, "1D", 260)
        .then((res) => {
          if (cancelled) return;
          patchAnalytics(symbol, {
            candles: res.candles,
            candlesLoaded: true,
            loadingCandles: false,
          });
        })
        .catch((e: unknown) => {
          if (cancelled) return;
          patchAnalytics(symbol, {
            candlesLoaded: true,
            loadingCandles: false,
            error: e instanceof Error ? e.message : "無法載入日K資料",
          });
        });
    }

    if (!cur?.institutionalLoaded && !cur?.loadingInstitutional) {
      patchAnalytics(symbol, { loadingInstitutional: true });
      api
        .institutional(symbol, 120)
        .then((res) => {
          if (cancelled) return;
          patchAnalytics(symbol, {
            institutional: res,
            institutionalLoaded: true,
            loadingInstitutional: false,
          });
        })
        .catch(() => {
          if (cancelled) return;
          patchAnalytics(symbol, {
            institutional: null,
            institutionalLoaded: true,
            loadingInstitutional: false,
          });
        });
    }

    if (!cur?.fundamentalsLoaded && !cur?.loadingFundamentals) {
      patchAnalytics(symbol, { loadingFundamentals: true });
      api
        .fundamentals(symbol)
        .then((res) => {
          if (cancelled) return;
          patchAnalytics(symbol, {
            fundamentals: res,
            fundamentalsLoaded: true,
            loadingFundamentals: false,
          });
        })
        .catch(() => {
          if (cancelled) return;
          patchAnalytics(symbol, {
            fundamentals: null,
            fundamentalsLoaded: true,
            loadingFundamentals: false,
          });
        });
    }

    return () => {
      cancelled = true;
    };
  }, [symbol, patchAnalytics]);

  return {
    candles: entry?.candles ?? [],
    institutional: entry?.institutional ?? null,
    fundamentals: entry?.fundamentals ?? null,
    loadingCandles: entry?.loadingCandles ?? false,
    loadingInstitutional: entry?.loadingInstitutional ?? false,
    loadingFundamentals: entry?.loadingFundamentals ?? false,
    error: entry?.error,
  };
}
