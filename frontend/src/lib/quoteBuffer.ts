import { useStore } from "../store/useStore";
import type { Quote } from "../types";

/**
 * ADR-003: WebSocket handlers write into a mutable last-write-wins map outside
 * React; one rAF loop flushes it into Zustand with a single set() per frame.
 */
class QuoteBuffer {
  private pending = new Map<string, Quote>();
  private lastSeq = new Map<string, number>();
  private scheduled = false;

  /** Returns false when dropped as stale (seq <= last seen). */
  push(q: Quote, opts: { resetSeq?: boolean } = {}): boolean {
    const last = this.lastSeq.get(q.symbol);
    if (!opts.resetSeq && last !== undefined && q.seq <= last) return false;
    this.lastSeq.set(q.symbol, q.seq);
    this.pending.set(q.symbol, q);
    this.schedule();
    return true;
  }

  private schedule() {
    if (this.scheduled) return;
    this.scheduled = true;
    requestAnimationFrame(this.flush);
  }

  private flush = () => {
    this.scheduled = false;
    if (this.pending.size === 0) return; // only when dirty
    const batch = [...this.pending.values()];
    this.pending.clear();
    useStore.getState().applyQuotes(batch);
  };
}

export const quoteBuffer = new QuoteBuffer();
