import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { useStore } from "../../store/useStore";
import { mkMarketsOverview } from "../../test/fixtures";
import { MarketOverviewPage } from "../../views/market/MarketOverviewPage";

vi.mock("../ChartPanel", () => ({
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

  it("renders Taiwan indices by default and displays chart for first index", () => {
    render(<MarketOverviewPage />);
    expect(screen.getByText("加權指數")).toBeInTheDocument();
    expect(screen.getByText("櫃買指數")).toBeInTheDocument();
    expect(screen.getByText("23,150.25")).toBeInTheDocument();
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

  it("switches between 台灣指數, 美股行情, and 國際股市 sub-tabs", () => {
    render(<MarketOverviewPage />);

    fireEvent.click(screen.getByRole("button", { name: "美股行情" }));
    expect(screen.getByText("S&P 500")).toBeInTheDocument();
    expect(screen.getByText("NASDAQ")).toBeInTheDocument();
    expect(screen.getByText("快取(延遲)")).toBeInTheDocument();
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
});
