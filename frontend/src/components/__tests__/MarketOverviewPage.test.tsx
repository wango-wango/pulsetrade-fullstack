import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api";
import { useStore } from "../../store/useStore";
import { mkMarketsOverview } from "../../test/fixtures";
import { MarketOverviewPage } from "../../views/market/MarketOverviewPage";

vi.mock("../../components/ChartPanel", () => ({
  ChartPanel: ({
    symbolOverride,
    titleOverride,
  }: {
    symbolOverride?: string;
    titleOverride?: string;
  }) => (
    <div data-testid="mock-chart">
      {symbolOverride} - {titleOverride}
    </div>
  ),
}));

describe("MarketOverviewPage", () => {
  beforeEach(() => {
    useStore.setState({
      marketsOverview: mkMarketsOverview(),
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders Taiwan indices with red-up ▲ / green-down ▼ indicators and data timestamps", () => {
    render(<MarketOverviewPage />);
    expect(screen.getByText("加權指數")).toBeInTheDocument();
    expect(screen.getByText("櫃買指數")).toBeInTheDocument();
    expect(screen.getByText("23,150.25")).toBeInTheDocument();

    // Positive TWII uses text-up + ▲; negative TWOII uses text-down + ▼
    const twiiPrice = screen.getByText("23,150.25");
    expect(twiiPrice).toHaveClass("text-up");
    expect(screen.getByText("▲")).toBeInTheDocument();

    const twoiiPrice = screen.getByText("258.40");
    expect(twoiiPrice).toHaveClass("text-down");
    expect(screen.getByText("▼")).toBeInTheDocument();

    // Data timestamp rendered in header and index cards
    expect(screen.getAllByText(/資料時間/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByTestId("mock-chart")).toHaveTextContent(
      "^TWII - 加權指數",
    );
  });

  it("switches chart when clicking another index card", () => {
    render(<MarketOverviewPage />);
    fireEvent.click(screen.getByText("櫃買指數"));
    expect(screen.getByTestId("mock-chart")).toHaveTextContent(
      "^TWOII - 櫃買指數",
    );
  });

  it("switches between 台灣指數, 美股行情, and 國際股市 and displays stale degraded banner", () => {
    render(<MarketOverviewPage />);

    fireEvent.click(screen.getByRole("button", { name: "美股行情" }));
    expect(screen.getByText("S&P 500")).toBeInTheDocument();
    expect(screen.getByText("NASDAQ")).toBeInTheDocument();
    expect(screen.getByText("快取(延遲)")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent(
      /延遲／快取降級資料.*S&P 500/,
    );
    expect(screen.getByTestId("mock-chart")).toHaveTextContent("SPX - S&P 500");

    fireEvent.click(screen.getByRole("button", { name: "國際股市" }));
    expect(screen.getByText("日經 225")).toBeInTheDocument();
    expect(screen.getByTestId("mock-chart")).toHaveTextContent(
      "N225 - 日經 225",
    );
  });

  it("fetches marketsOverview on mount when store is empty", async () => {
    useStore.setState({ marketsOverview: null });
    const spy = vi
      .spyOn(api, "marketsOverview")
      .mockResolvedValue(mkMarketsOverview());

    render(<MarketOverviewPage />);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("加權指數")).toBeInTheDocument();
  });

  it("renders 3-column primary cards, 焦點快報 banner jumping to news, and secondary futures list", async () => {
    const base = mkMarketsOverview();
    useStore.setState({
      activeTab: "markets",
      marketsOverview: {
        ...base,
        tw: [
          ...base.tw,
          {
            symbol: "TXF-N",
            name: "台指電子盤",
            region: "tw",
            price: 38772,
            change: 235,
            changePercent: 0.61,
            open: 38550,
            high: 38800,
            low: 38500,
            prevClose: 38537,
            volume: 12000,
            timestamp: "2026-12-17T08:50:00Z",
            source: "LIVE",
            stale: false,
          },
          {
            symbol: "^TWELEC",
            name: "電子指數",
            region: "tw",
            price: 2381.2,
            change: 92.04,
            changePercent: 4.02,
            open: 2300,
            high: 2390,
            low: 2295,
            prevClose: 2289.16,
            volume: 0,
            timestamp: "2026-12-17T05:30:00Z",
            source: "CLOSE",
            stale: false,
          },
          {
            symbol: "TXF",
            name: "台指期貨",
            region: "tw",
            price: 38529,
            change: 1615,
            changePercent: 4.38,
            open: 38089,
            high: 38575,
            low: 37651,
            prevClose: 36914,
            volume: 101437,
            timestamp: "2026-12-17T05:45:00Z",
            source: "CLOSE",
            stale: false,
          },
          {
            symbol: "SGX-TWN",
            name: "新加坡富台期指",
            region: "tw",
            price: 0,
            change: 0,
            changePercent: 0,
            open: 0,
            high: 0,
            low: 0,
            prevClose: 0,
            volume: 0,
            timestamp: "2026-12-17T08:50:00Z",
            source: "DB",
            stale: true,
          },
        ],
      },
    });
    vi.spyOn(api, "marketNews").mockResolvedValue({
      asOf: "2026-12-17T08:50:00Z",
      generatedBy: "TEMPLATE",
      headline: "AI 基建超級循環 三檔美股受惠",
      keyTakeaways: [],
      productFlows: [],
      news: [],
      sourcesUsed: [],
    });

    render(<MarketOverviewPage />);

    expect(screen.getByText("台指電子盤")).toBeInTheDocument();
    expect(screen.getByText("電子指數")).toBeInTheDocument();
    expect(screen.getByText("台指期貨")).toBeInTheDocument();
    expect(screen.getByText("新加坡富台期指")).toBeInTheDocument();
    expect(screen.getByText("暫無即時源")).toBeInTheDocument();
    expect(
      await screen.findByText("AI 基建超級循環 三檔美股受惠"),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /焦點快報/ }));
    expect(useStore.getState().activeTab).toBe("news");
  });
});
