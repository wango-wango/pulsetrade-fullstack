import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { useStore } from "../../store/useStore";
import type { HeavyweightsResponse } from "../../types";
import { HeavyweightsPage } from "../../views/market/HeavyweightsPage";

function mkHeavyweights(): HeavyweightsResponse {
  return {
    timestamp: "2026-12-07T04:30:00Z",
    indexPrice: 23456.78,
    indexChange: 185.42,
    indexChangePercent: 0.8,
    totalContribution: 142.35,
    upCount: 7,
    downCount: 2,
    flatCount: 1,
    items: [
      {
        symbol: "2330.TW",
        name: "台積電",
        sector: "半導體",
        weightPercent: 35.2,
        price: 1085,
        change: 20,
        changePercent: 1.88,
        volume: 35000000,
        turnoverBillion: 38.2,
        contributionPoints: 162.5,
        source: "LIVE",
      },
      {
        symbol: "2317.TW",
        name: "鴻海",
        sector: "其他電子",
        weightPercent: 4.1,
        price: 215,
        change: -3.5,
        changePercent: -1.6,
        volume: 42000000,
        turnoverBillion: 9.1,
        contributionPoints: -18.4,
        source: "LIVE",
      },
      {
        symbol: "2454.TW",
        name: "聯發科",
        sector: "半導體",
        weightPercent: 3.3,
        price: 1380,
        change: 15,
        changePercent: 1.1,
        volume: 6500000,
        turnoverBillion: 8.9,
        contributionPoints: 11.2,
        source: "LIVE",
      },
    ],
  };
}

describe("HeavyweightsPage", () => {
  beforeEach(() => {
    useStore.setState({
      selected: "2330.TW",
      activeTab: "weights",
      colorMode: "tw",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fetches heavyweights, renders summary ribbon and treemap tiles", async () => {
    const spy = vi
      .spyOn(api, "heavyweights")
      .mockResolvedValue(mkHeavyweights());

    render(<HeavyweightsPage />);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("23,456.78")).toBeInTheDocument();
    expect(screen.getByText("+142.35 點")).toBeInTheDocument();
    expect(screen.getByText("漲 7")).toBeInTheDocument();
    expect(screen.getByText("跌 2")).toBeInTheDocument();
    expect(screen.getByText("2330 台積電")).toBeInTheDocument();
    expect(screen.getByText("2317 鴻海")).toBeInTheDocument();
  });

  it("navigates to live tab and selects stock when clicking a treemap tile", async () => {
    vi.spyOn(api, "heavyweights").mockResolvedValue(mkHeavyweights());

    render(<HeavyweightsPage />);

    const honHaiTile = await screen.findByText("2317 鴻海");
    fireEvent.click(honHaiTile);

    expect(useStore.getState().selected).toBe("2317.TW");
    expect(useStore.getState().activeTab).toBe("live");
  });

  it("switches to ranking and full constituent table sub-tabs", async () => {
    vi.spyOn(api, "heavyweights").mockResolvedValue(mkHeavyweights());

    render(<HeavyweightsPage />);
    await screen.findByText("2330 台積電");

    fireEvent.click(
      screen.getByRole("button", { name: "雙向貢獻排行（拉抬 vs 壓盤）" }),
    );
    expect(screen.getByText("Top 10 拉抬權值（正貢獻）")).toBeInTheDocument();
    expect(screen.getByText("Top 10 壓盤權值（負貢獻）")).toBeInTheDocument();
    expect(screen.getByText("+162.50 點")).toBeInTheDocument();
    expect(screen.getByText("-18.40 點")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "權重成分股完整清單" }));
    expect(screen.getByText("35.20%")).toBeInTheDocument();
    expect(screen.getByText("聯發科")).toBeInTheDocument();
  });
});
