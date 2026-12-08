import type { Candle, InstitutionalFlow } from "../types";

export interface BollingerResult {
  upper: (number | null)[];
  mid: (number | null)[];
  lower: (number | null)[];
}

export interface DmiResult {
  plusDI: (number | null)[];
  minusDI: (number | null)[];
  adx: (number | null)[];
}

export interface DetectedPattern {
  time: number;
  date: string;
  name: string;
  signal: "bullish" | "bearish" | "neutral";
  price: number;
  description: string;
}

export interface SupportResistance {
  support: number;
  resistance: number;
  supportZone: [number, number];
  resistanceZone: [number, number];
}

export interface HeatZone {
  label: string;
  role: "pressure" | "heavy" | "dense" | "support";
  low: number;
  high: number;
  mid: number;
  volume: number;
  sharePct: number;
}

export interface RadarDimension {
  key: string;
  label: string;
  score: number; // 0..100
}

export interface AiDecision {
  stance: "AI 偏多" | "AI 中性" | "AI 警戒";
  stanceTone: "bull" | "neutral" | "bear";
  trend: string;
  shortTerm: string;
  mainForce: string;
  chipStructure: string;
  chipHealth: number;
  riskScore: number;
  riskLevel: "低風險" | "中等風險" | "高風險";
  support: number;
  resistance: number;
}

export interface RiskBreakdown {
  mainSellAnomaly: number; // 0..100
  turnoverRisk: number;
  volatilityRisk: number;
  biasRisk: number;
}

export interface ScenarioFan {
  days: number;
  basePrice: number;
  pUp: number;
  pSideways: number;
  pDown: number;
  medianPath: number[];
  upperPath: number[];
  lowerPath: number[];
}

export interface RadarAnalysis {
  dimensions: RadarDimension[];
  overallScore: number;
  grade: "A" | "B" | "C" | "D" | "E";
  aiDecision: AiDecision;
  riskBreakdown: RiskBreakdown;
  scenarioFan: ScenarioFan;
  heatZones: HeatZone[];
  rsi14: number | null;
  bias20: number | null;
  vwap20: number | null;
  atr14: number | null;
}

function clamp(v: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, v));
}

export function formatCandleDate(epochSeconds: number): string {
  const d = new Date(epochSeconds * 1000);
  if (Number.isNaN(d.getTime())) return "--";
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

/** Simple Moving Average over close prices. */
export function calcSMA(candles: Candle[], period: number): (number | null)[] {
  if (period <= 0) return candles.map(() => null);
  const out: (number | null)[] = new Array(candles.length).fill(null);
  let sum = 0;
  for (let i = 0; i < candles.length; i++) {
    sum += candles[i].close;
    if (i >= period) sum -= candles[i - period].close;
    if (i >= period - 1) out[i] = sum / period;
  }
  return out;
}

/** Bollinger Bands (default 20-period SMA +/- 2 standard deviations). */
export function calcBollinger(
  candles: Candle[],
  period = 20,
  mult = 2,
): BollingerResult {
  const n = candles.length;
  const upper: (number | null)[] = new Array(n).fill(null);
  const mid: (number | null)[] = new Array(n).fill(null);
  const lower: (number | null)[] = new Array(n).fill(null);
  if (period <= 1 || n < period) return { upper, mid, lower };

  for (let i = period - 1; i < n; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += candles[j].close;
    const mean = sum / period;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const diff = candles[j].close - mean;
      sq += diff * diff;
    }
    const sd = Math.sqrt(sq / period);
    mid[i] = mean;
    upper[i] = mean + mult * sd;
    lower[i] = mean - mult * sd;
  }
  return { upper, mid, lower };
}

/** Rolling N-day Volume Weighted Average Price (default 20). */
export function calcVWAP(candles: Candle[], window = 20): number | null {
  if (candles.length === 0 || window <= 0) return null;
  const slice = candles.slice(-window);
  let pv = 0;
  let vol = 0;
  for (const c of slice) {
    const typical = (c.high + c.low + c.close) / 3;
    const v = Math.max(0, c.volume);
    pv += typical * v;
    vol += v;
  }
  if (vol === 0) {
    return slice.reduce((acc, c) => acc + c.close, 0) / slice.length;
  }
  return pv / vol;
}

/** Wilder's RSI (default 14). */
export function calcRSI(candles: Candle[], period = 14): (number | null)[] {
  const n = candles.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (n <= period || period <= 0) return out;

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    if (diff > 0) avgGain += diff;
    else avgLoss -= diff;
  }
  avgGain /= period;
  avgLoss /= period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < n; i++) {
    const diff = candles[i].close - candles[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

/** Average True Range (default 14). */
export function calcATR(candles: Candle[], period = 14): (number | null)[] {
  const n = candles.length;
  const out: (number | null)[] = new Array(n).fill(null);
  if (n <= period || period <= 0) return out;

  const tr: number[] = new Array(n).fill(0);
  tr[0] = candles[0].high - candles[0].low;
  for (let i = 1; i < n; i++) {
    const prevClose = candles[i - 1].close;
    tr[i] = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - prevClose),
      Math.abs(candles[i].low - prevClose),
    );
  }

  let atr = 0;
  for (let i = 1; i <= period; i++) atr += tr[i];
  atr /= period;
  out[period] = atr;

  for (let i = period + 1; i < n; i++) {
    atr = (atr * (period - 1) + tr[i]) / period;
    out[i] = atr;
  }
  return out;
}

/** On-Balance Volume. */
export function calcOBV(candles: Candle[]): number[] {
  if (candles.length === 0) return [];
  const out: number[] = [0];
  for (let i = 1; i < candles.length; i++) {
    if (candles[i].close > candles[i - 1].close) {
      out.push(out[i - 1] + candles[i].volume);
    } else if (candles[i].close < candles[i - 1].close) {
      out.push(out[i - 1] - candles[i].volume);
    } else {
      out.push(out[i - 1]);
    }
  }
  return out;
}

/** Directional Movement Index (+DI, -DI, ADX). */
export function calcDMI(candles: Candle[], period = 14): DmiResult {
  const n = candles.length;
  const plusDI: (number | null)[] = new Array(n).fill(null);
  const minusDI: (number | null)[] = new Array(n).fill(null);
  const adx: (number | null)[] = new Array(n).fill(null);
  if (n <= period * 2 || period <= 0) return { plusDI, minusDI, adx };

  const tr: number[] = new Array(n).fill(0);
  const plusDM: number[] = new Array(n).fill(0);
  const minusDM: number[] = new Array(n).fill(0);

  for (let i = 1; i < n; i++) {
    const upMove = candles[i].high - candles[i - 1].high;
    const downMove = candles[i - 1].low - candles[i].low;
    plusDM[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    minusDM[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    tr[i] = Math.max(
      candles[i].high - candles[i].low,
      Math.abs(candles[i].high - candles[i - 1].close),
      Math.abs(candles[i].low - candles[i - 1].close),
    );
  }

  let sTR = 0;
  let sPlus = 0;
  let sMinus = 0;
  for (let i = 1; i <= period; i++) {
    sTR += tr[i];
    sPlus += plusDM[i];
    sMinus += minusDM[i];
  }

  const dx: number[] = new Array(n).fill(0);
  for (let i = period; i < n; i++) {
    if (i > period) {
      sTR = sTR - sTR / period + tr[i];
      sPlus = sPlus - sPlus / period + plusDM[i];
      sMinus = sMinus - sMinus / period + minusDM[i];
    }
    const pdi = sTR === 0 ? 0 : (100 * sPlus) / sTR;
    const mdi = sTR === 0 ? 0 : (100 * sMinus) / sTR;
    plusDI[i] = pdi;
    minusDI[i] = mdi;
    const sum = pdi + mdi;
    dx[i] = sum === 0 ? 0 : (100 * Math.abs(pdi - mdi)) / sum;
  }

  let adxVal = 0;
  for (let i = period; i < period * 2; i++) adxVal += dx[i];
  adxVal /= period;
  adx[period * 2 - 1] = adxVal;

  for (let i = period * 2; i < n; i++) {
    adxVal = (adxVal * (period - 1) + dx[i]) / period;
    adx[i] = adxVal;
  }
  return { plusDI, minusDI, adx };
}

/** Bias ratio (%) from N-day SMA: (close - MA) / MA * 100. */
export function calcBias(candles: Candle[], period = 20): (number | null)[] {
  const ma = calcSMA(candles, period);
  return candles.map((c, i) => {
    const m = ma[i];
    if (m === null || m === 0) return null;
    return ((c.close - m) / m) * 100;
  });
}

/** Aggregate daily candles into weekly (1W) or monthly (1M) bars. */
export function aggregateCandles(
  candles: Candle[],
  timeframe: "1D" | "1W" | "1M",
): Candle[] {
  if (timeframe === "1D" || candles.length === 0) return candles;
  const groups = new Map<string, Candle>();

  for (const c of candles) {
    const d = new Date(c.time * 1000);
    let key: string;
    if (timeframe === "1M") {
      key = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
    } else {
      // ISO week bucket starting Monday
      const day = d.getUTCDay() || 7;
      const monday = new Date(
        Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 1),
      );
      key = `${monday.getUTCFullYear()}-${String(monday.getUTCMonth() + 1).padStart(2, "0")}-${String(monday.getUTCDate()).padStart(2, "0")}`;
    }

    const existing = groups.get(key);
    if (!existing) {
      groups.set(key, { ...c });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
      existing.time = c.time;
    }
  }
  return [...groups.values()];
}

/** Rule-based candlestick pattern detection. */
export function detectPatterns(candles: Candle[]): DetectedPattern[] {
  if (candles.length < 3) return [];
  const results: DetectedPattern[] = [];

  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1];
    const cur = candles[i];
    const range = cur.high - cur.low;
    if (range <= 0) continue;

    const body = Math.abs(cur.close - cur.open);
    const prevBody = Math.abs(prev.close - prev.open);
    const upperWick = cur.high - Math.max(cur.open, cur.close);
    const lowerWick = Math.min(cur.open, cur.close) - cur.low;
    const isBull = cur.close > cur.open;
    const prevIsBull = prev.close > prev.open;
    const date = formatCandleDate(cur.time);

    // 1. 多頭吞噬 (Bullish Engulfing)
    if (
      !prevIsBull &&
      isBull &&
      prevBody > 0 &&
      cur.open <= prev.close &&
      cur.close >= prev.open &&
      body > prevBody * 1.05
    ) {
      results.push({
        time: cur.time,
        date,
        name: "多頭吞噬",
        signal: "bullish",
        price: cur.close,
        description: "長紅K完整包覆前一日黑K實體，顯示低檔承接力道轉強。",
      });
      continue;
    }

    // 2. 空頭吞噬 (Bearish Engulfing)
    if (
      prevIsBull &&
      !isBull &&
      prevBody > 0 &&
      cur.open >= prev.close &&
      cur.close <= prev.open &&
      body > prevBody * 1.05
    ) {
      results.push({
        time: cur.time,
        date,
        name: "空頭吞噬",
        signal: "bearish",
        price: cur.close,
        description: "長黑K完整吞噬前一日紅K實體，高檔獲利了結賣壓浮現。",
      });
      continue;
    }

    // 3. 錘子線 (Hammer)
    if (
      lowerWick >= body * 2 &&
      upperWick <= Math.max(body * 0.6, range * 0.15) &&
      body / range <= 0.35
    ) {
      results.push({
        time: cur.time,
        date,
        name: "錘子線",
        signal: "bullish",
        price: cur.close,
        description: "長下影線顯示盤中下殺後買盤強力拉回，常出現於止跌轉折處。",
      });
      continue;
    }

    // 4. 十字星 (Doji)
    if (
      body / range <= 0.1 &&
      upperWick > range * 0.2 &&
      lowerWick > range * 0.2
    ) {
      results.push({
        time: cur.time,
        date,
        name: "十字星",
        signal: "neutral",
        price: cur.close,
        description: "開盤與收盤幾乎同價，多空勢均力敵，留意後續方向表態。",
      });
      continue;
    }

    // 5. 長紅突破 (Long Bullish Breakout)
    if (i >= 20 && isBull && body / cur.open >= 0.03) {
      let prevHigh = 0;
      let avgVol = 0;
      for (let j = i - 20; j < i; j++) {
        if (candles[j].high > prevHigh) prevHigh = candles[j].high;
        avgVol += candles[j].volume;
      }
      avgVol /= 20;
      if (cur.close > prevHigh && cur.volume >= avgVol * 1.2) {
        results.push({
          time: cur.time,
          date,
          name: "長紅突破",
          signal: "bullish",
          price: cur.close,
          description: "帶量長紅突破近 20 日高點，動能與買盤同步放大。",
        });
      }
    }
  }

  return results;
}

/** Detect support & resistance zones over the recent lookback window. */
export function detectSupportResistance(
  candles: Candle[],
  lookback = 60,
): SupportResistance {
  if (candles.length === 0) {
    return {
      support: 0,
      resistance: 0,
      supportZone: [0, 0],
      resistanceZone: [0, 0],
    };
  }
  const slice = candles.slice(-lookback);
  const lows = slice.map((c) => c.low).sort((a, b) => a - b);
  const highs = slice.map((c) => c.high).sort((a, b) => a - b);
  const p10 = lows[Math.floor(lows.length * 0.1)] ?? lows[0];
  const p20 = lows[Math.floor(lows.length * 0.2)] ?? lows[0];
  const p85 = highs[Math.floor(highs.length * 0.85)] ?? highs[highs.length - 1];
  const p95 = highs[Math.floor(highs.length * 0.95)] ?? highs[highs.length - 1];

  return {
    support: (p10 + p20) / 2,
    resistance: (p85 + p95) / 2,
    supportZone: [p10, p20],
    resistanceZone: [p85, p95],
  };
}

/** Price-volume profile heat zones (籌碼熱區圖). */
export function calcVolumeProfile(candles: Candle[], bins = 7): HeatZone[] {
  if (candles.length === 0 || bins <= 0) return [];
  const slice = candles.slice(-90);
  let minP = Infinity;
  let maxP = -Infinity;
  for (const c of slice) {
    if (c.low < minP) minP = c.low;
    if (c.high > maxP) maxP = c.high;
  }
  if (!Number.isFinite(minP) || maxP <= minP) return [];

  const step = (maxP - minP) / bins;
  const vols = new Array<number>(bins).fill(0);
  let totalVol = 0;

  for (const c of slice) {
    const typical = (c.high + c.low + c.close) / 3;
    const idx = Math.min(
      bins - 1,
      Math.max(0, Math.floor((typical - minP) / step)),
    );
    vols[idx] += Math.max(0, c.volume);
    totalVol += Math.max(0, c.volume);
  }

  const lastClose = slice[slice.length - 1].close;
  const maxBinVol = Math.max(...vols, 1);

  const zones: HeatZone[] = [];
  for (let i = bins - 1; i >= 0; i--) {
    const low = minP + i * step;
    const high = low + step;
    const mid = (low + high) / 2;
    const volume = vols[i];
    const sharePct = totalVol > 0 ? (volume / totalVol) * 100 : 0;

    let role: HeatZone["role"] = "dense";
    let label = "籌碼密集區";
    if (volume >= maxBinVol * 0.88) {
      role = "heavy";
      label = "大量成交區 (POC)";
    } else if (mid > lastClose * 1.01) {
      role = "pressure";
      label = "套牢壓力區";
    } else if (mid < lastClose * 0.99) {
      role = "support";
      label = "低檔支撐區";
    }

    zones.push({ label, role, low, high, mid, volume, sharePct });
  }
  return zones;
}

/** Compute 6-axis radar scores, grade, AI decision summary, risk breakdown, and 10-day scenario fan. */
export function computeRadarScores(
  candles: Candle[],
  flows: InstitutionalFlow[] = [],
): RadarAnalysis {
  const n = candles.length;
  const last = candles[n - 1];
  const lastClose = last?.close ?? 0;

  const ma5 = calcSMA(candles, 5);
  const ma10 = calcSMA(candles, 10);
  const ma20 = calcSMA(candles, 20);
  const ma60 = calcSMA(candles, 60);
  const rsiArr = calcRSI(candles, 14);
  const biasArr = calcBias(candles, 20);
  const atrArr = calcATR(candles, 14);
  const vwap20 = calcVWAP(candles, 20);
  const sr = detectSupportResistance(candles, 60);
  const heatZones = calcVolumeProfile(candles, 7);

  const lMa5 = ma5[n - 1];
  const lMa10 = ma10[n - 1];
  const lMa20 = ma20[n - 1];
  const lMa60 = ma60[n - 1];
  const rsi14 = rsiArr[n - 1] ?? null;
  const bias20 = biasArr[n - 1] ?? null;
  const atr14 = atrArr[n - 1] ?? null;

  // 1. 趨勢分數 (Trend)
  let trendScore = 50;
  if (lastClose > 0) {
    if (lMa5 && lastClose > lMa5) trendScore += 10;
    else if (lMa5) trendScore -= 10;
    if (lMa20 && lastClose > lMa20) trendScore += 14;
    else if (lMa20) trendScore -= 14;
    if (lMa60 && lastClose > lMa60) trendScore += 14;
    else if (lMa60) trendScore -= 14;
    if (lMa5 && lMa10 && lMa20 && lMa5 > lMa10 && lMa10 > lMa20)
      trendScore += 12;
    else if (lMa5 && lMa10 && lMa20 && lMa5 < lMa10 && lMa10 < lMa20)
      trendScore -= 12;
  }
  trendScore = clamp(Math.round(trendScore));

  // 2. 動能分數 (Momentum)
  let momentumScore = 50;
  if (rsi14 !== null) {
    if (rsi14 >= 50 && rsi14 <= 72) momentumScore = 65 + (rsi14 - 50) * 1.1;
    else if (rsi14 > 72) momentumScore = 88 - (rsi14 - 72) * 0.9;
    else if (rsi14 >= 35) momentumScore = 35 + (rsi14 - 35) * 1.8;
    else momentumScore = 25;
  }
  momentumScore = clamp(Math.round(momentumScore));

  // 3. 籌碼分數 (Chips - price vs VWAP & red/green volume ratio)
  const recent20 = candles.slice(-20);
  let upVol = 0;
  let downVol = 0;
  for (const c of recent20) {
    if (c.close >= c.open) upVol += c.volume;
    else downVol += c.volume;
  }
  const volRatio = upVol + downVol > 0 ? upVol / (upVol + downVol) : 0.5;
  let chipScore = 30 + volRatio * 55;
  if (vwap20 && lastClose > vwap20) chipScore += 12;
  else if (vwap20) chipScore -= 8;
  chipScore = clamp(Math.round(chipScore));

  // 4. 法人分數 (Institutional)
  let instScore = 55;
  const recent5Flows = flows.slice(-5);
  const recent20Flows = flows.slice(-20);
  const net5 = recent5Flows.reduce((a, f) => a + f.totalNet, 0);
  const net20 = recent20Flows.reduce((a, f) => a + f.totalNet, 0);
  if (flows.length > 0) {
    const buyDays5 = recent5Flows.filter((f) => f.totalNet > 0).length;
    instScore = 35 + buyDays5 * 9 + (net5 > 0 ? 10 : -8) + (net20 > 0 ? 8 : -8);
  }
  instScore = clamp(Math.round(instScore));

  // 5. 波動穩定度 (Volatility - higher means healthier/controlled volatility)
  const dailyReturns: number[] = [];
  for (let i = Math.max(1, n - 30); i < n; i++) {
    if (candles[i - 1].close > 0) {
      dailyReturns.push(
        (candles[i].close - candles[i - 1].close) / candles[i - 1].close,
      );
    }
  }
  const meanRet =
    dailyReturns.length > 0
      ? dailyReturns.reduce((a, b) => a + b, 0) / dailyReturns.length
      : 0;
  const variance =
    dailyReturns.length > 1
      ? dailyReturns.reduce((a, r) => a + (r - meanRet) ** 2, 0) /
        dailyReturns.length
      : 0.00025;
  const dailyVol = Math.sqrt(variance); // ~0.015 = 1.5% daily std
  const volatilityScore = clamp(Math.round(92 - dailyVol * 1400), 20, 95);

  // 6. 流動性分數 (Liquidity)
  const avgVol20 =
    recent20.length > 0
      ? recent20.reduce((a, c) => a + c.volume, 0) / recent20.length
      : 0;
  const avgLots20 = avgVol20 / 1000;
  let liquidityScore = 50;
  if (avgLots20 >= 20000) liquidityScore = 95;
  else if (avgLots20 >= 5000) liquidityScore = 84;
  else if (avgLots20 >= 1000) liquidityScore = 72;
  else if (avgLots20 >= 300) liquidityScore = 58;
  else if (avgLots20 > 0) liquidityScore = 42;

  const dimensions: RadarDimension[] = [
    { key: "trend", label: "趨勢", score: trendScore },
    { key: "momentum", label: "動能", score: momentumScore },
    { key: "chips", label: "籌碼", score: chipScore },
    { key: "institutional", label: "法人", score: instScore },
    { key: "volatility", label: "波動", score: volatilityScore },
    { key: "liquidity", label: "流動性", score: liquidityScore },
  ];

  const overallScore = Math.round(
    trendScore * 0.24 +
      momentumScore * 0.18 +
      chipScore * 0.18 +
      instScore * 0.18 +
      volatilityScore * 0.1 +
      liquidityScore * 0.12,
  );

  const grade: RadarAnalysis["grade"] =
    overallScore >= 80
      ? "A"
      : overallScore >= 68
        ? "B"
        : overallScore >= 54
          ? "C"
          : overallScore >= 40
            ? "D"
            : "E";

  // Risk breakdown (0..100, higher = more risk)
  const sellDays5 = recent5Flows.filter((f) => f.totalNet < 0).length;
  const mainSellAnomaly = clamp(
    flows.length > 0 ? Math.round(sellDays5 * 16 + (net5 < 0 ? 15 : 0)) : 28,
  );
  const lastVol = last?.volume ?? 0;
  const volSpike = avgVol20 > 0 ? lastVol / avgVol20 : 1;
  const turnoverRisk = clamp(Math.round(volSpike * 28));
  const volatilityRisk = clamp(Math.round(100 - volatilityScore));
  const biasRisk = clamp(Math.round(Math.abs(bias20 ?? 0) * 6.5));
  const riskScore = Math.round(
    mainSellAnomaly * 0.3 +
      turnoverRisk * 0.2 +
      volatilityRisk * 0.25 +
      biasRisk * 0.25,
  );
  const riskLevel: AiDecision["riskLevel"] =
    riskScore >= 65 ? "高風險" : riskScore >= 40 ? "中等風險" : "低風險";

  const stance: AiDecision["stance"] =
    overallScore >= 68 && riskScore < 65
      ? "AI 偏多"
      : overallScore < 48 || riskScore >= 72
        ? "AI 警戒"
        : "AI 中性";
  const stanceTone: AiDecision["stanceTone"] =
    stance === "AI 偏多" ? "bull" : stance === "AI 警戒" ? "bear" : "neutral";

  const trendText =
    trendScore >= 70
      ? "多頭排列，均線支撐明確"
      : trendScore <= 40
        ? "均線反壓，處於修正格局"
        : "區間震盪整理，等待方向突破";

  const shortTermText =
    rsi14 === null
      ? "資料累積中"
      : rsi14 >= 72
        ? `RSI ${rsi14.toFixed(1)} 偏熱，慎防短線乖離拉回`
        : rsi14 <= 32
          ? `RSI ${rsi14.toFixed(1)} 進入超賣區，留意反彈訊號`
          : `RSI ${rsi14.toFixed(1)} 位於健康動能帶`;

  const mainForceText =
    flows.length === 0
      ? "尚無近期法人買賣超資料"
      : net5 > 0
        ? `近 5 日三大法人淨買超 ${Math.round(net5 / 1000).toLocaleString()} 張`
        : `近 5 日三大法人淨賣超 ${Math.round(Math.abs(net5) / 1000).toLocaleString()} 張`;

  const chipStructureText =
    vwap20 && lastClose >= vwap20
      ? `現價站上 20 日均價線 (${vwap20.toFixed(1)})，成本結構偏強`
      : vwap20
        ? `現價位於 20 日均價線 (${vwap20.toFixed(1)}) 下方，上方待消化套牢`
        : "籌碼結構整理中";

  // 10-day normal-distribution scenario fan (historical drift + vol simulation)
  const days = 10;
  const sigma = Math.max(0.008, Math.min(0.045, dailyVol || 0.015));
  const drift = Math.max(-0.004, Math.min(0.004, meanRet));
  const medianPath: number[] = [lastClose];
  const upperPath: number[] = [lastClose];
  const lowerPath: number[] = [lastClose];
  for (let d = 1; d <= days; d++) {
    const med = lastClose * Math.exp(drift * d);
    const band = sigma * Math.sqrt(d);
    medianPath.push(med);
    upperPath.push(med * Math.exp(1.28 * band));
    lowerPath.push(med * Math.exp(-1.28 * band));
  }

  // Approximate probabilities over 10 days using +/- 2% sideways band
  const zUp = (0.02 - drift * days) / (sigma * Math.sqrt(days));
  const zDown = (-0.02 - drift * days) / (sigma * Math.sqrt(days));
  const cdf = (z: number) => 0.5 * (1 + erf(z / Math.SQRT2));
  const pDown = Math.round(cdf(zDown) * 100);
  const pUp = Math.round((1 - cdf(zUp)) * 100);
  const pSideways = Math.max(0, 100 - pUp - pDown);

  return {
    dimensions,
    overallScore,
    grade,
    aiDecision: {
      stance,
      stanceTone,
      trend: trendText,
      shortTerm: shortTermText,
      mainForce: mainForceText,
      chipStructure: chipStructureText,
      chipHealth: chipScore,
      riskScore,
      riskLevel,
      support: sr.support,
      resistance: sr.resistance,
    },
    riskBreakdown: {
      mainSellAnomaly,
      turnoverRisk,
      volatilityRisk,
      biasRisk,
    },
    scenarioFan: {
      days,
      basePrice: lastClose,
      pUp,
      pSideways,
      pDown,
      medianPath,
      upperPath,
      lowerPath,
    },
    heatZones,
    rsi14,
    bias20,
    vwap20,
    atr14,
  };
}

/** Abramowitz & Stegun approximation for error function erf(x). */
function erf(x: number): number {
  const sign = x >= 0 ? 1 : -1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-ax * ax);
  return sign * y;
}
