"""
PulseTrade — Fubon Neo API Quote Collector (Sidecar Bridge)

Bridges Fubon Neo API (`fubon-neo` Python SDK) real-time trades & order books into Redis:
  - Snapshot:  SET quote:vip:{symbol} <json> EX 60
  - Index:     SADD quote:vip:index {symbol}
  - Stream:    PUBLISH channel:quotes:vip <json>
  - Heartbeat: SET heartbeat:fubon_neo <iso_utc> EX 5  (refreshed every 2s)

Usage:
  python fubon_bridge.py --dry-run   # Test Redis + heartbeat + Java VIP routing without credentials
  python fubon_bridge.py             # Connect to Fubon Neo API (requires FUBON_* in .env)
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import signal
import sys
import threading
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import redis
from dotenv import load_dotenv

# ---------------------------------------------------------------------------
# Configuration
# ---------------------------------------------------------------------------
BASE_DIR = Path(__file__).resolve().parent

load_dotenv(BASE_DIR.parent / ".env")
load_dotenv(BASE_DIR / ".env", override=True)

REDIS_HOST = os.getenv("SPRING_DATA_REDIS_HOST", os.getenv("REDIS_HOST", "localhost"))
REDIS_PORT = int(os.getenv("SPRING_DATA_REDIS_PORT", os.getenv("REDIS_PORT", "6379")))

FUBON_ID = os.getenv("FUBON_ID", "")
FUBON_API_KEY = os.getenv("FUBON_API_KEY", "")
FUBON_PASSWORD = os.getenv("FUBON_PASSWORD", "")
FUBON_CERT_PATH = os.getenv("FUBON_CERT_PATH", "")
FUBON_CERT_PASSWORD = os.getenv("FUBON_CERT_PASSWORD", "")

VIP_SNAPSHOT_PREFIX = "quote:vip:"
VIP_INDEX_KEY = "quote:vip:index"
VIP_CHANNEL = "channel:quotes:vip"
HEARTBEAT_KEY = "heartbeat:fubon_neo"
HEARTBEAT_INTERVAL_SEC = 2.0
HEARTBEAT_TTL_SEC = 5
SNAPSHOT_TTL_SEC = 180

SOURCE_TAG = "FUBON_NEO"

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s - %(message)s",
)
log = logging.getLogger("fubon_bridge")


# ---------------------------------------------------------------------------
# Standardized VIP Quote Payload (matches docs/API_SPEC.md §7)
# ---------------------------------------------------------------------------
@dataclass
class DepthLevel:
    price: float
    size: int


@dataclass
class StandardizedQuote:
    symbol: str
    seq: int
    timestamp: str
    price: float
    bid: float
    ask: float
    spread: float
    bidSize: int
    askSize: int
    open: float
    high: float
    low: float
    prevClose: float
    change: float
    changePercent: float
    volume: int
    marketCap: int = 0
    currency: str = "TWD"
    source: str = SOURCE_TAG
    stale: bool = False
    bids: List[DepthLevel] = field(default_factory=list)
    asks: List[DepthLevel] = field(default_factory=list)

    def to_json(self) -> str:
        return json.dumps(asdict(self), ensure_ascii=False)


# ---------------------------------------------------------------------------
# Redis Publisher + Heartbeat Loop
# ---------------------------------------------------------------------------
class RedisQuoteBridge:
    def __init__(self, host: str, port: int) -> None:
        self.client = redis.Redis(host=host, port=port, decode_responses=True)
        self._seq: Dict[str, int] = {}
        self._stop_event = threading.Event()
        self._hb_thread: Optional[threading.Thread] = None

    def verify_connection(self) -> None:
        self.client.ping()
        log.info("Connected to Redis at %s:%s", REDIS_HOST, REDIS_PORT)

    def next_seq(self, symbol: str) -> int:
        val = self._seq.get(symbol, 0) + 1
        self._seq[symbol] = val
        return val

    def publish_quote(self, quote: StandardizedQuote) -> None:
        payload = quote.to_json()
        pipe = self.client.pipeline(transaction=False)
        pipe.set(f"{VIP_SNAPSHOT_PREFIX}{quote.symbol}", payload, ex=SNAPSHOT_TTL_SEC)
        pipe.sadd(VIP_INDEX_KEY, quote.symbol)
        pipe.publish(VIP_CHANNEL, payload)
        pipe.execute()

    def start_heartbeat(self) -> None:
        def _loop() -> None:
            while not self._stop_event.is_set():
                try:
                    now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")
                    self.client.set(HEARTBEAT_KEY, now_iso, ex=HEARTBEAT_TTL_SEC)
                except redis.RedisError as exc:
                    log.warning("Heartbeat write failed: %s", exc)
                self._stop_event.wait(HEARTBEAT_INTERVAL_SEC)

        self._hb_thread = threading.Thread(target=_loop, name="fubon-heartbeat", daemon=True)
        self._hb_thread.start()
        log.info("Started heartbeat loop (%ss interval, %ss TTL)", HEARTBEAT_INTERVAL_SEC, HEARTBEAT_TTL_SEC)

    def stop(self) -> None:
        self._stop_event.set()
        if self._hb_thread and self._hb_thread.is_alive():
            self._hb_thread.join(timeout=3)
        try:
            self.client.delete(HEARTBEAT_KEY)
        except redis.RedisError:
            pass
        log.info("Stopped RedisQuoteBridge cleanly.")


# ---------------------------------------------------------------------------
# Fubon Neo SDK Adapter
# ---------------------------------------------------------------------------
class FubonNeoAdapter:
    """
    Connects to Fubon Neo API (`fubon-neo` Python SDK):
      1. sdk = FubonSDK()
      2. sdk.login(FUBON_ID, FUBON_PASSWORD, FUBON_CERT_PATH, FUBON_CERT_PASSWORD)
      3. sdk.init_realtime()
      4. Subscribe to `trades` and `books` WebSocket channels for configured symbols
      5. Normalize callbacks into StandardizedQuote and publish to Redis
    """

    def __init__(self, bridge: RedisQuoteBridge, symbols: List[str]) -> None:
        self.bridge = bridge
        self.symbols = symbols
        self._code_to_symbol: Dict[str, str] = {s.split(".")[0]: s for s in symbols}
        self._state: Dict[str, Dict[str, Any]] = {}

    def normalize_tick(self, raw: Dict[str, Any]) -> StandardizedQuote:
        symbol = str(raw["symbol"]).upper()
        price = float(raw["price"])
        prev_close = float(raw.get("prev_close", price))
        bid = float(raw.get("bid", price))
        ask = float(raw.get("ask", price))
        change = round(price - prev_close, 4)
        change_pct = round((change / prev_close) * 100.0, 2) if prev_close > 0 else 0.0
        now_iso = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

        return StandardizedQuote(
            symbol=symbol,
            seq=self.bridge.next_seq(symbol),
            timestamp=now_iso,
            price=price,
            bid=bid,
            ask=ask,
            spread=round(max(0.0, ask - bid), 4),
            bidSize=int(raw.get("bid_size", 0)),
            askSize=int(raw.get("ask_size", 0)),
            open=float(raw.get("open", price)),
            high=float(raw.get("high", price)),
            low=float(raw.get("low", price)),
            prevClose=prev_close,
            change=change,
            changePercent=change_pct,
            volume=int(raw.get("volume", 0)),
            bids=[DepthLevel(**lvl) for lvl in raw.get("bids", [])],
            asks=[DepthLevel(**lvl) for lvl in raw.get("asks", [])],
        )

    def _ensure_state(self, sym: str, price: float = 0.0, prev_close: float = 0.0) -> Dict[str, Any]:
        st = self._state.get(sym)
        if st is None:
            base_ref = prev_close if prev_close > 0 else price
            st = {
                "open": price,
                "high": price,
                "low": price,
                "prev_close": base_ref,
                "last_price": price,
                "volume": 0,
                "bids": [],
                "asks": [],
            }
            self._state[sym] = st
            return st
        if price > 0:
            if st.get("open", 0.0) <= 0:
                st["open"] = price
            if st.get("high", 0.0) <= 0:
                st["high"] = price
            if st.get("low", 0.0) <= 0:
                st["low"] = price
            if st.get("prev_close", 0.0) <= 0:
                st["prev_close"] = prev_close if prev_close > 0 else price
        if prev_close > 0 and st.get("prev_close", 0.0) <= 0:
            st["prev_close"] = prev_close
        st.setdefault("volume", 0)
        st.setdefault("bids", [])
        st.setdefault("asks", [])
        st.setdefault("last_price", price)
        return st

    def _seed_intraday_snapshots(self, sdk: Any) -> None:
        rest_stock = getattr(getattr(getattr(sdk, "marketdata", None), "rest_client", None), "stock", None)
        intraday = getattr(rest_stock, "intraday", None)
        if intraday is None:
            return
        seeded = 0
        for sym in self.symbols:
            code = sym.split(".")[0]
            try:
                snap = intraday.quote(symbol=code)
                if not isinstance(snap, dict):
                    continue
                ref_price = float(snap.get("referencePrice") or snap.get("previousClose") or 0)
                price = float(snap.get("lastPrice") or snap.get("closePrice") or ref_price or 0)
                if price <= 0:
                    continue
                open_p = float(snap.get("openPrice") or price)
                high_p = float(snap.get("highPrice") or price)
                low_p = float(snap.get("lowPrice") or price)
                total_vol = snap.get("total", {}).get("tradeVolume") if isinstance(snap.get("total"), dict) else None
                vol_shares = int(total_vol) * 1000 if total_vol is not None else 0
                bids = [
                    {"price": float(b["price"]), "size": int(b["size"])}
                    for b in (snap.get("bids") or [])[:5]
                    if float(b.get("price", 0)) > 0
                ]
                asks = [
                    {"price": float(a["price"]), "size": int(a["size"])}
                    for a in (snap.get("asks") or [])[:5]
                    if float(a.get("price", 0)) > 0
                ]
                st = self._ensure_state(sym, price=price, prev_close=ref_price)
                st["open"] = open_p
                st["high"] = high_p
                st["low"] = low_p
                st["prev_close"] = ref_price if ref_price > 0 else price
                st["last_price"] = price
                st["volume"] = vol_shares
                if bids:
                    st["bids"] = bids
                if asks:
                    st["asks"] = asks

                quote = self.normalize_tick(
                    {
                        "symbol": sym,
                        "price": price,
                        "prev_close": st["prev_close"],
                        "open": st["open"],
                        "high": st["high"],
                        "low": st["low"],
                        "bid": bids[0]["price"] if bids else price,
                        "ask": asks[0]["price"] if asks else price,
                        "bid_size": bids[0]["size"] if bids else 0,
                        "ask_size": asks[0]["size"] if asks else 0,
                        "volume": st["volume"],
                        "bids": bids,
                        "asks": asks,
                    }
                )
                self.bridge.publish_quote(quote)
                seeded += 1
            except Exception as exc:
                log.debug("Snapshot seed skipped for %s: %s", sym, exc)
        if seeded > 0:
            log.info("Seeded %d/%d intraday snapshots from Fubon Neo REST API.", seeded, len(self.symbols))

    def _handle_ws_message(self, raw_message: str) -> None:
        try:
            msg = json.loads(raw_message) if isinstance(raw_message, str) else raw_message
            if not isinstance(msg, dict):
                return
            event = str(msg.get("event", "")).lower()
            if event in ("authenticated", "subscribed", "unsubscribed", "pong", "heartbeat"):
                return

            data = msg.get("data") or {}
            if not isinstance(data, dict):
                return
            channel = msg.get("channel") or data.get("channel")
            code = str(data.get("symbol", "")).strip().upper()
            if not code:
                return
            sym = self._code_to_symbol.get(code, f"{code}.TW")

            if channel == "books":
                bids = [
                    {"price": float(b["price"]), "size": int(b["size"])}
                    for b in data.get("bids", [])[:5]
                    if float(b.get("price", 0)) > 0
                ]
                asks = [
                    {"price": float(a["price"]), "size": int(a["size"])}
                    for a in data.get("asks", [])[:5]
                    if float(a.get("price", 0)) > 0
                ]
                st = self._ensure_state(sym)
                st["bids"] = bids
                st["asks"] = asks
                return

            if channel == "trades":
                price = float(data.get("price", 0))
                if price <= 0:
                    return
                ref_price = float(data.get("referencePrice") or 0)
                st = self._ensure_state(sym, price=price, prev_close=ref_price)
                st["last_price"] = price
                st["high"] = max(st["high"], price)
                st["low"] = min(st["low"], price)
                total_vol = data.get("total", {}).get("tradeVolume") if isinstance(data.get("total"), dict) else None
                st["volume"] = int(total_vol) * 1000 if total_vol is not None else st["volume"] + int(data.get("size", 0)) * 1000
                bids = st.get("bids", [])
                asks = st.get("asks", [])
                quote = self.normalize_tick(
                    {
                        "symbol": sym,
                        "price": price,
                        "prev_close": st["prev_close"],
                        "open": st["open"],
                        "high": st["high"],
                        "low": st["low"],
                        "bid": bids[0]["price"] if bids else price,
                        "ask": asks[0]["price"] if asks else price,
                        "bid_size": bids[0]["size"] if bids else 0,
                        "ask_size": asks[0]["size"] if asks else 0,
                        "volume": st["volume"],
                        "bids": bids,
                        "asks": asks,
                    }
                )
                self.bridge.publish_quote(quote)
        except Exception as exc:
            log.warning("Failed to process Fubon WS message: %s", exc)

    def start_live(self, stop_event: threading.Event) -> None:
        if not FUBON_ID or not FUBON_CERT_PATH:
            raise ValueError(
                "Missing Fubon Neo credentials in .env. Set FUBON_ID, FUBON_CERT_PATH, "
                "FUBON_CERT_PASSWORD, and either FUBON_API_KEY (recommended) or FUBON_PASSWORD."
            )
        if not FUBON_API_KEY and not FUBON_PASSWORD:
            raise ValueError(
                "Set either FUBON_API_KEY (recommended, read-only) or FUBON_PASSWORD in .env."
            )

        from fubon_neo.sdk import FubonSDK  # type: ignore

        sdk = FubonSDK()
        cert_pass = FUBON_CERT_PASSWORD or FUBON_ID
        if FUBON_API_KEY:
            log.info("Logging into Fubon Neo API via API Key (%s****)...", FUBON_ID[:3])
            accounts = sdk.apikey_login(FUBON_ID, FUBON_API_KEY, FUBON_CERT_PATH, cert_pass)
        else:
            log.info("Logging into Fubon Neo API via password (%s****)...", FUBON_ID[:3])
            accounts = sdk.login(FUBON_ID, FUBON_PASSWORD, FUBON_CERT_PATH, cert_pass)
        if not getattr(accounts, "is_success", False):
            raise RuntimeError(f"Fubon Neo login failed: {getattr(accounts, 'message', accounts)}")

        sdk.init_realtime()
        self._seed_intraday_snapshots(sdk)
        stock_ws = sdk.marketdata.websocket_client.stock
        stock_ws.on("message", self._handle_ws_message)
        stock_ws.on("connect", lambda: log.info("Connected to Fubon Neo marketdata WebSocket."))
        stock_ws.on("disconnect", lambda code, msg: log.warning("Fubon WS disconnected (%s): %s", code, msg))
        stock_ws.on("error", lambda err: log.error("Fubon WS error: %s", err))
        stock_ws.connect()

        for sym in self.symbols:
            code = sym.split(".")[0]
            stock_ws.subscribe({"channel": "trades", "symbol": code})
            stock_ws.subscribe({"channel": "books", "symbol": code})
        log.info("Subscribed to %d symbols on Fubon Neo API: %s", len(self.symbols), self.symbols)

        try:
            while not stop_event.is_set():
                stop_event.wait(1.0)
        finally:
            try:
                stock_ws.disconnect()
                sdk.logout()
            except Exception:
                pass

    def run_dry_run(self, stop_event: threading.Event) -> None:
        """Publishes synthetic VIP test ticks to verify Redis Pub/Sub + heartbeat + Java routing."""
        log.info("Running in --dry-run mode for symbols: %s", self.symbols)
        step = 0
        while not stop_event.is_set():
            delta = (step % 5 - 2) * 5.0
            for idx, sym in enumerate(self.symbols):
                base = 2280.0 if sym == "2330.TW" else (190.0 if sym == "0050.TW" else 560.0 + idx * 10.0)
                price = round(base + delta, 2)
                quote = self.normalize_tick(
                    {
                        "symbol": sym,
                        "price": price,
                        "prev_close": base,
                        "open": base,
                        "high": max(base, price),
                        "low": min(base, price),
                        "bid": round(price - 1.0, 2),
                        "ask": price,
                        "bid_size": 120 + step % 30,
                        "ask_size": 85 + step % 20,
                        "volume": 35000000 + step * 5000,
                        "bids": [{"price": round(price - 1.0 * i, 2), "size": 100 * i} for i in range(1, 6)],
                        "asks": [{"price": round(price + 1.0 * (i - 1), 2), "size": 80 * i} for i in range(1, 6)],
                    }
                )
                self.bridge.publish_quote(quote)
            step += 1
            stop_event.wait(1.0)


# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------
def main() -> int:
    parser = argparse.ArgumentParser(description="PulseTrade Fubon Neo API Sidecar Collector")
    parser.add_argument("--dry-run", action="store_true", help="Publish VIP test ticks without Fubon credentials")
    parser.add_argument(
        "--symbols",
        default=os.getenv("FUBON_SYMBOLS", "2330.TW,0050.TW,2317.TW,2454.TW,6488.TWO"),
        help="Comma-separated symbols to subscribe",
    )
    args = parser.parse_args()
    symbols = [s.strip().upper() for s in args.symbols.split(",") if s.strip()]

    stop_event = threading.Event()

    def _handle_sig(_signum: int, _frame: Any) -> None:
        log.info("Shutdown signal received.")
        stop_event.set()

    signal.signal(signal.SIGINT, _handle_sig)
    signal.signal(signal.SIGTERM, _handle_sig)

    bridge = RedisQuoteBridge(REDIS_HOST, REDIS_PORT)
    bridge.verify_connection()
    bridge.start_heartbeat()

    adapter = FubonNeoAdapter(bridge, symbols)
    try:
        if args.dry_run:
            adapter.run_dry_run(stop_event)
        else:
            adapter.start_live(stop_event)
    finally:
        bridge.stop()
    return 0


if __name__ == "__main__":
    sys.exit(main())
