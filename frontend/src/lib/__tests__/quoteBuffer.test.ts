import { beforeEach, describe, expect, it, vi } from "vitest";
import { useStore } from "../../store/useStore";
import { mkQuote } from "../../test/fixtures";
import { quoteBuffer } from "../quoteBuffer";

describe("quoteBuffer", () => {
  let frames: FrameRequestCallback[];
  let applySpy: ReturnType<typeof vi.fn>;
  const runFrame = () => frames.splice(0).forEach((cb) => cb(0));

  beforeEach(() => {
    frames = [];
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      frames.push(cb);
      return frames.length;
    });
    applySpy = vi.fn();
    useStore.setState({ quotes: {}, flashes: {}, applyQuotes: applySpy });
  });

  it("is last-write-wins per symbol within a frame", () => {
    quoteBuffer.push(mkQuote({ symbol: "LWW", seq: 1, price: 10 }));
    quoteBuffer.push(mkQuote({ symbol: "LWW", seq: 2, price: 11 }));
    quoteBuffer.push(mkQuote({ symbol: "LWW", seq: 3, price: 12 }));
    runFrame();
    expect(applySpy).toHaveBeenCalledTimes(1);
    const batch = applySpy.mock.calls[0][0];
    expect(batch).toHaveLength(1);
    expect(batch[0].price).toBe(12);
  });

  it("drops stale or duplicate seq numbers", () => {
    expect(quoteBuffer.push(mkQuote({ symbol: "SEQ", seq: 5 }))).toBe(true);
    expect(quoteBuffer.push(mkQuote({ symbol: "SEQ", seq: 5 }))).toBe(false);
    expect(quoteBuffer.push(mkQuote({ symbol: "SEQ", seq: 4 }))).toBe(false);
    expect(quoteBuffer.push(mkQuote({ symbol: "SEQ", seq: 6 }))).toBe(true);
    runFrame();
    expect(applySpy.mock.calls[0][0][0].seq).toBe(6);
  });

  it("resetSeq accepts a lower seq (e.g. after reconnect)", () => {
    quoteBuffer.push(mkQuote({ symbol: "RST", seq: 100 }));
    runFrame();
    expect(
      quoteBuffer.push(mkQuote({ symbol: "RST", seq: 1 }), { resetSeq: true }),
    ).toBe(true);
    runFrame(); // leave the singleton unscheduled for later tests
  });

  it("schedules one rAF and one store flush per frame for many symbols", () => {
    for (let i = 0; i < 50; i++) {
      quoteBuffer.push(mkQuote({ symbol: "S" + (i % 5), seq: 1000 + i }));
    }
    expect(frames).toHaveLength(1);
    runFrame();
    expect(applySpy).toHaveBeenCalledTimes(1);
    expect(applySpy.mock.calls[0][0]).toHaveLength(5);
  });

  it("does not flush when nothing is dirty, and reschedules afterwards", () => {
    quoteBuffer.push(mkQuote({ symbol: "DIRTY", seq: 1 }));
    runFrame();
    expect(frames).toHaveLength(0);
    quoteBuffer.push(mkQuote({ symbol: "DIRTY", seq: 2 }));
    expect(frames).toHaveLength(1);
    runFrame();
    expect(applySpy).toHaveBeenCalledTimes(2);
  });
});
