import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../api";
import { useStore } from "../../store/useStore";
import type { MarketNewsBriefingResponse } from "../../types";
import { MarketNewsPage } from "../../views/market/MarketNewsPage";

const MOCK_BRIEFING: MarketNewsBriefingResponse = {
  asOf: "2026-12-10T06:30:00Z",
  generatedBy: "GEMINI",
  headline: "AI 算力基建持續擴張，光通訊與先進封裝成市場主軸",
  keyTakeaways: [
    "北美雲端巨頭上調 2027 年 AI 資本支出",
    "台積電先進封裝產能持續供不應求",
  ],
  productFlows: [
    {
      theme: "AI 伺服器與 CoWoS 先進封裝",
      direction: "BULLISH",
      driver: "雲端大廠擴大 GPU 與 ASIC 採購",
      supplyChainImpact: "帶動晶圓代工、ABF 載板與散熱模組需求攀升。",
      relatedSymbols: ["2330.TW", "NVDA"],
    },
    {
      theme: "關稅變數與航運運價",
      direction: "BEARISH",
      driver: "歐美關稅政策雜音再起",
      supplyChainImpact: "跨國消費電子製造須留意毛利波動。",
      relatedSymbols: ["2603.TW"],
    },
  ],
  news: [
    {
      id: "n-1",
      title: "NVIDIA 新一代 AI 伺服器出貨放量，台廠供應鏈同步受惠",
      summary: "市場看好 CoWoS 與載板族群營運動能。",
      category: "US",
      source: "鉅亨網 Anue",
      link: "https://news.cnyes.com/news/id/1",
      publishedAt: "2026-12-10T06:00:00Z",
    },
    {
      id: "n-2",
      title: "歐洲央行釋出降息訊號，國際資金回流亞洲科技股",
      summary: "外資連日加碼半導體權值股。",
      category: "INTL",
      source: "Google News 國際",
      link: "https://example.com/news/2",
      publishedAt: "2026-12-10T05:30:00Z",
    },
  ],
  sourcesUsed: ["鉅亨網 Anue", "Google News 國際"],
};

describe("MarketNewsPage", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useStore.setState({ activeTab: "news", selected: "0050.TW" });
  });

  it("renders AI focus headline, product flow themes, and supports symbol jump & category filter", async () => {
    vi.spyOn(api, "marketNews").mockResolvedValue(MOCK_BRIEFING);

    render(<MarketNewsPage />);

    await waitFor(() => {
      expect(
        screen.getByText(/AI 算力基建持續擴張，光通訊與先進封裝成市場主軸/),
      ).toBeInTheDocument();
    });

    expect(screen.getByText("AI 伺服器與 CoWoS 先進封裝")).toBeInTheDocument();
    expect(screen.getByText("▲ 資金利多")).toBeInTheDocument();
    expect(screen.getByText("▼ 承壓警戒")).toBeInTheDocument();

    // Filter to 國際政經 only
    fireEvent.click(screen.getByRole("button", { name: "國際政經" }));
    expect(
      screen.getByText(/歐洲央行釋出降息訊號，國際資金回流亞洲科技股/),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/NVIDIA 新一代 AI 伺服器出貨放量/),
    ).not.toBeInTheDocument();

    // Click related symbol pill jumps to stock overview
    fireEvent.click(screen.getByRole("button", { name: "2330.TW →" }));
    expect(useStore.getState().selected).toBe("2330.TW");
    expect(useStore.getState().activeTab).toBe("overview");
  });
});
