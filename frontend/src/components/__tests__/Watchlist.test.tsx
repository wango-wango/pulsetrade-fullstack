import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { useStore } from "../../store/useStore";
import { mkQuote, mkStock } from "../../test/fixtures";
import { Watchlist } from "../../views/portfolio/Watchlist";

describe("Watchlist search, sparkline, degraded cache, and multi-watchlist", () => {
  beforeEach(() => {
    vi.spyOn(api, "quote").mockResolvedValue(mkQuote());
    vi.spyOn(api, "stocks").mockResolvedValue([]);
    useStore.setState({
      stocks: [
        mkStock("AAPL", "Apple Inc.", { market: "US" }),
        mkStock("MSFT", "Microsoft Corp.", { market: "US" }),
        mkStock("TSLA", "Tesla Inc.", { market: "US" }),
        mkStock("2330", "台積電", {
          market: "TWSE",
          currency: "TWD",
          priceScale: 2,
        }),
      ],
      watchlists: [],
      activeWatchlistId: null,
      watchlist: ["MSFT"],
      quotes: {
        MSFT: mkQuote({
          symbol: "MSFT",
          price: 420.5,
          change: 3.5,
          changePercent: 0.84,
          source: "CLOSE",
          stale: false,
        }),
      },
      liveTicks: {},
      flashes: {},
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it("lists all symbols initially with market, source badges, and mini sparklines", () => {
    render(<Watchlist />);
    expect(screen.getByText("AAPL")).toBeInTheDocument();
    expect(screen.getByText("MSFT")).toBeInTheDocument();
    expect(screen.getByText("TSLA")).toBeInTheDocument();
    expect(screen.getByText("2330")).toBeInTheDocument();
    expect(screen.getByText("上市")).toBeInTheDocument();
    expect(screen.getByText("收盤")).toBeInTheDocument();
    expect(screen.getByText("自選股 (1)")).toBeInTheDocument();
    expect(screen.getAllByLabelText("迷你走勢").length).toBeGreaterThanOrEqual(
      1,
    );
  });

  it("shows degraded cache banner, stale badge, and red-up ▲ / green-down ▼ indicators", () => {
    useStore.setState({
      watchlist: ["2330", "MSFT"],
      quotes: {
        "2330": mkQuote({
          symbol: "2330",
          price: 1060,
          prevClose: 1050,
          open: 1055,
          high: 1065,
          low: 1050,
          change: 10,
          changePercent: 0.95,
          source: "LIVE",
          stale: false,
        }),
        MSFT: mkQuote({
          symbol: "MSFT",
          price: 415.0,
          prevClose: 420.0,
          open: 419.0,
          high: 421.0,
          low: 414.0,
          change: -5.0,
          changePercent: -1.19,
          source: "CACHE",
          stale: true,
        }),
      },
    });

    render(<Watchlist />);

    // Degraded cache notice banner rendered
    expect(screen.getByRole("status")).toHaveTextContent(
      /目前有 1 檔自選股使用快取／降級報價（延遲資料）/,
    );
    expect(screen.getByText("快取(延遲)")).toBeInTheDocument();

    // Red-up ▲ for 2330, green-down ▼ for MSFT
    expect(screen.getByText("1,060.00")).toHaveClass("text-up");
    expect(screen.getByText("▲")).toBeInTheDocument();
    expect(screen.getByText("415.00")).toHaveClass("text-down");
    expect(screen.getByText("▼")).toBeInTheDocument();
  });

  it("filters locally by symbol, case-insensitively", () => {
    render(<Watchlist />);
    fireEvent.change(screen.getByLabelText("搜尋股票"), {
      target: { value: "tsl" },
    });
    expect(screen.getByText("TSLA")).toBeInTheDocument();
    expect(screen.queryByText("AAPL")).not.toBeInTheDocument();
    expect(screen.queryByText("MSFT")).not.toBeInTheDocument();
  });

  it("filters locally by company name", () => {
    render(<Watchlist />);
    fireEvent.change(screen.getByLabelText("搜尋股票"), {
      target: { value: "microsoft" },
    });
    expect(screen.getByText("MSFT")).toBeInTheDocument();
    expect(screen.queryByText("AAPL")).not.toBeInTheDocument();
    expect(screen.getByText("自選股 (1)")).toBeInTheDocument();
  });

  it("queries backend /api/v1/stocks after 250ms debounce and shows results", async () => {
    vi.useFakeTimers();
    const stocksSpy = vi.spyOn(api, "stocks").mockResolvedValue([
      mkStock("6488", "環球晶", {
        market: "TPEX",
        currency: "TWD",
        priceScale: 2,
      }),
    ]);

    render(<Watchlist />);
    fireEvent.change(screen.getByLabelText("搜尋股票"), {
      target: { value: "6488" },
    });

    expect(stocksSpy).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(250);
    });

    expect(stocksSpy).toHaveBeenCalledWith({ q: "6488", limit: 50 });
    expect(screen.getByText("6488")).toBeInTheDocument();
    expect(screen.getByText("環球晶")).toBeInTheDocument();
    expect(screen.getByText("上櫃")).toBeInTheDocument();
  });

  it("switches between multiple watchlists", () => {
    useStore.getState().setWatchlists([
      {
        id: "w1",
        name: "自選股清單 1",
        items: [{ symbol: "2330", position: 0, addedAt: "" }],
      },
      {
        id: "w2",
        name: "自選股清單 2",
        items: [{ symbol: "AAPL", position: 0, addedAt: "" }],
      },
    ]);

    render(<Watchlist />);
    expect(screen.getByText("自選股清單 1 (1)")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "自選股清單 2" }));
    expect(screen.getByText("自選股清單 2 (1)")).toBeInTheDocument();
  });
});
