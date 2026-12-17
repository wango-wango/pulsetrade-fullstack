// Types mirror backend API contracts including Institutional & Fundamentals endpoints.
export type Interval = "15m" | "1H" | "1D";
export const INTERVALS: Interval[] = ["15m", "1H", "1D"];

export type MarketType = "TWSE" | "TPEX" | "US" | "INDEX";
export type QuoteSource =
  "FUBON_NEO" | "LIVE" | "CACHE" | "CLOSE" | "REF" | "DB" | "SIM";
export type MarketRegion = "tw" | "us" | "intl";
export type ColorMode = "tw" | "us";
export type ThemeMode = "dark" | "light";
export type UserRole = "ROLE_GUEST" | "ROLE_ADMIN";
export type ActiveFeedSource = "FUBON_NEO" | "FALLBACK_PUBLIC" | "PUBLIC";

export type ActiveTab =
  | "warroom"
  | "weights"
  | "flows"
  | "live"
  | "overview"
  | "momentum"
  | "workbench"
  | "fundamentals"
  | "valuation"
  | "chips"
  | "watchlist"
  | "market"
  | "news"
  | "portfolio"
  | "reports"
  | "academy";

export interface LiveTick {
  time: number; // epoch ms
  timestamp: string;
  price: number;
  bid: number;
  ask: number;
  volume: number; // cumulative volume
  tickVol: number; // delta volume since previous tick
  side: "outer" | "inner" | "neutral";
}

export interface Stock {
  symbol: string;
  name: string;
  type: "STOCK" | "ETF" | "INDEX";
  exchange: string;
  currency: string;
  market: MarketType;
  sharesOutstanding: number;
  priceScale: number;
}

export interface Quote {
  symbol: string;
  seq: number;
  timestamp: string;
  price: number;
  bid: number;
  ask: number;
  spread?: number;
  bidSize: number;
  askSize: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  change: number;
  changePercent: number;
  volume: number;
  marketCap: number;
  currency: string;
  source?: QuoteSource;
  stale?: boolean;
}

export interface QuotesResponse {
  quotes: Quote[];
  asOf: string;
}

export interface MarketIndex {
  symbol: string;
  name: string;
  region: MarketRegion;
  price: number;
  change: number;
  changePercent: number;
  open: number;
  high: number;
  low: number;
  prevClose: number;
  volume: number;
  timestamp: string;
  source?: QuoteSource;
  stale?: boolean;
}

export interface MarketsOverview {
  timestamp: string;
  tw: MarketIndex[];
  us: MarketIndex[];
  intl: MarketIndex[];
}

export interface Candle {
  time: number; // UTC epoch seconds
  timestamp?: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface CandlesResponse {
  symbol: string;
  interval: Interval;
  count: number;
  candles: Candle[];
}

export interface CandleUpdate extends Candle {
  symbol: string;
  interval: Interval;
  isClosed: boolean;
}

export interface DepthLevel {
  price: number;
  size: number;
}

export interface Depth {
  symbol: string;
  timestamp: string;
  bids: DepthLevel[];
  asks: DepthLevel[];
}

export interface WatchlistItem {
  symbol: string;
  position: number;
  addedAt: string;
}

export interface Watchlist {
  id: string;
  name: string;
  items: WatchlistItem[];
}

export interface MarketOverview {
  timestamp: string;
  advancers: number;
  decliners: number;
  unchanged: number;
  quotes: {
    symbol: string;
    price: number;
    change: number;
    changePercent: number;
    volume: number;
  }[];
}

export interface InstitutionalFlow {
  date: string;
  foreignNet: number; // shares; divide by 1000 for 張
  trustNet: number;
  dealerNet: number;
  totalNet: number;
  totalBuy: number;
  totalSell: number;
}

export interface InstitutionalResponse {
  symbol: string;
  source: string;
  count: number;
  flows: InstitutionalFlow[];
}

export interface MonthlyRevenue {
  yearMonth: string;
  revenue: number;
  yoyPercent: number | null;
  momPercent: number | null;
}

export interface ValuationPoint {
  date: string;
  pe: number | null;
  pb: number | null;
  dividendYield: number | null;
}

export interface DividendPoint {
  year: string;
  cashDividend: number;
  stockDividend: number;
}

export interface ForeignHoldingPoint {
  date: string;
  foreignRatio: number;
  remainingRatio?: number;
}

export interface FinancialQuarter {
  quarter: string;
  revenue: number | null;
  grossMargin: number | null;
  operatingMargin: number | null;
  netMargin: number | null;
  eps: number | null;
}

export interface FundamentalsResponse {
  symbol: string;
  source: string;
  revenues: MonthlyRevenue[];
  valuations: ValuationPoint[];
  dividends: DividendPoint[];
  foreignHoldings: ForeignHoldingPoint[];
  financials: FinancialQuarter[];
}

export interface ProblemDetail {
  type?: string;
  title?: string;
  status?: number;
  detail?: string;
}

export type ConnectionStatus = "connecting" | "connected" | "disconnected";

export interface LoginResponse {
  token: string;
  username: string;
  role: UserRole;
  expiresAt: string;
}

export interface AuthMeResponse {
  username: string | null;
  role: UserRole;
}

export interface FeedStatus {
  role: UserRole;
  activeSource: ActiveFeedSource;
  fubonAlive: boolean;
  lastHeartbeat?: string | null;
}

// Phase 4B: Portfolio & Trades
export type TradeSide = "BUY" | "SELL";

export interface TradeRecord {
  id: string;
  symbol: string;
  name: string;
  market: MarketType;
  side: TradeSide;
  quantity: number;
  price: number;
  fee: number;
  tax: number;
  tradedAt: string;
  note?: string | null;
}

export interface CreateTradeRequest {
  symbol: string;
  side: TradeSide;
  quantity: number;
  price: number;
  fee?: number;
  tax?: number;
  tradedAt?: string;
  note?: string;
}

export interface PositionItem {
  symbol: string;
  name: string;
  market: MarketType;
  currency: string;
  quantity: number;
  avgCost: number;
  currentPrice: number;
  prevClose: number;
  marketValue: number;
  costBasis: number;
  todayPnl: number;
  todayPnlPercent: number;
  unrealizedPnl: number;
  unrealizedPnlPercent: number;
  realizedPnl: number;
  referencePrice?: number;
  exDividendAdjusted?: boolean;
  cashDividendToday?: number;
  quoteSource?: QuoteSource | "FALLBACK";
  stale?: boolean;
  quoteTimestamp?: string | null;
}

export interface PortfolioSummary {
  asOf: string;
  totalMarketValue: number;
  totalCost: number;
  todayPnl: number;
  todayPnlPercent: number;
  unrealizedPnl: number;
  unrealizedPnlPercent: number;
  realizedPnl: number;
  winningCount: number;
  winningAmount: number;
  losingCount: number;
  losingAmount: number;
  positions: PositionItem[];
}

// Portfolio Health Check (庫存健檢與指南)
export type PortfolioQuadrant =
  "LARGE_WIN" | "LARGE_LOSS" | "SMALL_WIN" | "SMALL_LOSS";

export interface ConcentrationItem {
  symbol: string;
  name: string;
  weightPercent: number;
  marketValue: number;
}

export interface ConcentrationSection {
  top3Percent: number;
  restPercent: number;
  topItems: ConcentrationItem[];
  summary: string;
  advice: string;
}

export interface EtfExposureItem {
  symbol: string;
  name: string;
  directPercent: number;
  etfPercent: number;
  totalPercent: number;
  etfSources: string[];
}

export interface EtfLookThroughSection {
  headline: string;
  advice: string;
  exposures: EtfExposureItem[];
}

export interface QuadrantPoint {
  symbol: string;
  name: string;
  weightPercent: number;
  pnlPercent: number;
  pnlAmount: number;
  quadrant: PortfolioQuadrant;
}

export interface QuadrantSection {
  largeThresholdPercent: number;
  largeWinningCount: number;
  largeWinningAssetPercent: number;
  dangerCount: number;
  headline: string;
  points: QuadrantPoint[];
}

export interface StressScenario {
  label: string;
  sublabel: string;
  impactAmount: number;
  impactPercent: number;
}

export interface StressTestSection {
  headline: string;
  twDrop5Impact: number;
  twDrop10Impact: number;
  portfolioBeta: number;
  scenarios: StressScenario[];
}

export interface PricePositionItem {
  symbol: string;
  name: string;
  price: number;
  changePercent: number;
  drawdownFrom52wHighPercent: number;
  belowMa20: boolean;
  belowMa60: boolean;
  monthChangePercent: number;
  tags: string[];
  advice: string;
  sparkline: number[];
}

export interface PricePositionsSection {
  pullbackCount: number;
  belowMa20Count: number;
  headline: string;
  items: PricePositionItem[];
}

export interface PerformanceRow {
  symbol: string;
  name: string;
  isBenchmark: boolean;
  week1: number | null;
  month1: number | null;
  quarter1: number | null;
}

export interface PerformanceSection {
  headline: string;
  rows: PerformanceRow[];
}

export interface PortfolioHealthResponse {
  asOf: string;
  totalMarketValue: number;
  positionCount: number;
  concentration: ConcentrationSection;
  etfLookThrough: EtfLookThroughSection;
  quadrant: QuadrantSection;
  stressTest: StressTestSection;
  pricePositions: PricePositionsSection;
  performance: PerformanceSection;
}

// Phase 2: Portfolio Insights (投資動態)
export interface TodayAttributionItem {
  symbol: string;
  name: string;
  todayPnl: number;
  changePercent: number;
  weightPercent: number;
}

export interface TodayPulseSection {
  upAssetPercent: number;
  downAssetPercent: number;
  totalMarketValue: number;
  peakRatioPercent: number;
  todayPnl: number;
  todayPnlPercent: number;
  indexChangePercent: number;
  vsIndexPercent: number;
  headline: string;
  attributions: TodayAttributionItem[];
}

export interface EquityCurvePoint {
  date: string;
  portfolioValue: number;
  portfolioReturnPercent: number;
  benchmarkReturnPercent: number;
  drawdownPercent: number;
}

export interface EquityCurveSection {
  currentDrawdownPercent: number;
  drawdownHeadline: string;
  drawdownAdvice: string;
  vsBenchmark1mPercent: number;
  vsBenchmarkHeadline: string;
  points: EquityCurvePoint[];
}

export interface DividendContributor {
  symbol: string;
  name: string;
  amount: number;
}

export interface DividendMonthBar {
  month: number;
  amount: number;
  contributors: DividendContributor[];
}

export interface DividendEventItem {
  symbol: string;
  name: string;
  exDate: string;
  cashPerShare: number;
  estimatedAmount: number;
}

export interface DividendForecastSection {
  estimatedAnnualTotal: number;
  monthlyAverage: number;
  portfolioYieldPercent: number;
  headline: string;
  monthlyBars: DividendMonthBar[];
  events: DividendEventItem[];
}

export interface RevenueHistoryPoint {
  yearMonth: string;
  revenueBillion: number;
  yoyPercent: number | null;
}

export interface HoldingRevenueItem {
  symbol: string;
  name: string;
  latestMonth: string;
  revenueBillion: number;
  yoyPercent: number | null;
  momPercent: number | null;
  growthStreakMonths: number;
  holdingPnlPercent: number;
  advice: string;
  history12m: RevenueHistoryPoint[];
}

export interface HoldingNewsItem {
  symbol: string;
  name: string;
  weightPercent: number;
  unrealizedPnlPercent: number;
  date: string;
  title: string;
  source: string;
  link: string;
}

export interface PortfolioInsightsResponse {
  asOf: string;
  todayPulse: TodayPulseSection;
  equityCurve: EquityCurveSection;
  dividends: DividendForecastSection;
  revenues: HoldingRevenueItem[];
  news: HoldingNewsItem[];
  reminders: string[];
}

export interface RecentViewEntry {
  count: number;
  lastViewedAt: string;
}

// Phase 4D: Daily Gemini Reports
export type ReportMarket = "TW" | "US";
export type ReportGenerator = "GEMINI" | "TEMPLATE";

export interface DailyReport {
  id: string;
  reportDate: string;
  market: ReportMarket;
  contentMd: string;
  dataSnapshot: unknown;
  generatedBy: ReportGenerator;
  createdAt: string;
}

// Quant Terminal: Heavyweights & Sector Flows
export interface HeavyweightItem {
  symbol: string;
  name: string;
  sector: string;
  weightPercent: number;
  price: number;
  change: number;
  changePercent: number;
  volume: number;
  turnoverBillion: number;
  contributionPoints: number;
  source?: string;
}

export interface HeavyweightsResponse {
  timestamp: string;
  indexPrice: number;
  indexChange: number;
  indexChangePercent: number;
  totalContribution: number;
  upCount: number;
  downCount: number;
  flatCount: number;
  items: HeavyweightItem[];
}

export type SectorQuadrant = "SURGE" | "ROTATE" | "WATCH" | "EBB";

export interface SectorTopStock {
  symbol: string;
  name: string;
  price: number;
  changePercent: number;
  flowBillion: number;
}

export interface SectorFlowItem {
  sector: string;
  category: string;
  netFlowBillion: number;
  momentumBillion: number;
  avgChangePercent: number;
  upCount: number;
  downCount: number;
  quadrant: SectorQuadrant;
  topStocks: SectorTopStock[];
}

export interface SectorFlowsResponse {
  timestamp: string;
  tradeDate: string;
  sectors: SectorFlowItem[];
}

export type MarketNewsCategory = "ALL" | "INTL" | "US" | "TW";
export type ProductFlowDirection = "BULLISH" | "BEARISH" | "NEUTRAL";

export interface MarketNewsItem {
  id: string;
  title: string;
  summary: string;
  category: "INTL" | "US" | "TW" | string;
  source: string;
  link: string;
  publishedAt: string;
}

export interface ProductFlowTheme {
  theme: string;
  direction: ProductFlowDirection;
  driver: string;
  supplyChainImpact: string;
  relatedSymbols: string[];
}

export interface MarketNewsBriefingResponse {
  asOf: string;
  generatedBy: "GEMINI" | "TEMPLATE" | string;
  headline: string;
  keyTakeaways: string[];
  productFlows: ProductFlowTheme[];
  news: MarketNewsItem[];
  sourcesUsed: string[];
}
