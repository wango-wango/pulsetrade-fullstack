import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { useStore } from "../../store/useStore";
import { mkQuote, mkStock } from "../../test/fixtures";
import { LivePage } from "../../views/stock/LivePage";

describe("LivePage", () => {
  beforeEach(() => {
    vi.spyOn(api, "depth").mockResolvedValue({
      symbol: "2330.TW",
      timestamp: "2026-12-07T01:30:00Z",
      bids: [
        { price: 1050, size: 120 },
        { price: 1045, size: 80 },
      ],
      asks: [
        { price: 1055, size: 100 },
        { price: 1060, size: 100 },
      ],
    });
    vi.spyOn(api, "candles").mockResolvedValue({
      symbol: "2330.TW",
      interval: "15m",
      count: 2,
      candles: [
        {
          time: 1765070100,
          open: 1040,
          high: 1050,
          low: 1038,
          close: 1045,
          volume: 500000,
        },
        {
          time: 1765071000,
          open: 1045,
          high: 1055,
          low: 1044,
          close: 1050,
          volume: 700000,
        },
      ],
    });
    vi.spyOn(api, "quote").mockResolvedValue(
      mkQuote({
        symbol: "2330.TW",
        price: 1055,
        bid: 1050,
        ask: 1055,
        open: 1040,
        high: 1060,
        low: 1038,
        prevClose: 1035,
        change: 20,
        changePercent: 1.93,
        volume: 12500000,
        source: "FUBON_NEO",
      }),
    );

    useStore.setState({
      selected: "2330.TW",
      stocks: [
        mkStock("2330.TW", "台積電", {
          market: "TWSE",
          currency: "TWD",
          priceScale: 0,
        }),
        mkStock("NVDA", "NVIDIA Corp.", {
          market: "US",
          currency: "USD",
          priceScale: 2,
        }),
      ],
      quotes: {
        "2330.TW": mkQuote({
          symbol: "2330.TW",
          seq: 1,
          price: 1055,
          bid: 1050,
          ask: 1055,
          open: 1040,
          high: 1060,
          low: 1038,
          prevClose: 1035,
          change: 20,
          changePercent: 1.93,
          volume: 12500000,
          source: "FUBON_NEO",
        }),
      },
      flashes: {},
      liveTicks: {
        "2330.TW": [
          {
            time: 1765071100000,
            timestamp: "2026-12-07T01:31:40Z",
            price: 1050,
            bid: 1050,
            ask: 1055,
            volume: 12000000,
            tickVol: 200000,
            side: "inner",
          },
          {
            time: 1765071160000,
            timestamp: "2026-12-07T01:32:40Z",
            price: 1055,
            bid: 1050,
            ask: 1055,
            volume: 12500000,
            tickVol: 500000,
            side: "outer",
          },
        ],
      },
      depth: null,
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("renders summary strip, intraday chart, inner/outer bar, order book, tick tape, and price-volume table", async () => {
    render(<LivePage symbol="2330.TW" />);

    expect(screen.getByText("2330.TW")).toBeInTheDocument();
    expect(screen.getByText("台積電")).toBeInTheDocument();
    expect(screen.getByText("富邦即時")).toBeInTheDocument();
    expect(screen.getByText("12,500 張")).toBeInTheDocument();

    expect(screen.getByText("盤中即時走勢圖")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: "盤中即時走勢圖" }),
    ).toBeInTheDocument();
    expect(screen.getByText("內外盤比")).toBeInTheDocument();
    expect(screen.getByText("即時逐筆累計")).toBeInTheDocument();
    expect(screen.getByText("即時五檔委託簿")).toBeInTheDocument();
    expect(screen.getByText("即時逐筆成交明細")).toBeInTheDocument();
    expect(screen.getByText("分價量表")).toBeInTheDocument();
    expect(screen.getByText("現")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText(/總委買 200 \(50%\)/)).toBeInTheDocument();
      expect(screen.getByText(/\(50%\) 200 總委賣/)).toBeInTheDocument();
    });
  });

  it("displays share volume unit for US stocks", () => {
    useStore.setState((s) => ({
      selected: "NVDA",
      quotes: {
        ...s.quotes,
        NVDA: mkQuote({
          symbol: "NVDA",
          price: 142.5,
          open: 140.0,
          high: 143.2,
          low: 139.8,
          prevClose: 139.5,
          change: 3.0,
          changePercent: 2.15,
          volume: 42500,
          source: "LIVE",
        }),
      },
    }));

    render(<LivePage symbol="NVDA" />);
    expect(screen.getByText("NVDA")).toBeInTheDocument();
    expect(screen.getByText("NVIDIA Corp.")).toBeInTheDocument();
    expect(screen.getByText("美股")).toBeInTheDocument();
    expect(screen.getByText("42,500 股")).toBeInTheDocument();
  });
});
