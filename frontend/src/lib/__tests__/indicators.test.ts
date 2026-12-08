import { describe, expect, it } from "vitest";
import type { Candle, InstitutionalFlow } from "../../types";
import {
  aggregateCandles,
  calcATR,
  calcBias,
  calcBollinger,
  calcDMI,
  calcOBV,
  calcRSI,
  calcSMA,
  calcVWAP,
  computeRadarScores,
  detectPatterns,
  detectSupportResistance,
} from "../indicators";

function makeSeries(closes: number[], baseTime = 1_700_000_000): Candle[] {
  return closes.map((close, idx) => ({
    time: baseTime + idx * 86400,
    open: idx === 0 ? close * 0.995 : closes[idx - 1],
    high: close * 1.015,
    low: close * 0.985,
    close,
    volume: 10_000_000 + idx * 100_000,
  }));
}

describe("indicators engine", () => {
  it("calculates SMA accurately", () => {
    const candles = makeSeries([10, 20, 30, 40, 50]);
    const sma3 = calcSMA(candles, 3);
    expect(sma3).toEqual([null, null, 20, 30, 40]);
  });

  it("calculates Bollinger Bands with upper > mid > lower", () => {
    const candles = makeSeries(
      Array.from({ length: 30 }, (_, i) => 100 + Math.sin(i / 2) * 5 + i * 0.5),
    );
    const bb = calcBollinger(candles, 20, 2);
    expect(bb.mid[18]).toBeNull();
    expect(bb.mid[19]).not.toBeNull();
    expect(bb.upper[29]!).toBeGreaterThan(bb.mid[29]!);
    expect(bb.lower[29]!).toBeLessThan(bb.mid[29]!);
  });

  it("calculates VWAP over rolling window", () => {
    const candles: Candle[] = [
      { time: 1, open: 100, high: 100, low: 100, close: 100, volume: 1000 },
      { time: 2, open: 200, high: 200, low: 200, close: 200, volume: 3000 },
    ];
    expect(calcVWAP(candles, 20)).toBeCloseTo(175, 5);
  });

  it("calculates RSI in [0, 100] and reflects uptrend vs downtrend", () => {
    const up = makeSeries(Array.from({ length: 25 }, (_, i) => 100 + i * 2));
    const down = makeSeries(Array.from({ length: 25 }, (_, i) => 200 - i * 2));
    const rsiUp = calcRSI(up, 14);
    const rsiDown = calcRSI(down, 14);
    expect(rsiUp[24]!).toBeGreaterThan(80);
    expect(rsiDown[24]!).toBeLessThan(20);
  });

  it("calculates ATR, OBV, DMI, and Bias", () => {
    const candles = makeSeries(
      Array.from({ length: 45 }, (_, i) => 100 + i * 1.2 + (i % 3)),
    );
    const atr = calcATR(candles, 14);
    const obv = calcOBV(candles);
    const dmi = calcDMI(candles, 14);
    const bias = calcBias(candles, 20);

    expect(atr[44]!).toBeGreaterThan(0);
    expect(obv.length).toBe(45);
    expect(obv[44]).toBeGreaterThan(0);
    expect(dmi.plusDI[44]!).toBeGreaterThan(dmi.minusDI[44]!);
    expect(dmi.adx[44]!).toBeGreaterThan(0);
    expect(bias[44]!).toBeGreaterThan(0);
  });

  it("aggregates daily candles into weekly and monthly bars", () => {
    const candles = makeSeries(Array.from({ length: 40 }, (_, i) => 100 + i));
    const weekly = aggregateCandles(candles, "1W");
    const monthly = aggregateCandles(candles, "1M");
    expect(weekly.length).toBeLessThan(candles.length);
    expect(monthly.length).toBeLessThan(weekly.length);
    expect(weekly.reduce((a, c) => a + c.volume, 0)).toBe(
      candles.reduce((a, c) => a + c.volume, 0),
    );
  });

  it("detects bullish engulfing, bearish engulfing, hammer, and doji patterns", () => {
    const candles: Candle[] = [
      {
        time: 1700000000,
        open: 100,
        high: 102,
        low: 98,
        close: 101,
        volume: 1000,
      },
      // Bearish candle
      {
        time: 1700086400,
        open: 105,
        high: 106,
        low: 99,
        close: 100,
        volume: 1000,
      },
      // Bullish Engulfing
      {
        time: 1700172800,
        open: 99,
        high: 108,
        low: 98,
        close: 107,
        volume: 1500,
      },
      // Bearish Engulfing
      {
        time: 1700259200,
        open: 108,
        high: 109,
        low: 97,
        close: 98,
        volume: 1600,
      },
      // Hammer (long lower wick)
      {
        time: 1700345600,
        open: 98,
        high: 99.5,
        low: 88,
        close: 99,
        volume: 1200,
      },
      // Doji
      {
        time: 1700432000,
        open: 99,
        high: 104,
        low: 94,
        close: 99.2,
        volume: 1100,
      },
    ];
    const patterns = detectPatterns(candles);
    const names = patterns.map((p) => p.name);
    expect(names).toContain("多頭吞噬");
    expect(names).toContain("空頭吞噬");
    expect(names).toContain("錘子線");
    expect(names).toContain("十字星");
  });

  it("computes support/resistance and 6-axis radar analysis", () => {
    const candles = makeSeries(
      Array.from({ length: 80 }, (_, i) => 500 + i * 2.5 + Math.sin(i / 3) * 4),
    );
    const flows: InstitutionalFlow[] = Array.from({ length: 20 }, (_, i) => ({
      date: `2026-11-${String(i + 1).padStart(2, "0")}`,
      foreignNet: 4_000_000,
      trustNet: 1_200_000,
      dealerNet: 300_000,
      totalNet: 5_500_000,
      totalBuy: 9_000_000,
      totalSell: 3_500_000,
    }));

    const sr = detectSupportResistance(candles, 60);
    expect(sr.resistance).toBeGreaterThan(sr.support);

    const radar = computeRadarScores(candles, flows);
    expect(radar.dimensions).toHaveLength(6);
    for (const d of radar.dimensions) {
      expect(d.score).toBeGreaterThanOrEqual(0);
      expect(d.score).toBeLessThanOrEqual(100);
    }
    expect(radar.overallScore).toBeGreaterThanOrEqual(65);
    expect(["A", "B", "C", "D", "E"]).toContain(radar.grade);
    expect(radar.aiDecision.stance).toBe("AI 偏多");
    expect(
      radar.scenarioFan.pUp +
        radar.scenarioFan.pSideways +
        radar.scenarioFan.pDown,
    ).toBe(100);
    expect(radar.heatZones.length).toBeGreaterThan(0);
  });
});
