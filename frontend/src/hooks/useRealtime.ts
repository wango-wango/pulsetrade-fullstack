import { useEffect, useRef } from "react";
import { useStore } from "../store/useStore";
import type { Depth, MarketOverview, MarketsOverview, Quote } from "../types";
import { api } from "../lib/api";
import { quoteBuffer } from "../lib/quoteBuffer";
import {
  restartRealtime,
  startRealtime,
  stopRealtime,
  subscribeTopic,
} from "../lib/realtime";

/** Opens the STOMP connection and wires global topics. Mount once. */
export function useRealtime() {
  const authToken = useStore((s) => s.authToken);
  const authRole = useStore((s) => s.authRole);
  const prevTokenRef = useRef<string | null>(authToken);

  // Only subscribe to active watchlist symbols + currently selected stock
  // to avoid subscribing to ~1,800 symbols at once.
  const subscribedKey = useStore((s) => {
    const set = new Set<string>(s.watchlist);
    if (s.selected) set.add(s.selected);
    return [...set].sort().join(",");
  });

  useEffect(() => {
    startRealtime(useStore.getState().authToken);
    const offOverview = subscribeTopic("/topic/market-overview", (b) =>
      useStore.getState().setOverview(b as MarketOverview),
    );
    const offIndices = subscribeTopic("/topic/indices", (b) =>
      useStore.getState().setMarketsOverview(b as MarketsOverview),
    );

    // Verify restored session token on startup
    const verifyRestoredSession = async () => {
      const storedToken = useStore.getState().authToken;
      if (!storedToken) {
        useStore.getState().setAuthReady(true);
        return;
      }
      try {
        const me = await api.me();
        if (me.role === "ROLE_ADMIN") {
          useStore
            .getState()
            .setAuth(storedToken, me.username ?? "admin", me.role);
        } else {
          useStore.getState().clearAuth();
        }
      } catch {
        useStore.getState().clearAuth();
      }
    };
    void verifyRestoredSession();

    return () => {
      offOverview();
      offIndices();
      stopRealtime();
    };
  }, []);

  // Reconnect STOMP with updated Authorization connectHeaders on login / logout
  useEffect(() => {
    if (prevTokenRef.current === authToken) return;
    prevTokenRef.current = authToken;
    void restartRealtime(authToken);
  }, [authToken]);

  // Poll feed status every 5 seconds (and immediately on login / logout)
  useEffect(() => {
    let cancelled = false;
    const poll = () => {
      api
        .feedStatus()
        .then((fs) => {
          if (cancelled) return;
          useStore.getState().setFeedStatus(fs);
          if (
            fs.role === "ROLE_GUEST" &&
            useStore.getState().authRole === "ROLE_ADMIN"
          ) {
            useStore.getState().clearAuth();
          }
        })
        .catch(() => undefined);
    };
    poll();
    const timer = window.setInterval(poll, 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [authToken, authRole]);

  const quotePrefix =
    authRole === "ROLE_ADMIN" ? "/topic/quotes/vip" : "/topic/quotes";

  useEffect(() => {
    if (!subscribedKey) return;
    const offs = subscribedKey
      .split(",")
      .filter(Boolean)
      .map((sym) =>
        subscribeTopic(`${quotePrefix}/${sym}`, (b) =>
          quoteBuffer.push(b as Quote),
        ),
      );
    return () => offs.forEach((o) => o());
  }, [subscribedKey, quotePrefix]);
}

/** Depth stream for the selected symbol. */
export function useDepthStream(symbol: string) {
  const authRole = useStore((s) => s.authRole);
  const depthPrefix =
    authRole === "ROLE_ADMIN" ? "/topic/depth/vip" : "/topic/depth";

  useEffect(() => {
    if (!symbol) return;
    return subscribeTopic(`${depthPrefix}/${symbol}`, (b) => {
      const d = b as Depth;
      if (d.symbol === symbol) useStore.getState().setDepth(d);
    });
  }, [symbol, depthPrefix]);
}
