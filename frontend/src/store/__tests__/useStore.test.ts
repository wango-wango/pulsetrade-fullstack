import { beforeEach, describe, expect, it } from "vitest";
import { mkQuote, mkStock } from "../../test/fixtures";
import { useStore } from "../useStore";

describe("useStore.applyQuotes flash direction", () => {
  beforeEach(() => useStore.setState({ quotes: {}, flashes: {} }));
  const apply = (price: number) =>
    useStore.getState().applyQuotes([mkQuote({ price })]);

  it("does not flash on the first quote", () => {
    apply(100);
    expect(useStore.getState().flashes.AAPL).toBeUndefined();
    expect(useStore.getState().quotes.AAPL.price).toBe(100);
  });

  it("flashes up on increase and down on decrease, bumping n", () => {
    apply(100);
    apply(101);
    expect(useStore.getState().flashes.AAPL).toEqual({ dir: "up", n: 1 });
    apply(99);
    expect(useStore.getState().flashes.AAPL).toEqual({ dir: "down", n: 2 });
  });

  it("keeps the flash unchanged when price is unchanged", () => {
    apply(100);
    apply(101);
    const before = useStore.getState().flashes.AAPL;
    apply(101);
    expect(useStore.getState().flashes.AAPL).toEqual(before);
  });
});

describe("useStore colorMode & watchlists", () => {
  beforeEach(() => {
    localStorage.clear();
    useStore.getState().setColorMode("tw");
    useStore.setState({
      stocks: [],
      watchlists: [],
      activeWatchlistId: null,
      watchlist: [],
    });
  });

  it("defaults to Taiwan red-up colorMode and persists toggle to localStorage + DOM", () => {
    expect(useStore.getState().colorMode).toBe("tw");
    expect(document.documentElement.dataset.colorMode).toBe("tw");

    useStore.getState().toggleColorMode();
    expect(useStore.getState().colorMode).toBe("us");
    expect(localStorage.getItem("pulsetrade:colorMode")).toBe("us");
    expect(document.documentElement.dataset.colorMode).toBe("us");

    useStore.getState().toggleColorMode();
    expect(useStore.getState().colorMode).toBe("tw");
    expect(localStorage.getItem("pulsetrade:colorMode")).toBe("tw");
  });

  it("switches active watchlist and syncs watchlist symbols", () => {
    useStore.getState().setWatchlists([
      {
        id: "wl-1",
        name: "自選股清單 1",
        items: [{ symbol: "2330", position: 0, addedAt: "" }],
      },
      {
        id: "wl-2",
        name: "自選股清單 2",
        items: [{ symbol: "6488", position: 0, addedAt: "" }],
      },
    ]);
    expect(useStore.getState().activeWatchlistId).toBe("wl-1");
    expect(useStore.getState().watchlist).toEqual(["2330"]);

    useStore.getState().setActiveWatchlistId("wl-2");
    expect(useStore.getState().watchlist).toEqual(["6488"]);
  });

  it("merges stocks by symbol without duplicates", () => {
    useStore
      .getState()
      .mergeStocks([mkStock("2330", "台積電", { market: "TWSE" })]);
    useStore
      .getState()
      .mergeStocks([
        mkStock("2330", "台積電", { market: "TWSE" }),
        mkStock("6488", "環球晶", { market: "TPEX" }),
      ]);
    expect(useStore.getState().stocks.map((s) => s.symbol)).toEqual([
      "2330",
      "6488",
    ]);
  });
});

describe("useStore auth & feedStatus", () => {
  beforeEach(() => {
    sessionStorage.clear();
    useStore.getState().clearAuth();
    useStore.getState().setFeedStatus(null);
  });

  it("persists auth token in sessionStorage on setAuth and clears on clearAuth", () => {
    expect(useStore.getState().authRole).toBe("ROLE_GUEST");
    expect(useStore.getState().authToken).toBeNull();

    useStore.getState().setAuth("jwt-token-123", "admin", "ROLE_ADMIN");
    expect(useStore.getState().authToken).toBe("jwt-token-123");
    expect(useStore.getState().authUsername).toBe("admin");
    expect(useStore.getState().authRole).toBe("ROLE_ADMIN");
    expect(sessionStorage.getItem("pulsetrade:token")).toBe("jwt-token-123");

    useStore.getState().clearAuth();
    expect(useStore.getState().authToken).toBeNull();
    expect(useStore.getState().authUsername).toBeNull();
    expect(useStore.getState().authRole).toBe("ROLE_GUEST");
    expect(sessionStorage.getItem("pulsetrade:token")).toBeNull();
  });

  it("updates feedStatus state", () => {
    useStore.getState().setFeedStatus({
      role: "ROLE_ADMIN",
      activeSource: "FUBON_NEO",
      fubonAlive: true,
      lastHeartbeat: "2026-12-04T08:00:00Z",
    });
    expect(useStore.getState().feedStatus?.activeSource).toBe("FUBON_NEO");
    expect(useStore.getState().feedStatus?.fubonAlive).toBe(true);
  });
});
