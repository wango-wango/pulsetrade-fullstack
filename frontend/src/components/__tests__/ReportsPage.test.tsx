import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../../lib/api";
import type { DailyReport } from "../../types";
import { ReportsPage } from "../../views/market/ReportsPage";

const TW_REPORTS: DailyReport[] = [
  {
    id: "rep-tw-1",
    reportDate: "2026-12-07",
    market: "TW",
    contentMd: [
      "# 台股每日總結算報告",
      "",
      "## 大盤焦點",
      "- **加權指數**收紅，成交量溫和放大",
      "- 外資買超前段以半導體為主",
      "",
      "| 指數 | 收盤 | 漲跌 |",
      "| --- | --- | --- |",
      "| 加權指數 | 23,150 | +1.20% |",
      "",
      "> 短線留意月線支撐。",
    ].join("\n"),
    dataSnapshot: { taiex: 23150, foreignNet: 12500 },
    generatedBy: "GEMINI",
    createdAt: "2026-12-07T08:35:00Z",
  },
  {
    id: "rep-tw-2",
    reportDate: "2026-12-06",
    market: "TW",
    contentMd: "## 12/06 備援報告\n1. 大盤震盪整理",
    dataSnapshot: { taiex: 22875 },
    generatedBy: "TEMPLATE",
    createdAt: "2026-12-06T08:35:00Z",
  },
];

const US_REPORTS: DailyReport[] = [
  {
    id: "rep-us-1",
    reportDate: "2026-12-07",
    market: "US",
    contentMd: "# 美股每日總結算\n\n- **NASDAQ** 科技股領漲",
    dataSnapshot: { sp500: 6050, nasdaq: 19600 },
    generatedBy: "GEMINI",
    createdAt: "2026-12-07T00:00:00Z",
  },
];

describe("ReportsPage", () => {
  beforeEach(() => {
    vi.spyOn(api, "reports").mockImplementation(async (market) =>
      market === "US" ? US_REPORTS : TW_REPORTS,
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("loads TW reports, renders markdown safely, and toggles JSON snapshot", async () => {
    render(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByText("台股每日總結算報告")).toBeInTheDocument();
    });

    expect(
      screen.getByText("自動排程：台股 16:35 · 美股 08:00（台北時間）"),
    ).toBeInTheDocument();
    expect(screen.getByText("大盤焦點")).toBeInTheDocument();
    expect(screen.getByText("23,150")).toBeInTheDocument();
    expect(screen.getByText("短線留意月線支撐。")).toBeInTheDocument();
    expect(screen.getByText("模板備援")).toBeInTheDocument();
    expect(
      screen.getByText(
        "本報告由 AI 依公開市場資料彙整，僅供參考，不構成投資建議。",
      ),
    ).toBeInTheDocument();

    // Expand JSON snapshot
    expect(screen.queryByText(/"taiex": 23150/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /檢視資料快照/ }));
    expect(screen.getByText(/"taiex": 23150/)).toBeInTheDocument();
  });

  it("switches to US market tab and loads US reports", async () => {
    render(<ReportsPage />);

    await waitFor(() => {
      expect(screen.getByText("台股每日總結算報告")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("tab", { name: /每日美股總結算報告/ }));

    await waitFor(() => {
      expect(screen.getByText("美股每日總結算")).toBeInTheDocument();
    });
    expect(api.reports).toHaveBeenCalledWith("US", 30);
  });

  it("generates a new report on demand and displays it immediately", async () => {
    const genSpy = vi.spyOn(api, "generateReport").mockResolvedValue({
      id: "rep-tw-new",
      reportDate: "2026-12-08",
      market: "TW",
      contentMd: "# 2026-12-08 最新即時報告\n\n- AI 伺服器族群轉強",
      dataSnapshot: { taiex: 23400 },
      generatedBy: "GEMINI",
      createdAt: "2026-12-08T08:35:00Z",
    });

    render(<ReportsPage />);
    await waitFor(() => {
      expect(screen.getByText("台股每日總結算報告")).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /立即產生最新報告/ }));
    });

    expect(genSpy).toHaveBeenCalledWith("TW");
    await waitFor(() => {
      expect(screen.getByText("2026-12-08 最新即時報告")).toBeInTheDocument();
    });
  });
});
