import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { useStore } from "../../store/useStore";
import { mkStock } from "../../test/fixtures";
import type {
  PortfolioHealthResponse,
  PortfolioInsightsResponse,
  PortfolioSummary,
  TradeRecord,
} from "../../types";
import { PortfolioPage } from "../../views/portfolio/PortfolioPage";

const MOCK_PORTFOLIO: PortfolioSummary = {
  asOf: "2026-12-07T08:00:00Z",
  totalMarketValue: 1_250_000,
  totalCost: 1_100_000,
  todayPnl: 18_500,
  todayPnlPercent: 1.5,
  unrealizedPnl: 150_000,
  unrealizedPnlPercent: 13.64,
  realizedPnl: 32_000,
  winningCount: 2,
  winningAmount: 170_000,
  losingCount: 1,
  losingAmount: -20_000,
  positions: [
    {
      symbol: "2330.TW",
      name: "台積電",
      market: "TWSE",
      currency: "TWD",
      quantity: 1000,
      avgCost: 900,
      currentPrice: 1070,
      prevClose: 1050,
      marketValue: 1_070_000,
      costBasis: 900_000,
      todayPnl: 20_000,
      todayPnlPercent: 1.9,
      unrealizedPnl: 170_000,
      unrealizedPnlPercent: 18.89,
      realizedPnl: 32_000,
    },
    {
      symbol: "AAPL",
      name: "Apple Inc.",
      market: "US",
      currency: "USD",
      quantity: 10,
      avgCost: 200,
      currentPrice: 180,
      prevClose: 181.5,
      marketValue: 180_000,
      costBasis: 200_000,
      todayPnl: -1_500,
      todayPnlPercent: -0.83,
      unrealizedPnl: -20_000,
      unrealizedPnlPercent: -10.0,
      realizedPnl: 0,
    },
  ],
};

const MOCK_TRADES: TradeRecord[] = [
  {
    id: "t-1",
    symbol: "2330.TW",
    name: "台積電",
    market: "TWSE",
    side: "BUY",
    quantity: 1000,
    price: 900,
    fee: 770,
    tax: 0,
    tradedAt: "2026-12-01T02:30:00Z",
    note: "分批佈局",
  },
];

const MOCK_HEALTH: PortfolioHealthResponse = {
  asOf: "2026-12-07T08:00:00Z",
  totalMarketValue: 1_250_000,
  positionCount: 3,
  concentration: {
    top3Percent: 77.2,
    restPercent: 22.8,
    topItems: [
      {
        symbol: "0056.TW",
        name: "元大高股息",
        weightPercent: 35.0,
        marketValue: 437_500,
      },
      {
        symbol: "0050.TW",
        name: "元大台灣50",
        weightPercent: 23.0,
        marketValue: 287_500,
      },
      {
        symbol: "006208.TW",
        name: "富邦台50",
        weightPercent: 19.2,
        marketValue: 240_000,
      },
    ],
    summary: "前 3 檔就占 77.2%，其餘 7 檔合起來才 22.8%",
    advice: "前三大部位高度集中，建議檢視重疊度並適度分散風險。",
  },
  etfLookThrough: {
    headline: "看透 ETF 後，台積電實際占你 31.5%",
    advice: "除了直接持股，你透過 0050 與 006208 間接持有大量台積電。",
    exposures: [
      {
        symbol: "2330.TW",
        name: "台積電",
        directPercent: 12.0,
        etfPercent: 19.5,
        totalPercent: 31.5,
        etfSources: ["0050.TW", "006208.TW"],
      },
      {
        symbol: "2317.TW",
        name: "鴻海",
        directPercent: 0,
        etfPercent: 4.8,
        totalPercent: 4.8,
        etfSources: ["0050.TW"],
      },
    ],
  },
  quadrant: {
    largeThresholdPercent: 14,
    largeWinningCount: 2,
    largeWinningAssetPercent: 58.0,
    dangerCount: 1,
    headline: "核心大部位多數獲利，但有 1 檔大部位落入危險注意區",
    points: [
      {
        symbol: "2330.TW",
        name: "台積電",
        weightPercent: 31.5,
        pnlPercent: 28.5,
        pnlAmount: 170_000,
        quadrant: "LARGE_WIN",
      },
      {
        symbol: "AAPL",
        name: "Apple Inc.",
        weightPercent: 16.0,
        pnlPercent: -10.0,
        pnlAmount: -20_000,
        quadrant: "LARGE_LOSS",
      },
    ],
  },
  stressTest: {
    headline: "如果台股明天跌 5%，你大約少 6.88 萬",
    twDrop5Impact: -68_800,
    twDrop10Impact: -137_600,
    portfolioBeta: 1.1,
    scenarios: [
      {
        label: "加權指數 -5%",
        sublabel: "依持股加權 Beta 估算單日震盪",
        impactAmount: -68_800,
        impactPercent: -5.5,
      },
      {
        label: "加權指數 -10%",
        sublabel: "大盤重挫 10% 系統性修正情境",
        impactAmount: -137_600,
        impactPercent: -11.0,
      },
      {
        label: "台積電單日 -5%（含 ETF 穿透）",
        sublabel: "計入直接持股與 ETF 穿透權重",
        impactAmount: -19_688,
        impactPercent: -1.58,
      },
    ],
  },
  pricePositions: {
    pullbackCount: 1,
    belowMa20Count: 1,
    headline: "1 檔離高點超過 15%、1 檔跌破 20 日線",
    items: [
      {
        symbol: "AAPL",
        name: "Apple Inc.",
        price: 180,
        changePercent: -0.83,
        drawdownFrom52wHighPercent: 20.0,
        belowMa20: true,
        belowMa60: true,
        monthChangePercent: -6.4,
        tags: ["回落", "破線"],
        advice: "離一年高點還差 20%、跌破 20/60 日線，走勢偏弱；別急著攤平",
        sparkline: [195, 192, 190, 187, 184, 182, 180],
      },
      {
        symbol: "2330.TW",
        name: "台積電",
        price: 1070,
        changePercent: 1.9,
        drawdownFrom52wHighPercent: 1.5,
        belowMa20: false,
        belowMa60: false,
        monthChangePercent: 8.2,
        tags: ["強勢"],
        advice: "站穩所有均線且逼近波段高點，趨勢偏多可續抱觀察。",
        sparkline: [990, 1005, 1020, 1030, 1045, 1055, 1070],
      },
    ],
  },
  performance: {
    headline: "近一月持股多數領先加權指數",
    rows: [
      {
        symbol: "^TWII",
        name: "加權指數（基準）",
        isBenchmark: true,
        week1: 1.2,
        month1: 3.5,
        quarter1: 8.4,
      },
      {
        symbol: "2330.TW",
        name: "台積電",
        isBenchmark: false,
        week1: 2.8,
        month1: 8.2,
        quarter1: 18.5,
      },
      {
        symbol: "AAPL",
        name: "Apple Inc.",
        isBenchmark: false,
        week1: -1.1,
        month1: -6.4,
        quarter1: -4.2,
      },
    ],
  },
};

const MOCK_INSIGHTS: PortfolioInsightsResponse = {
  asOf: "2026-12-07T08:00:00Z",
  todayPulse: {
    upAssetPercent: 78.5,
    downAssetPercent: 21.5,
    totalMarketValue: 1_250_000,
    peakRatioPercent: 96.4,
    todayPnl: 18_500,
    todayPnlPercent: 1.5,
    indexChangePercent: 0.65,
    vsIndexPercent: 0.85,
    headline: "今天超過七成持股走揚，台積電領軍讓你的資產跑贏大盤 +0.85%",
    attributions: [
      {
        symbol: "2330.TW",
        name: "台積電",
        todayPnl: 20_000,
        changePercent: 1.9,
        weightPercent: 85.6,
      },
      {
        symbol: "AAPL",
        name: "Apple Inc.",
        todayPnl: -1_500,
        changePercent: -0.83,
        weightPercent: 14.4,
      },
    ],
  },
  equityCurve: {
    currentDrawdownPercent: -3.6,
    drawdownHeadline: "目前距離今年資產高點僅回撤 -3.6%，屬健康整理區間",
    drawdownAdvice: "回撤幅度溫和且仍守住季線，無須過度恐慌砍倉。",
    vsBenchmark1mPercent: 2.4,
    vsBenchmarkHeadline: "近一月你的資產領先加權指數 +2.4%",
    points: [
      {
        date: "2026-11-01",
        portfolioValue: 1_180_000,
        portfolioReturnPercent: 0,
        benchmarkReturnPercent: 0,
        drawdownPercent: -1.2,
      },
      {
        date: "2026-11-15",
        portfolioValue: 1_230_000,
        portfolioReturnPercent: 4.2,
        benchmarkReturnPercent: 2.1,
        drawdownPercent: 0,
      },
      {
        date: "2026-12-07",
        portfolioValue: 1_250_000,
        portfolioReturnPercent: 5.9,
        benchmarkReturnPercent: 3.5,
        drawdownPercent: -3.6,
      },
    ],
  },
  dividends: {
    estimatedAnnualTotal: 62_400,
    monthlyAverage: 5_200,
    portfolioYieldPercent: 4.99,
    headline: "今年約領 NT$6.2 萬，平均每月 NT$5,200",
    monthlyBars: [
      {
        month: 3,
        amount: 15_000,
        contributors: [{ symbol: "2330.TW", name: "台積電", amount: 15_000 }],
      },
      {
        month: 7,
        amount: 32_400,
        contributors: [
          { symbol: "0056.TW", name: "元大高股息", amount: 22_400 },
          { symbol: "2330.TW", name: "台積電", amount: 10_000 },
        ],
      },
      {
        month: 10,
        amount: 15_000,
        contributors: [{ symbol: "2330.TW", name: "台積電", amount: 15_000 }],
      },
    ],
    events: [
      {
        symbol: "2330.TW",
        name: "台積電",
        exDate: "2026-12-18",
        cashPerShare: 4.5,
        estimatedAmount: 4_500,
      },
    ],
  },
  revenues: [
    {
      symbol: "2330.TW",
      name: "台積電",
      latestMonth: "2026-11",
      revenueBillion: 285.4,
      yoyPercent: 34.2,
      momPercent: 4.8,
      growthStreakMonths: 9,
      holdingPnlPercent: 18.89,
      advice: "營收連續 9 個月雙位數成長且帳上獲利穩健，基本面動能強勁。",
      history12m: [
        { yearMonth: "2026-09", revenueBillion: 251.2, yoyPercent: 28.5 },
        { yearMonth: "2026-10", revenueBillion: 272.3, yoyPercent: 31.0 },
        { yearMonth: "2026-11", revenueBillion: 285.4, yoyPercent: 34.2 },
      ],
    },
    {
      symbol: "2317.TW",
      name: "鴻海",
      latestMonth: "2026-11",
      revenueBillion: 672.1,
      yoyPercent: 12.5,
      momPercent: -1.2,
      growthStreakMonths: 4,
      holdingPnlPercent: 6.4,
      advice: "旺季拉貨支撐年增表現，可續觀察 AI 伺服器出貨節奏。",
      history12m: [
        { yearMonth: "2026-10", revenueBillion: 680.3, yoyPercent: 10.1 },
        { yearMonth: "2026-11", revenueBillion: 672.1, yoyPercent: 12.5 },
      ],
    },
  ],
  news: [
    {
      symbol: "2330.TW",
      name: "台積電",
      weightPercent: 85.6,
      unrealizedPnlPercent: 18.89,
      date: "2026-12-07",
      title: "台積電 2 奈米產能爆滿，法人上調明年資本支出預期",
      source: "經濟日報",
      link: "https://example.com/news/2330",
    },
  ],
  reminders: [
    "台積電今日上漲 +1.90%，單日貢獻 +NT$ 20,000",
    "Apple Inc. 跌破 20 日均線，留意支撐變化",
    "台積電將於 2026-12-18 除息，預估領息 NT$ 4,500",
  ],
};

describe("PortfolioPage", () => {
  beforeEach(() => {
    localStorage.removeItem("pulsetrade:portfolioPnlMode");
    useStore.setState({
      activeTab: "portfolio",
      selected: "2330.TW",
      authToken: "test-admin-jwt",
      authRole: "ROLE_ADMIN",
      authUsername: "admin",
      authReady: true,
      recentViews: {
        "2330.TW": { count: 5, lastViewedAt: "2026-12-07T07:50:00Z" },
        "0050.TW": { count: 2, lastViewedAt: "2026-12-07T07:30:00Z" },
      },
      stocks: [
        mkStock("2330.TW", "台積電", { market: "TWSE", currency: "TWD" }),
        mkStock("0050.TW", "元大台灣50", {
          market: "TWSE",
          currency: "TWD",
          type: "ETF",
        }),
      ],
    });
    vi.spyOn(api, "portfolio").mockResolvedValue(MOCK_PORTFOLIO);
    vi.spyOn(api, "trades").mockResolvedValue(MOCK_TRADES);
    vi.spyOn(api, "portfolioHealth").mockResolvedValue(MOCK_HEALTH);
    vi.spyOn(api, "portfolioInsights").mockResolvedValue(MOCK_INSIGHTS);
    vi.spyOn(api, "stocks").mockResolvedValue([
      mkStock("2330.TW", "台積電", { market: "TWSE", currency: "TWD" }),
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders KPI cards, donut stats, and positions table", async () => {
    render(<PortfolioPage />);

    await waitFor(() => {
      expect(screen.getByText("1,250,000")).toBeInTheDocument();
    });

    expect(screen.getAllByText("今日損益").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("+18,500")).toBeInTheDocument();
    expect(screen.getByText("+150,000")).toBeInTheDocument();
    expect(screen.getByText("+32,000")).toBeInTheDocument();
    expect(screen.getByText("2 檔")).toBeInTheDocument();
    expect(screen.getByText("1 檔")).toBeInTheDocument();
    expect(screen.getByText("2330.TW")).toBeInTheDocument();
    expect(screen.getByText("台積電")).toBeInTheDocument();
    expect(screen.getByText("AAPL")).toBeInTheDocument();
  });

  it("navigates to live view when clicking a position row", async () => {
    render(<PortfolioPage />);

    await waitFor(() => {
      expect(screen.getByText("AAPL")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByText("AAPL"));
    expect(useStore.getState().selected).toBe("AAPL");
    expect(useStore.getState().activeTab).toBe("live");
  });

  it("opens add trade form, submits trade, and refreshes portfolio & trades", async () => {
    const createSpy = vi.spyOn(api, "createTrade").mockResolvedValue({
      id: "t-2",
      symbol: "2330.TW",
      name: "台積電",
      market: "TWSE",
      side: "BUY",
      quantity: 2000,
      price: 980,
      fee: 1676,
      tax: 0,
      tradedAt: "2026-12-07T08:00:00Z",
      note: "加碼",
    });

    render(<PortfolioPage />);
    await waitFor(() => {
      expect(screen.getByText("2330.TW")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "+ 新增交易" }));

    fireEvent.change(screen.getByLabelText("股票代號 / 名稱"), {
      target: { value: "2330.TW" },
    });
    fireEvent.click(screen.getByRole("button", { name: "2 張" }));
    fireEvent.change(screen.getByLabelText("成交價"), {
      target: { value: "980" },
    });
    fireEvent.change(screen.getByLabelText("備註（選填）"), {
      target: { value: "加碼" },
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "確認新增交易" }));
    });

    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        symbol: "2330.TW",
        side: "BUY",
        quantity: 2000,
        price: 980,
        note: "加碼",
      }),
    );
    expect(api.portfolio).toHaveBeenCalledTimes(2);
    expect(api.trades).toHaveBeenCalledTimes(2);
  });

  it("switches to trades history tab and deletes a trade", async () => {
    const deleteSpy = vi.spyOn(api, "deleteTrade").mockResolvedValue(undefined);

    render(<PortfolioPage />);
    await waitFor(() => {
      expect(screen.getByText("2330.TW")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("tab", { name: /歷史交易明細/ }));
    expect(screen.getByText("分批佈局")).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "刪除 2330.TW 交易紀錄" }),
      );
    });

    expect(deleteSpy).toHaveBeenCalledWith("t-1");
    expect(api.portfolio).toHaveBeenCalledTimes(2);
    expect(api.trades).toHaveBeenCalledTimes(2);
  });

  it("renders the 6-card 庫存健檢與指南 tab, supports filtering, sorting, and live jump", async () => {
    render(<PortfolioPage />);
    await waitFor(() => {
      expect(screen.getByText("2330.TW")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("tab", { name: /庫存健檢與指南/ }));

    // Verify all 6 card headlines render
    await waitFor(() => {
      expect(
        screen.getByText("前 3 檔就占 77.2%，其餘 7 檔合起來才 22.8%"),
      ).toBeInTheDocument();
    });
    expect(
      screen.getByText("看透 ETF 後，台積電實際占你 31.5%"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("核心大部位多數獲利，但有 1 檔大部位落入危險注意區"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("如果台股明天跌 5%，你大約少 6.88 萬"),
    ).toBeInTheDocument();
    expect(screen.getByText("組合加權 Beta 1.10")).toBeInTheDocument();
    expect(
      screen.getByText("1 檔離高點超過 15%、1 檔跌破 20 日線"),
    ).toBeInTheDocument();
    expect(screen.getByText("近一月持股多數領先加權指數")).toBeInTheDocument();
    expect(screen.getByText("加權指數（基準）")).toBeInTheDocument();
    expect(
      screen.getByText("台積電單日 -5%（含 ETF 穿透）"),
    ).toBeInTheDocument();

    // Quick-filter anchor pills narrow visible cards
    fireEvent.click(screen.getByRole("button", { name: "賺賠與壓力" }));
    expect(
      screen.getByText("如果台股明天跌 5%，你大約少 6.88 萬"),
    ).toBeInTheDocument();
    expect(
      screen.queryByText("前 3 檔就占 77.2%，其餘 7 檔合起來才 22.8%"),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "全部" }));
    expect(
      screen.getByText("前 3 檔就占 77.2%，其餘 7 檔合起來才 22.8%"),
    ).toBeInTheDocument();

    // Sortable performance table toggle
    fireEvent.click(screen.getByRole("button", { name: /近一週/ }));
    expect(screen.getByText("+2.80%")).toBeInTheDocument();

    // Clicking a price-position card jumps to live tab
    fireEvent.click(
      screen.getByText(
        "離一年高點還差 20%、跌破 20/60 日線，走勢偏弱；別急著攤平",
      ),
    );
    expect(useStore.getState().selected).toBe("AAPL");
    expect(useStore.getState().activeTab).toBe("live");
  });

  it("renders all 6 Phase 2 投資動態 cards and tracks recentViews on select", async () => {
    render(<PortfolioPage />);
    await waitFor(() => {
      expect(screen.getByText("2330.TW")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("tab", { name: /庫存健檢與指南/ }));

    // Card A: 今日庫存戰報 + 今日提醒 + 今日損益來源
    await waitFor(() => {
      expect(
        screen.getByText(
          "今天超過七成持股走揚，台積電領軍讓你的資產跑贏大盤 +0.85%",
        ),
      ).toBeInTheDocument();
    });
    expect(screen.getByText(/今日庫存戰報/)).toBeInTheDocument();
    expect(screen.getByText("🔔 今日提醒")).toBeInTheDocument();
    expect(screen.getByText("今日損益來源")).toBeInTheDocument();
    expect(
      screen.getByText("台積電今日上漲 +1.90%，單日貢獻 +NT$ 20,000"),
    ).toBeInTheDocument();

    // Card B: 資產 vs 大盤曲線 + 資產離高點多遠
    expect(screen.getByText(/資產 vs 大盤曲線/)).toBeInTheDocument();
    expect(
      screen.getByText("近一月你的資產領先加權指數 +2.4%"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("目前距離今年資產高點僅回撤 -3.6%，屬健康整理區間"),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "近一季" }));
    expect(screen.getByRole("button", { name: "近一季" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    // Card C: 持股股利與月配息預估
    expect(screen.getByText(/持股股利與月配息預估/)).toBeInTheDocument();
    expect(
      screen.getByText("今年約領 NT$6.2 萬，平均每月 NT$5,200"),
    ).toBeInTheDocument();

    // Card D: 持股月營收亮點掃描
    expect(screen.getByText(/持股月營收亮點掃描/)).toBeInTheDocument();
    expect(screen.getByText("🔥 連 9 個月成長")).toBeInTheDocument();
    expect(screen.getAllByText("285.40 億").length).toBeGreaterThanOrEqual(1);
    // Switch revenue stock selector to 鴻海
    fireEvent.click(screen.getByRole("button", { name: /鴻海.*\+12\.50%/ }));
    expect(screen.getAllByText("672.10 億").length).toBeGreaterThanOrEqual(1);

    // Card E: 持股專屬新聞
    expect(screen.getByText(/持股專屬新聞/)).toBeInTheDocument();
    const newsLink = screen.getByRole("link", {
      name: /台積電 2 奈米產能爆滿/,
    });
    expect(newsLink).toHaveAttribute("href", "https://example.com/news/2330");
    expect(newsLink).toHaveAttribute("target", "_blank");

    // Card F: 你常看的股票
    expect(screen.getByText(/你常看的股票/)).toBeInTheDocument();
    expect(screen.getByText("看過 5 次")).toBeInTheDocument();
    expect(screen.getByText("你已持有")).toBeInTheDocument();

    // Verify useStore.select increments recentViews and ignores empty strings
    act(() => {
      useStore.getState().select("2330.TW");
      useStore.getState().select("");
    });
    expect(useStore.getState().recentViews["2330.TW"].count).toBe(6);
    expect(useStore.getState().recentViews[""]).toBeUndefined();
  });

  it("shows login lock screen and does not fetch private portfolio when guest is not logged in", async () => {
    useStore.setState({
      authToken: null,
      authRole: "ROLE_GUEST",
      authUsername: "guest",
    });

    const portfolioSpy = vi.spyOn(api, "portfolio");
    const tradesSpy = vi.spyOn(api, "trades");

    render(<PortfolioPage />);

    expect(screen.getByText("私人庫存已鎖定")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "登入我的帳號檢視庫存" }),
    ).toBeInTheDocument();
    expect(portfolioSpy).not.toHaveBeenCalled();
    expect(tradesSpy).not.toHaveBeenCalled();
  });

  it("displays red-up ▲ / green-down ▼, stale degraded cache banner, and ex-dividend reference badge", async () => {
    const degradedPortfolio: PortfolioSummary = {
      ...MOCK_PORTFOLIO,
      positions: [
        {
          ...MOCK_PORTFOLIO.positions[0],
          quoteSource: "CACHE",
          stale: true,
          exDividendAdjusted: true,
          referencePrice: 1045.5,
          cashDividendToday: 4.5,
          quoteTimestamp: "2026-12-07T02:15:00Z",
        },
        {
          ...MOCK_PORTFOLIO.positions[1],
          quoteSource: "LIVE",
          stale: false,
        },
      ],
    };

    vi.spyOn(api, "portfolio").mockResolvedValue(degradedPortfolio);
    vi.spyOn(api, "trades").mockResolvedValue(MOCK_TRADES);
    vi.spyOn(api, "portfolioHealth").mockResolvedValue(MOCK_HEALTH);
    vi.spyOn(api, "portfolioInsights").mockResolvedValue(MOCK_INSIGHTS);

    render(<PortfolioPage />);

    expect(await screen.findByText("台積電")).toBeInTheDocument();
    expect(screen.getByText("快取(延遲)")).toBeInTheDocument();
    expect(screen.getByText("除息參考價")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      /目前有 1 檔持股使用延遲／快取報價（2330\.TW）/,
    );
    // Red-up ▲ and green-down ▼ indicators present
    expect(screen.getAllByText("▲").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("▼").length).toBeGreaterThanOrEqual(1);
  });

  it("blocks oversell on the frontend with a clear warning without calling createTrade", async () => {
    vi.spyOn(api, "portfolio").mockResolvedValue(MOCK_PORTFOLIO);
    vi.spyOn(api, "trades").mockResolvedValue(MOCK_TRADES);
    vi.spyOn(api, "portfolioHealth").mockResolvedValue(MOCK_HEALTH);
    vi.spyOn(api, "portfolioInsights").mockResolvedValue(MOCK_INSIGHTS);
    const createSpy = vi.spyOn(api, "createTrade");

    render(<PortfolioPage />);
    expect(await screen.findByText("台積電")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "+ 新增交易" }));
    fireEvent.change(screen.getByLabelText("股票代號 / 名稱"), {
      target: { value: "2330.TW" },
    });
    fireEvent.click(screen.getByRole("button", { name: "賣出 SELL" }));
    fireEvent.change(screen.getByLabelText("股數"), {
      target: { value: "5000" },
    });
    fireEvent.change(screen.getByLabelText("成交價"), {
      target: { value: "1080" },
    });

    fireEvent.click(screen.getByRole("button", { name: "確認新增交易" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /超過目前持有股數.*無法超賣/,
    );
    expect(createSpy).not.toHaveBeenCalled();
  });

  it("edits an existing trade record and calls updateTrade", async () => {
    vi.spyOn(api, "portfolio").mockResolvedValue(MOCK_PORTFOLIO);
    vi.spyOn(api, "trades").mockResolvedValue(MOCK_TRADES);
    vi.spyOn(api, "portfolioHealth").mockResolvedValue(MOCK_HEALTH);
    vi.spyOn(api, "portfolioInsights").mockResolvedValue(MOCK_INSIGHTS);
    const updateSpy = vi
      .spyOn(api, "updateTrade")
      .mockResolvedValue({ ...MOCK_TRADES[0], quantity: 1200, price: 960 });

    render(<PortfolioPage />);
    expect(await screen.findByText("台積電")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /歷史交易明細/ }));
    fireEvent.click(
      screen.getByRole("button", { name: "編輯 2330.TW 交易紀錄" }),
    );

    expect(screen.getByText("編輯買賣交易紀錄")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("股數"), {
      target: { value: "1200" },
    });
    fireEvent.change(screen.getByLabelText("成交價"), {
      target: { value: "960" },
    });
    fireEvent.click(screen.getByRole("button", { name: "儲存變更" }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith(
        "t-1",
        expect.objectContaining({
          symbol: "2330.TW",
          side: "BUY",
          quantity: 1200,
          price: 960,
        }),
      );
    });
  });

  it("forces live quote refresh on button click and toggles gross vs net PnL display", async () => {
    const portfolioSpy = vi
      .spyOn(api, "portfolio")
      .mockResolvedValue(MOCK_PORTFOLIO);
    vi.spyOn(api, "trades").mockResolvedValue(MOCK_TRADES);
    vi.spyOn(api, "portfolioHealth").mockResolvedValue(MOCK_HEALTH);
    vi.spyOn(api, "portfolioInsights").mockResolvedValue(MOCK_INSIGHTS);

    render(<PortfolioPage />);
    expect(await screen.findByText("台積電")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "帳面損益（同籌碼K線）" }),
    );
    expect(screen.getByText("累積帳面損益")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "↻ 即時更新" }));
    await waitFor(() => {
      expect(portfolioSpy).toHaveBeenCalledWith(true);
    });
  });

  it("shows neutral loading skeleton instead of locked screen while authReady is false", () => {
    useStore.setState({
      authToken: "stored-jwt",
      authRole: "ROLE_GUEST",
      authUsername: null,
      authReady: false,
    });
    const portfolioSpy = vi.spyOn(api, "portfolio");

    render(<PortfolioPage />);

    expect(
      screen.getByRole("status", { name: "驗證登入狀態中…" }),
    ).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("私人庫存已鎖定")).not.toBeInTheDocument();
    expect(portfolioSpy).not.toHaveBeenCalled();
  });

  it("persists pnlMode selection in localStorage across remounts", async () => {
    vi.spyOn(api, "portfolio").mockResolvedValue(MOCK_PORTFOLIO);
    vi.spyOn(api, "trades").mockResolvedValue(MOCK_TRADES);
    vi.spyOn(api, "portfolioHealth").mockResolvedValue(MOCK_HEALTH);
    vi.spyOn(api, "portfolioInsights").mockResolvedValue(MOCK_INSIGHTS);

    const { unmount } = render(<PortfolioPage />);
    expect(await screen.findByText("台積電")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "帳面損益（同籌碼K線）" }),
    );
    expect(localStorage.getItem("pulsetrade:portfolioPnlMode")).toBe("gross");
    expect(screen.getByText("累積帳面損益")).toBeInTheDocument();

    unmount();

    // Remount simulates page reload -> should keep "gross" mode
    render(<PortfolioPage />);
    expect(await screen.findByText("累積帳面損益")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "帳面損益（同籌碼K線）" }),
    ).toHaveAttribute("aria-pressed", "true");
  });

  it("renders height-preserving skeleton while initial portfolio data is loading", async () => {
    let resolvePortfolio!: (v: PortfolioSummary) => void;
    vi.spyOn(api, "portfolio").mockImplementation(
      () =>
        new Promise<PortfolioSummary>((resolve) => {
          resolvePortfolio = resolve;
        }),
    );
    vi.spyOn(api, "trades").mockResolvedValue(MOCK_TRADES);
    vi.spyOn(api, "portfolioHealth").mockResolvedValue(MOCK_HEALTH);
    vi.spyOn(api, "portfolioInsights").mockResolvedValue(MOCK_INSIGHTS);

    render(<PortfolioPage />);

    expect(
      screen.getByRole("status", { name: "載入最新庫存與損益中…" }),
    ).toHaveAttribute("aria-busy", "true");

    act(() => {
      resolvePortfolio(MOCK_PORTFOLIO);
    });

    expect(await screen.findByText("台積電")).toBeInTheDocument();
    expect(
      screen.queryByRole("status", { name: "載入最新庫存與損益中…" }),
    ).not.toBeInTheDocument();
  });
});
