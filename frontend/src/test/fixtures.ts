import type { MarketIndex, MarketsOverview, Quote, Stock } from "../types";

export const mkQuote = (over: Partial<Quote> = {}): Quote => ({
  symbol: "AAPL",
  seq: 1,
  timestamp: "2026-11-30T05:30:00Z",
  price: 100,
  bid: 99.9,
  ask: 100.1,
  bidSize: 1,
  askSize: 1,
  open: 100,
  high: 100,
  low: 100,
  prevClose: 100,
  change: 0,
  changePercent: 0,
  volume: 0,
  marketCap: 0,
  currency: "USD",
  source: "LIVE",
  stale: false,
  ...over,
});

export const mkStock = (
  symbol: string,
  name: string,
  over: Partial<Stock> = {},
): Stock => ({
  symbol,
  name,
  type: "STOCK",
  exchange: "NASDAQ",
  currency: "USD",
  market: "US",
  sharesOutstanding: 1,
  priceScale: 2,
  ...over,
});

export const mkMarketIndex = (
  over: Partial<MarketIndex> = {},
): MarketIndex => ({
  symbol: "^TWII",
  name: "加權指數",
  region: "tw",
  price: 23150.25,
  change: 145.6,
  changePercent: 0.63,
  open: 23050,
  high: 23200,
  low: 23010,
  prevClose: 23004.65,
  volume: 350000000000,
  timestamp: "2026-11-30T05:30:00Z",
  source: "CLOSE",
  stale: false,
  ...over,
});

export const mkMarketsOverview = (
  over: Partial<MarketsOverview> = {},
): MarketsOverview => ({
  timestamp: "2026-11-30T05:30:00Z",
  tw: [
    mkMarketIndex({
      symbol: "^TWII",
      name: "加權指數",
      region: "tw",
      price: 23150.25,
      change: 145.6,
      changePercent: 0.63,
      source: "CLOSE",
    }),
    mkMarketIndex({
      symbol: "^TWOII",
      name: "櫃買指數",
      region: "tw",
      price: 258.4,
      change: -1.25,
      changePercent: -0.48,
      source: "CLOSE",
    }),
  ],
  us: [
    mkMarketIndex({
      symbol: "SPX",
      name: "S&P 500",
      region: "us",
      price: 6025.5,
      change: 32.1,
      changePercent: 0.54,
      source: "CACHE",
      stale: true,
    }),
    mkMarketIndex({
      symbol: "IXIC",
      name: "NASDAQ",
      region: "us",
      price: 19250.8,
      change: 120.4,
      changePercent: 0.63,
      source: "LIVE",
    }),
  ],
  intl: [
    mkMarketIndex({
      symbol: "N225",
      name: "日經 225",
      region: "intl",
      price: 38900.0,
      change: -210.5,
      changePercent: -0.54,
      source: "CLOSE",
    }),
  ],
  ...over,
});
