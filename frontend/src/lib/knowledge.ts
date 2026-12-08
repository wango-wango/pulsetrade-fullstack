import type {
  ActiveTab,
  FundamentalsResponse,
  InstitutionalFlow,
} from "../types";
import type { RadarAnalysis } from "./indicators";

export type KnowledgeCategory = "技術面" | "籌碼面" | "基本面" | "估值與風險";

export interface LiveKnowledgeContext {
  symbol: string;
  name?: string;
  price?: number;
  radar?: RadarAnalysis;
  flows?: InstitutionalFlow[];
  fundamentals?: FundamentalsResponse | null;
}

export interface KnowledgeEntry {
  id: KnowledgeId;
  title: string;
  subtitle: string;
  category: KnowledgeCategory;
  shortHint: string;
  whatIsIt: string;
  howToRead: string[];
  pitfalls: string[];
  relatedTab: ActiveTab;
  interpret?: (ctx: LiveKnowledgeContext) => string | null;
}

export type KnowledgeId =
  | "ma"
  | "bollinger"
  | "vwap"
  | "rsi"
  | "atr"
  | "obv"
  | "dmi"
  | "bias"
  | "patterns"
  | "radar"
  | "supportResistance"
  | "institutional"
  | "revenue"
  | "peRiver"
  | "dividends"
  | "foreignHolding"
  | "margins"
  | "valuation";

export const KNOWLEDGE_BASE: Record<KnowledgeId, KnowledgeEntry> = {
  ma: {
    id: "ma",
    title: "移動平均線 (MA5 / 10 / 20 / 60)",
    subtitle: "判斷多空趨勢與支撐壓力的基礎工具",
    category: "技術面",
    shortHint:
      "短均線在長均線上方為多頭排列，回測月線(MA20)常是觀察支撐的關鍵。",
    whatIsIt:
      "移動平均線（Moving Average）是過去 N 個交易日收盤價的平均值，代表該期間市場投資人的平均持股成本。台股常用 5 日（週線）、10 日（雙週線）、20 日（月線）與 60 日（季線）。",
    howToRead: [
      "多頭排列（MA5 > MA10 > MA20 > MA60）且均線向上發散，代表各週期買盤皆獲利，趨勢偏多。",
      "股價站上月線（MA20）代表中期轉強；季線（MA60）常被視為中長線生命線。",
      "短期均線由下往上穿越長期均線稱為「黃金交叉」，反之為「死亡交叉」。",
    ],
    pitfalls: [
      "均線屬於落後指標，在盤整區間容易反覆交叉產生假訊號。",
      "切勿只看單一交叉就追高，應搭配成交量與大盤位階一併觀察。",
    ],
    relatedTab: "overview",
    interpret: (ctx) => {
      if (!ctx.radar) return null;
      return `${ctx.symbol} 目前趨勢分數 ${ctx.radar.dimensions[0]?.score ?? "--"}/100：${ctx.radar.aiDecision.trend}。`;
    },
  },
  bollinger: {
    id: "bollinger",
    title: "布林通道 (Bollinger Bands)",
    subtitle: "衡量股價波動區間與極端偏離",
    category: "技術面",
    shortHint: "通道收斂代表蓄勢變盤；觸碰上軌偏強但須防乖離過大。",
    whatIsIt:
      "由中軌（20 日均線）與上下軌（加減 2 倍標準差）組成。統計上約 95% 的股價波動會落在上下軌之間。",
    howToRead: [
      "通道極度壓縮（開口變窄）通常預告即將出現大方向表態。",
      "帶量沿上軌推升屬於強勢噴出行情；若量縮碰上軌則容易拉回中軌整理。",
      "跌破下軌後若迅速站回通道內，常伴隨短線超跌反彈。",
    ],
    pitfalls: ["強勢股會「沿著上軌鈍化」，不可單純因為碰到上軌就逆勢放空。"],
    relatedTab: "workbench",
  },
  vwap: {
    id: "vwap",
    title: "20 日成交量加權均價 (VWAP)",
    subtitle: "反映近一個月真實資金的平均成本線",
    category: "籌碼面",
    shortHint: "股價在 VWAP 之上代表近 20 日買進者多數獲利，籌碼相對安定。",
    whatIsIt:
      "VWAP 將每日價格乘以成交量加權計算，比單純收盤均價更能反映大額資金與主力的真實建倉成本。",
    howToRead: [
      "現價站穩 20 日 VWAP 之上，顯示多數近期籌碼處於獲利狀態，賣壓較輕。",
      "當股價跌破 VWAP 且反彈不過時，代表上方累積大量套牢成本。",
    ],
    pitfalls: [
      "單日爆巨量會明顯拉動 VWAP，解讀時需配合當日 K 線是長紅還是長黑。",
    ],
    relatedTab: "overview",
    interpret: (ctx) => {
      const vwap = ctx.radar?.vwap20;
      if (!vwap || !ctx.price) return null;
      const diffPct = ((ctx.price - vwap) / vwap) * 100;
      return `${ctx.symbol} 20 日 VWAP 約 ${vwap.toFixed(2)}，現價距離成本線 ${diffPct >= 0 ? "+" : ""}${diffPct.toFixed(2)}%（${diffPct >= 0 ? "站上成本線" : "位於成本線下"}）。`;
    },
  },
  rsi: {
    id: "rsi",
    title: "相對強弱指標 (RSI 14)",
    subtitle: "衡量近 14 日買賣盤力道與過熱／超賣程度",
    category: "技術面",
    shortHint: "RSI > 70 偏熱須防拉回，< 30 超賣留意止跌，50 以上偏多方掌控。",
    whatIsIt:
      "RSI 比較過去 14 日上漲幅度與下跌幅度的相對強度，數值介於 0 到 100 之間。",
    howToRead: [
      "50 為多空分水嶺：RSI 穩在 50~70 之間通常是最健康的多頭推進節奏。",
      "高於 70~75 表示短線漲多過熱；低於 30 表示短線超賣。",
      "股價創新高但 RSI 沒創高稱為「頂背離」，是動能轉弱警訊。",
    ],
    pitfalls: [
      "強勢趨勢中 RSI 可能長時間維持在 70 以上（高檔鈍化），切忌僅憑 RSI > 70 就急著賣光。",
    ],
    relatedTab: "momentum",
    interpret: (ctx) => {
      const rsi = ctx.radar?.rsi14;
      if (rsi === null || rsi === undefined) return null;
      return `${ctx.symbol} 目前 RSI(14) = ${rsi.toFixed(1)}，${rsi >= 70 ? "處於短線過熱區，留意追高風險" : rsi <= 30 ? "處於短線超賣區，可觀察止跌訊號" : rsi >= 50 ? "處於健康偏多動能帶" : "處於偏弱整理帶"}。`;
    },
  },
  atr: {
    id: "atr",
    title: "真實波幅指標 (ATR 14)",
    subtitle: "衡量每日平均價格震盪幅度，用於設定停損距離",
    category: "估值與風險",
    shortHint: "ATR 越高代表波動越劇烈，設停損應留足空間以免被洗出場。",
    whatIsIt:
      "ATR（Average True Range）計算含跳空缺口在內的每日最大波動幅度平均值，單位與股價相同。",
    howToRead: [
      "ATR 放大代表市場情緒升溫、震盪加劇；ATR 縮小代表行情進入盤整冷卻。",
      "專業交易者常以 1.5~2 倍 ATR 作為動態移動停損距離。",
    ],
    pitfalls: ["ATR 只衡量波動大小，不代表漲跌方向。"],
    relatedTab: "workbench",
    interpret: (ctx) => {
      const atr = ctx.radar?.atr14;
      if (!atr || !ctx.price) return null;
      const pct = (atr / ctx.price) * 100;
      return `${ctx.symbol} 近期平均日波幅 ATR(14) 約 ${atr.toFixed(2)} 元（佔股價 ${pct.toFixed(2)}%）。`;
    },
  },
  obv: {
    id: "obv",
    title: "能量潮指標 (OBV)",
    subtitle: "追蹤成交量流向，提早發現主力偷偷吃貨或出貨",
    category: "籌碼面",
    shortHint: "股價橫盤但 OBV 緩步創高，往往代表資金正悄悄進場累積。",
    whatIsIt:
      "OBV（On-Balance Volume）將收漲日的成交量加上、收跌日的成交量減去，呈現累積資金動能曲線。",
    howToRead: [
      "價漲量增、OBV 同步創高，表示多頭推升有實質成交量支撐。",
      "若股價盤整但 OBV 率先突破前高，常見於主力低檔吸籌。",
      "若股價創高但 OBV 走低，需提防主力趁拉高出貨。",
    ],
    pitfalls: ["OBV 重視趨勢斜率與背離，單一數值本身沒有絕對意義。"],
    relatedTab: "workbench",
  },
  dmi: {
    id: "dmi",
    title: "趨向指標 (DMI：+DI / -DI / ADX)",
    subtitle: "同時判斷多空方向與趨勢強弱",
    category: "技術面",
    shortHint: "+DI 大於 -DI 偏多；ADX > 25 表示正在走明確大趨勢。",
    whatIsIt:
      "DMI 由 +DI（多方動能）、-DI（空方動能）與 ADX（趨勢強度）三條線組成。",
    howToRead: [
      "+DI > -DI 代表多方主導；-DI > +DI 代表空方主導。",
      "ADX > 25 表示目前處於明顯趨勢行情；ADX < 20 則多半是無方向盤整。",
    ],
    pitfalls: ["ADX 只代表趨勢強度而非方向，空頭急跌時 ADX 也會飆高。"],
    relatedTab: "workbench",
  },
  bias: {
    id: "bias",
    title: "20 日乖離率 (BIAS)",
    subtitle: "衡量現價偏離月線的百分比，偵測短線追高風險",
    category: "估值與風險",
    shortHint: "正乖離過大（> +8%~10%）容易面臨獲利了結與均線均值回歸。",
    whatIsIt:
      "乖離率計算公式為 (收盤價 − 20日均線) ÷ 20日均線 × 100%，用來量化股價跑離平均成本有多遠。",
    howToRead: [
      "大型權值股 20 日乖離超過 +8% 通常短線偏熱，低於 -8% 則偏超跌。",
      "乖離率在 -3% ~ +5% 之間通常屬於相對舒適的進場觀察區。",
    ],
    pitfalls: ["中小型飆股的乖離容忍度遠高於權值股，需對照個股歷史波動特性。"],
    relatedTab: "workbench",
    interpret: (ctx) => {
      const b = ctx.radar?.bias20;
      if (b === null || b === undefined) return null;
      return `${ctx.symbol} 目前 20 日乖離率為 ${b >= 0 ? "+" : ""}${b.toFixed(2)}%，${Math.abs(b) >= 8 ? "偏離月線較遠，留意均值回歸震盪" : "仍在合理波動區間內"}。`;
    },
  },
  patterns: {
    id: "patterns",
    title: "K 線型態辨識",
    subtitle: "透過單根與雙根 K 線結構捕捉轉折與突破",
    category: "技術面",
    shortHint: "多頭吞噬、錘子線與長紅突破偏多；空頭吞噬提醒高檔反轉風險。",
    whatIsIt:
      "K 線記錄每日開高收低的市場心理博弈，特定組合常反映買賣力道瞬間易手。",
    howToRead: [
      "多頭吞噬：長紅實體完整包覆前一日黑K，顯示低檔承接強勁。",
      "錘子線：長下影線顯示殺低後強力拉回，常見於止跌轉折點。",
      "長紅突破：帶量突破近 20 日高點，確認多頭動能展開。",
      "空頭吞噬：長黑實體吞掉前日紅K，留意高檔轉弱。",
    ],
    pitfalls: [
      "型態必須結合「位階」判讀：高檔出現錘子線反而是吊人線，低檔出現才具止跌意義。",
    ],
    relatedTab: "workbench",
  },
  radar: {
    id: "radar",
    title: "六維度雷達評分 & AI 決策核心",
    subtitle: "整合趨勢、動能、籌碼、法人、波動、流動性的綜合體檢",
    category: "估值與風險",
    shortHint: "雷達面積越飽滿代表條件越均衡；單一維度凹陷即為潛在弱點。",
    whatIsIt:
      "本系統以純透明規則將日K技術面、價量結構與三大法人籌碼量化為 6 個 0–100 分構面，並給出 A~E 綜合評等與 10 日歷史波動率機率情境。",
    howToRead: [
      "80 分以上（A 級）表示趨勢、動能與法人多數共振；50 分以下需提高警覺。",
      "機率路徑圖是依近 30 日歷史波動率做的常態分佈模擬，用於衡量潛在震盪區間，絕非保證漲跌。",
    ],
    pitfalls: [
      "量化評分無法預知突發新聞、法說會驚喜或總經黑天鵝，請務必搭配基本面與停損紀律。",
    ],
    relatedTab: "overview",
    interpret: (ctx) => {
      if (!ctx.radar) return null;
      return `${ctx.symbol} 綜合評等 ${ctx.radar.grade}（${ctx.radar.overallScore}/100），判定為「${ctx.radar.aiDecision.stance}」，風險分數 ${ctx.radar.aiDecision.riskScore}/100（${ctx.radar.aiDecision.riskLevel}）。`;
    },
  },
  supportResistance: {
    id: "supportResistance",
    title: "支撐壓力與籌碼熱區圖",
    subtitle: "找出過去大量成交的密集成本帶",
    category: "籌碼面",
    shortHint:
      "大量成交區 (POC) 是最強的心理防線；上方熱區是套牢壓力，下方是支撐。",
    whatIsIt:
      "將近 90 個交易日的成交量依價格區間分箱加總（Volume Profile），成交量最密集的價位帶就是市場共識最強的成本區。",
    howToRead: [
      "股價位於大量成交區上方時，該區會轉化為強力支撐。",
      "股價位於大量成交區下方時，反彈接近該區常會遇到解套賣壓。",
    ],
    pitfalls: ["一旦帶量跌破關鍵支撐區，原本的支撐會反轉變成新的壓力。"],
    relatedTab: "overview",
    interpret: (ctx) => {
      if (!ctx.radar) return null;
      return `${ctx.symbol} 近 60 日估算支撐價約 ${ctx.radar.aiDecision.support.toFixed(2)}，壓力價約 ${ctx.radar.aiDecision.resistance.toFixed(2)}。`;
    },
  },
  institutional: {
    id: "institutional",
    title: "三大法人買賣超 (外資 / 投信 / 自營商)",
    subtitle: "台股最重要的主力資金流向指標",
    category: "籌碼面",
    shortHint:
      "外資看大型權值長波段，投信擅長中小型波段作帳，兩者同買力道最強。",
    whatIsIt:
      "台灣證交所每日盤後公布外資、本土投信（基金）與券商自營商的買賣超張數（1 張 = 1,000 股）。",
    howToRead: [
      "外資連續買超常推升權值股趨勢；投信連買 3~5 日以上常代表機構基本面認養。",
      "外資與投信同步買超（「土洋合作」）是台股最受關注的強勢籌碼訊號。",
      "自營商操作偏短線或權證避險，參考權重通常低於外資與投信。",
    ],
    pitfalls: [
      "法人也可能高檔反手倒貨，且單日買超不代表趨勢，建議看近 5 日與近 20 日累計方向。",
    ],
    relatedTab: "chips",
    interpret: (ctx) => {
      if (!ctx.flows || ctx.flows.length === 0) return null;
      const last5 = ctx.flows.slice(-5);
      const foreign5 = Math.round(
        last5.reduce((a, f) => a + f.foreignNet, 0) / 1000,
      );
      const trust5 = Math.round(
        last5.reduce((a, f) => a + f.trustNet, 0) / 1000,
      );
      return `${ctx.symbol} 近 5 日外資 ${foreign5 >= 0 ? "買超" : "賣超"} ${Math.abs(foreign5).toLocaleString()} 張、投信 ${trust5 >= 0 ? "買超" : "賣超"} ${Math.abs(trust5).toLocaleString()} 張。`;
    },
  },
  revenue: {
    id: "revenue",
    title: "月營收與年增率 (YoY / MoM)",
    subtitle: "台股獨有的高頻基本面成績單",
    category: "基本面",
    shortHint:
      "優先看年增率 (YoY) 排除季節淡旺季；連續數月雙位數成長代表基本面轉強。",
    whatIsIt:
      "台灣上市櫃公司規定每月 10 日前須公布上月營收。YoY 是與去年同月相比，MoM 是與上個月相比。",
    howToRead: [
      "YoY 連續 3 個月以上正成長且趨勢往上，顯示訂單與出貨動能明確。",
      "若營收創歷史新高且 YoY 擴大，往往是長線股價上攻的催化劑。",
    ],
    pitfalls: [
      "僅看單月 MoM 容易被農曆過年或出貨認列時點誤導，務必搭配 YoY 一起看。",
    ],
    relatedTab: "fundamentals",
    interpret: (ctx) => {
      const revs = ctx.fundamentals?.revenues;
      if (!revs || revs.length === 0) return null;
      const last = revs[revs.length - 1];
      return `${ctx.symbol} 最新 ${last.yearMonth} 營收 ${(last.revenue / 1e8).toFixed(2)} 億元${last.yoyPercent !== null ? `，年增率 YoY ${last.yoyPercent >= 0 ? "+" : ""}${last.yoyPercent.toFixed(1)}%` : ""}。`;
    },
  },
  peRiver: {
    id: "peRiver",
    title: "本益比 / 股價淨值比河流圖 (PE / PB River)",
    subtitle: "判斷現在股價是便宜、合理還是偏貴的歷史尺規",
    category: "估值與風險",
    shortHint:
      "股價位於歷史倍數下緣區偏便宜，處於上緣區則代表市場已提前反映樂觀預期。",
    whatIsIt:
      "本益比 (PE) = 股價 ÷ 每股盈餘 (EPS)；淨值比 (PB) = 股價 ÷ 每股淨值。將歷史 PE/PB 分位數畫成帶狀區間，即為估值河流圖。",
    howToRead: [
      "成長股與獲利穩定股適合看本益比 (PE)；景氣循環股（如面板、航運、鋼鐵）適合看淨值比 (PB)。",
      "位於歷史 25% 分位以下通常具備估值安全邊際；高於 75% 分位須確認未來獲利成長能否跟上。",
    ],
    pitfalls: [
      "景氣循環股在獲利高峰時 PE 看起來非常低，但往往是股價高點（低本益比陷阱）。",
    ],
    relatedTab: "fundamentals",
    interpret: (ctx) => {
      const vals = ctx.fundamentals?.valuations;
      if (!vals || vals.length === 0) return null;
      const last = vals[vals.length - 1];
      return `${ctx.symbol} 最新本益比 ${last.pe !== null ? last.pe.toFixed(1) + " 倍" : "--"}、股價淨值比 ${last.pb !== null ? last.pb.toFixed(2) + " 倍" : "--"}。`;
    },
  },
  dividends: {
    id: "dividends",
    title: "股利政策與現金殖利率",
    subtitle: "存股族評估穩定現金流與下檔保護的核心指標",
    category: "基本面",
    shortHint: "連續穩定配息且能順利填息，才算真正把股利賺進口袋。",
    whatIsIt:
      "公司將年度盈餘以現金（現金股利）或股票（股票股利）分配給股東。現金殖利率 = 現金股利 ÷ 股價 × 100%。",
    howToRead: [
      "連續 5 年以上穩定配發現金股利，代表公司現金流健康且經營成熟。",
      "殖利率 4%~6% 以上對長線資金具備吸引力，常在盤勢回檔時提供下檔支撐。",
    ],
    pitfalls: [
      "若公司本業衰退卻靠賣資產配高息，容易「賺了股息、賠了價差」（貼息）。",
    ],
    relatedTab: "fundamentals",
  },
  foreignHolding: {
    id: "foreignHolding",
    title: "外資持股比率",
    subtitle: "追蹤國際機構對公司的長期信心與持股水位",
    category: "籌碼面",
    shortHint: "外資持股比緩步墊高代表長線國際資金持續鎖碼。",
    whatIsIt:
      "外資持股比率代表全體外國機構與投資人持有該公司流通股數的百分比。",
    howToRead: [
      "台積電等大型權值股的外資持股比長期與股價趨勢高度正相關。",
      "當股價回檔但外資持股比並未明顯下降，代表長線資金仍未撤離。",
    ],
    pitfalls: [
      "中小型股外資持股比偏低時，投信與大戶籌碼的參考價值通常高於外資。",
    ],
    relatedTab: "fundamentals",
    interpret: (ctx) => {
      const fh = ctx.fundamentals?.foreignHoldings;
      if (!fh || fh.length === 0) return null;
      const last = fh[fh.length - 1];
      return `${ctx.symbol} 最新外資持股比率約 ${last.foreignRatio.toFixed(2)}%。`;
    },
  },
  margins: {
    id: "margins",
    title: "財報三率 (毛利率 / 營益率 / 淨利率) 與 EPS",
    subtitle: "檢驗公司產品競爭力與真正賺錢能力的照妖鏡",
    category: "基本面",
    shortHint:
      "毛利率看產品護城河，營益率看本業控管力，三率三升是最強基本面訊號。",
    whatIsIt:
      "毛利率 = (營收 − 成本) ÷ 營收；營業利益率 = 營業利益 ÷ 營收；稅後淨利率 = 稅後淨利 ÷ 營收；EPS 為每股稅後盈餘。",
    howToRead: [
      "毛利率高且穩定，代表公司具有定價權與技術門檻。",
      "若毛利率、營益率、淨利率同時較前季／去年同期上升（「三率三升」），獲利爆發力通常最強。",
      "淨利率遠高於營益率時，需檢查是否來自一次性業外收入。",
    ],
    pitfalls: [
      "財報每季才公布一次，股價往往提前反映，應搭配月營收追蹤最新變化。",
    ],
    relatedTab: "valuation",
  },
  valuation: {
    id: "valuation",
    title: "多重模型目標價試算",
    subtitle: "綜合本益比法、淨值比法與殖利率法估算合理區間",
    category: "估值與風險",
    shortHint: "同時用三種估值尺規交叉比對，避免單一模型失真。",
    whatIsIt:
      "分別依據個股近 4 季 EPS、每股淨值與平均現金股利，乘上歷史便宜／合理／昂貴倍數，算出合理價格區間與綜合中位數。",
    howToRead: [
      "現價低於便宜價代表歷史估值偏低；介於便宜與合理價之間具備不錯的風險報酬比。",
      "不同產業適用權重不同：高成長電子股看 PE 為主，金融傳產可重看 PB 與殖利率。",
    ],
    pitfalls: [
      "歷史估值倍數假設公司體質未發生劇變，若產業結構改變，過去的合理倍數可能不再適用。",
    ],
    relatedTab: "valuation",
  },
};

export const KNOWLEDGE_LIST: KnowledgeEntry[] = Object.values(KNOWLEDGE_BASE);
