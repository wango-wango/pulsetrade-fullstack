import type { Candle, InstitutionalFlow, Quote } from "../types";
import { formatCandleDate, type RadarAnalysis } from "./indicators";

function triggerDownload(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/** Export candles merged with institutional flows as UTF-8 BOM CSV (Excel-friendly). */
export function downloadStockCsv(
  symbol: string,
  candles: Candle[],
  flows: InstitutionalFlow[],
) {
  const flowByDate = new Map(flows.map((f) => [f.date, f]));
  const header = [
    "日期",
    "開盤",
    "最高",
    "最低",
    "收盤",
    "成交量(股)",
    "外資買賣超(張)",
    "投信買賣超(張)",
    "自營商買賣超(張)",
    "三大法人合計(張)",
  ];
  const rows = candles.map((c) => {
    const date = formatCandleDate(c.time);
    const f = flowByDate.get(date);
    return [
      date,
      c.open,
      c.high,
      c.low,
      c.close,
      c.volume,
      f ? (f.foreignNet / 1000).toFixed(1) : "",
      f ? (f.trustNet / 1000).toFixed(1) : "",
      f ? (f.dealerNet / 1000).toFixed(1) : "",
      f ? (f.totalNet / 1000).toFixed(1) : "",
    ].join(",");
  });

  const csv = "\uFEFF" + [header.join(","), ...rows].join("\n");
  triggerDownload(
    `${symbol}_pulsetrade_data.csv`,
    csv,
    "text/csv;charset=utf-8",
  );
}

/** Generate a standalone readable HTML report with current metrics and AI summary. */
export function downloadOfflineHtmlReport(params: {
  symbol: string;
  name: string;
  quote?: Quote;
  candles: Candle[];
  flows: InstitutionalFlow[];
  radar: RadarAnalysis;
}) {
  const { symbol, name, quote, candles, flows, radar } = params;
  const lastCandle = candles[candles.length - 1];
  const price = quote?.price ?? lastCandle?.close ?? 0;
  const generatedAt = new Date().toLocaleString("zh-TW");
  const recentFlows = flows.slice(-10).reverse();

  const html = `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="UTF-8" />
<title>${symbol} ${name} · PulseTrade AI 離線分析報告</title>
<style>
  body { font-family: "Noto Sans TC", "PingFang TC", sans-serif; background:#0c1022; color:#e8eeff; margin:0; padding:32px; line-height:1.6; }
  .wrap { max-width:960px; margin:0 auto; }
  .card { background:#161c36; border:1px solid #283158; border-radius:16px; padding:20px; margin-bottom:20px; }
  h1 { margin:0 0 6px; font-size:24px; }
  h2 { margin:0 0 12px; font-size:16px; color:#7c8cf8; }
  .grid { display:grid; grid-template-columns:repeat(auto-fit, minmax(160px,1fr)); gap:12px; }
  .kpi { background:#1e2545; border-radius:12px; padding:12px; }
  .kpi .lbl { font-size:12px; color:#919ec2; }
  .kpi .val { font-size:20px; font-weight:700; margin-top:4px; }
  table { width:100%; border-collapse:collapse; font-size:13px; }
  th, td { border-bottom:1px solid #283158; padding:8px 10px; text-align:right; }
  th:first-child, td:first-child { text-align:left; }
  .muted { color:#919ec2; font-size:12px; }
  .badge { display:inline-block; padding:4px 10px; border-radius:999px; background:#6366f133; color:#a5b4fc; font-weight:600; font-size:13px; }
</style>
</head>
<body>
<div class="wrap">
  <div class="card">
    <div class="badge">${radar.aiDecision.stance} · 綜合評等 ${radar.grade} (${radar.overallScore}/100)</div>
    <h1>${symbol} ${name} — PulseTrade AI 全球即時看盤台離線報告</h1>
    <div class="muted">產出時間：${generatedAt}｜資料筆數：${candles.length} 筆日K｜法人筆數：${flows.length} 日</div>
  </div>

  <div class="card">
    <h2>核心價量快照</h2>
    <div class="grid">
      <div class="kpi"><div class="lbl">收盤 / 現價</div><div class="val">${price.toFixed(2)}</div></div>
      <div class="kpi"><div class="lbl">20日均價 (VWAP)</div><div class="val">${radar.vwap20 ? radar.vwap20.toFixed(2) : "--"}</div></div>
      <div class="kpi"><div class="lbl">RSI (14)</div><div class="val">${radar.rsi14 ? radar.rsi14.toFixed(1) : "--"}</div></div>
      <div class="kpi"><div class="lbl">20日乖離率</div><div class="val">${radar.bias20 !== null ? radar.bias20.toFixed(2) + "%" : "--"}</div></div>
      <div class="kpi"><div class="lbl">支撐價位</div><div class="val">${radar.aiDecision.support.toFixed(2)}</div></div>
      <div class="kpi"><div class="lbl">壓力價位</div><div class="val">${radar.aiDecision.resistance.toFixed(2)}</div></div>
    </div>
  </div>

  <div class="card">
    <h2>AI 決策核心摘要</h2>
    <p><strong>趨勢判斷：</strong>${radar.aiDecision.trend}</p>
    <p><strong>短線狀態：</strong>${radar.aiDecision.shortTerm}</p>
    <p><strong>主力行為：</strong>${radar.aiDecision.mainForce}</p>
    <p><strong>籌碼結構：</strong>${radar.aiDecision.chipStructure}</p>
    <p><strong>風險評分：</strong>${radar.aiDecision.riskScore}/100（${radar.aiDecision.riskLevel}）</p>
    <p><strong>10日波動模擬情境：</strong>上漲 ${radar.scenarioFan.pUp}% ｜ 震盪 ${radar.scenarioFan.pSideways}% ｜ 下跌 ${radar.scenarioFan.pDown}%（歷史波動率統計模擬，非未來保證）</p>
  </div>

  <div class="card">
    <h2>近 10 日三大法人買賣超 (張)</h2>
    <table>
      <thead><tr><th>日期</th><th>外資</th><th>投信</th><th>自營商</th><th>合計</th></tr></thead>
      <tbody>
        ${
          recentFlows.length === 0
            ? '<tr><td colspan="5" style="text-align:center">尚無法人資料</td></tr>'
            : recentFlows
                .map(
                  (f) =>
                    `<tr><td>${f.date}</td><td>${Math.round(f.foreignNet / 1000).toLocaleString()}</td><td>${Math.round(f.trustNet / 1000).toLocaleString()}</td><td>${Math.round(f.dealerNet / 1000).toLocaleString()}</td><td>${Math.round(f.totalNet / 1000).toLocaleString()}</td></tr>`,
                )
                .join("")
        }
      </tbody>
    </table>
  </div>

  <p class="muted">資料來源：TWSE、TPEx、FinMind、Twelve Data。本系統所有指標、評分與模型情境僅供教學與技術分析參考，不構成投資建議。</p>
</div>
</body>
</html>`;

  triggerDownload(
    `${symbol}_pulsetrade_report.html`,
    html,
    "text/html;charset=utf-8",
  );
}
