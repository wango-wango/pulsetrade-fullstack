import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import { useStore } from "../../store/useStore";
import type { SectorFlowsResponse } from "../../types";
import { SectorFlowsPage } from "../../views/market/SectorFlowsPage";

function mkSectorFlows(): SectorFlowsResponse {
  return {
    timestamp: "2026-12-07T04:30:00Z",
    tradeDate: "2026-12-07",
    sectors: [
      {
        sector: "半導體",
        category: "電子",
        netFlowBillion: 42.5,
        momentumBillion: 18.2,
        avgChangePercent: 2.15,
        upCount: 18,
        downCount: 4,
        quadrant: "SURGE",
        topStocks: [
          {
            symbol: "2330.TW",
            name: "台積電",
            price: 1085,
            changePercent: 1.88,
            flowBillion: 28.4,
          },
          {
            symbol: "2454.TW",
            name: "聯發科",
            price: 1380,
            changePercent: 1.1,
            flowBillion: 6.2,
          },
        ],
      },
      {
        sector: "航運",
        category: "傳產",
        netFlowBillion: -15.8,
        momentumBillion: -9.4,
        avgChangePercent: -1.45,
        upCount: 2,
        downCount: 11,
        quadrant: "EBB",
        topStocks: [
          {
            symbol: "2603.TW",
            name: "長榮",
            price: 218.5,
            changePercent: -1.8,
            flowBillion: -8.3,
          },
        ],
      },
      {
        sector: "金融保險",
        category: "金融",
        netFlowBillion: 9.6,
        momentumBillion: -2.1,
        avgChangePercent: 0.45,
        upCount: 10,
        downCount: 5,
        quadrant: "ROTATE",
        topStocks: [
          {
            symbol: "2881.TW",
            name: "富邦金",
            price: 92.4,
            changePercent: 0.65,
            flowBillion: 3.1,
          },
        ],
      },
    ],
  };
}

describe("SectorFlowsPage", () => {
  beforeEach(() => {
    useStore.setState({
      selected: "2330.TW",
      activeTab: "flows",
      colorMode: "tw",
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("fetches sector flows, renders 4 quadrant cards, bubbles, and default top stocks", async () => {
    const spy = vi.spyOn(api, "sectorFlows").mockResolvedValue(mkSectorFlows());

    render(<SectorFlowsPage />);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(await screen.findByText("半導體")).toBeInTheDocument();
    expect(screen.getByText("加速流入")).toBeInTheDocument();
    expect(screen.getByText("流入放緩")).toBeInTheDocument();
    expect(screen.getByText("流出放緩")).toBeInTheDocument();
    expect(screen.getByText("加速流出")).toBeInTheDocument();
    expect(screen.getByText("漲潮 加速流入")).toBeInTheDocument();
    expect(screen.getByText("退潮 加速流出")).toBeInTheDocument();
    expect(screen.getByText("台積電")).toBeInTheDocument();
  });

  it("switches constituent topStocks when clicking another sector bubble and jumps to live", async () => {
    vi.spyOn(api, "sectorFlows").mockResolvedValue(mkSectorFlows());

    render(<SectorFlowsPage />);

    const shippingBubble = await screen.findByRole("button", {
      name: /航運 -15\.8億/,
    });
    fireEvent.click(shippingBubble);

    const evergreenRow = await screen.findByText("長榮");
    expect(evergreenRow).toBeInTheDocument();

    fireEvent.click(evergreenRow);
    expect(useStore.getState().selected).toBe("2603.TW");
    expect(useStore.getState().activeTab).toBe("live");
  });
});
