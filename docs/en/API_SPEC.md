[繁體中文](../zh-TW/API_SPEC.md) | English

# PulseTrade — API Specification

**Base URL:** `http://localhost:8080` (direct) or `http://localhost:3000` (via nginx proxy)
**REST prefix:** `/api/v1` · **WebSocket endpoint:** `/ws` (STOMP 1.2)
**Content type:** `application/json` (errors: `application/problem+json`) · **Timestamps:** ISO-8601 UTC

## 1. Conventions

- **Auth (MVP):** none; all requests act as the seeded `demo` user. Future: `Authorization: Bearer <JWT>`.
- **Prices:** JSON numbers (decimal), rounded to the symbol's `priceScale`.
- **Intervals:** `15m`, `1H`, `1D`.
- **Symbols:** case-insensitive on input, returned uppercase. Must match `^[A-Z0-9]{1,6}(\.[A-Z]{2})?$` and exist in `stocks`.
- **Correlation:** every response carries `X-Request-Id`.

## 2. REST Endpoints

| Method | Path | Description | Success |
|--------|------|-------------|---------|
| GET | `/api/v1/stocks` | List supported stocks/ETFs | 200 |
| GET | `/api/v1/stocks/{symbol}` | Stock metadata | 200 |
| GET | `/api/v1/stocks/{symbol}/candles` | Historical OHLCV | 200 |
| GET | `/api/v1/quotes` | Latest snapshot for all symbols (Redis) | 200 |
| GET | `/api/v1/quotes/{symbol}` | Latest snapshot (Redis) | 200 |
| GET | `/api/v1/stocks/{symbol}/depth` | Mock order book snapshot | 200 |
| GET | `/api/v1/watchlists` | Get the user's watchlist(s) | 200 |
| POST | `/api/v1/watchlists/items` | Add symbol to default watchlist | 201 |
| DELETE | `/api/v1/watchlists/items/{symbol}` | Remove symbol | 204 |
| GET | `/actuator/health` | Liveness/readiness | 200 |

> **Decision (Q3):** mutations live on the sub-resource `/api/v1/watchlists/items`.

### 2.1 `GET /api/v1/stocks`

**200**
```json
[
  {
    "symbol": "AAPL",
    "name": "Apple Inc.",
    "type": "STOCK",
    "exchange": "NASDAQ",
    "currency": "USD",
    "sharesOutstanding": 15300000000,
    "priceScale": 2
  },
  {
    "symbol": "2330.TW",
    "name": "Taiwan Semiconductor Mfg.",
    "type": "STOCK",
    "exchange": "TWSE",
    "currency": "TWD",
    "sharesOutstanding": 25930000000,
    "priceScale": 0
  }
]
```

### 2.2 `GET /api/v1/stocks/{symbol}`

Same object as above, single. **404** if unknown.

### 2.3 `GET /api/v1/stocks/{symbol}/candles`

| Param | Type | Default | Constraints |
|-------|------|---------|-------------|
| `interval` | enum | `1D` | `15m` \| `1H` \| `1D` |
| `limit` | int | `100` | 1–1000 |
| `to` | ISO-8601 | now | optional; return candles with `ts < to` (backwards pagination) |

Candles are returned in **ascending** time order (ready for lightweight-charts); the query selects the newest `limit` rows (`ORDER BY ts DESC LIMIT n`) then reverses.

**Request:** `GET /api/v1/stocks/AAPL/candles?interval=1D&limit=3`

**200**
```json
{
  "symbol": "AAPL",
  "interval": "1D",
  "count": 3,
  "candles": [
    { "time": 1763942400, "timestamp": "2026-11-24T00:00:00Z", "open": 224.10, "high": 226.80, "low": 223.55, "close": 226.12, "volume": 51234000 },
    { "time": 1764028800, "timestamp": "2026-11-25T00:00:00Z", "open": 226.12, "high": 227.40, "low": 224.90, "close": 225.31, "volume": 47810500 },
    { "time": 1764115200, "timestamp": "2026-11-26T00:00:00Z", "open": 225.31, "high": 226.02, "low": 224.77, "close": 225.74, "volume": 18420300 }
  ]
}
```
`time` = UTC epoch **seconds** (lightweight-charts `UTCTimestamp`).

### 2.4 `GET /api/v1/quotes` and `/api/v1/quotes/{symbol}`

**200 (single)** — the `Quote` object (identical to the WebSocket payload, §4.2):
```json
{
  "symbol": "AAPL",
  "seq": 18234,
  "timestamp": "2026-11-26T07:35:21.482Z",
  "price": 225.74,
  "bid": 225.73,
  "ask": 225.75,
  "spread": 0.02,
  "bidSize": 400,
  "askSize": 300,
  "open": 224.90,
  "high": 226.02,
  "low": 224.50,
  "prevClose": 225.31,
  "change": 0.43,
  "changePercent": 0.19,
  "volume": 18420300,
  "marketCap": 3453822000000,
  "currency": "USD"
}
```
`GET /api/v1/quotes` returns `{ "quotes": [Quote, ...], "asOf": "<ISO>" }`. **503** if the simulator has not produced a first tick yet (`Retry-After: 1`).

### 2.5 `GET /api/v1/stocks/{symbol}/depth`

Mock Level-2 book, 10 levels per side, derived from the current mid price.
```json
{
  "symbol": "AAPL",
  "timestamp": "2026-11-26T07:35:21.482Z",
  "bids": [ { "price": 225.73, "size": 400 }, { "price": 225.72, "size": 620 } ],
  "asks": [ { "price": 225.75, "size": 300 }, { "price": 225.76, "size": 540 } ]
}
```
(Arrays truncated here; production responses have 10 levels each.) Depth is also pushed on `/topic/depth/{symbol}` (§4.4).

### 2.6 `GET /api/v1/watchlists`

**200**
```json
{
  "id": "00000000-0000-0000-0000-0000000000a1",
  "name": "Default",
  "items": [
    { "symbol": "AAPL", "position": 0, "addedAt": "2026-11-26T07:00:00Z" },
    { "symbol": "NVDA", "position": 1, "addedAt": "2026-11-26T07:00:00Z" }
  ]
}
```

### 2.7 `POST /api/v1/watchlists/items`

**Request**
```json
{ "symbol": "TSLA" }
```
**201** (`Location: /api/v1/watchlists/items/TSLA`)
```json
{ "symbol": "TSLA", "position": 2, "addedAt": "2026-11-26T07:36:02Z" }
```
**Errors:** 400 invalid symbol format · 404 symbol not supported · 409 already in watchlist.

### 2.8 `DELETE /api/v1/watchlists/items/{symbol}`

**204** no body. **404** if not in the watchlist.

## 3. Error Format — RFC 7807 Problem Details

All errors use `Content-Type: application/problem+json` (Spring `ProblemDetail`).

| Field | Type | Description |
|-------|------|-------------|
| `type` | URI | Stable error identifier, `https://pulsetrade.dev/problems/{code}` |
| `title` | string | Short human-readable summary |
| `status` | int | HTTP status |
| `detail` | string | Occurrence-specific explanation |
| `instance` | URI | Request path |
| `timestamp` | ISO-8601 | Extension |
| `requestId` | string | Extension, matches `X-Request-Id` |
| `errors` | array | Extension, validation only: `[{ "field", "message" }]` |

**400 — validation**
```json
{
  "type": "https://pulsetrade.dev/problems/validation-error",
  "title": "Validation failed",
  "status": 400,
  "detail": "Request parameters are invalid.",
  "instance": "/api/v1/stocks/AAPL/candles",
  "timestamp": "2026-11-26T07:36:10Z",
  "requestId": "b7f3c1e0-5d1a-4c1e-9a53-2a1d7c3e9f10",
  "errors": [
    { "field": "interval", "message": "must be one of 15m, 1H, 1D" },
    { "field": "limit", "message": "must be between 1 and 1000" }
  ]
}
```

**404 — not found**
```json
{
  "type": "https://pulsetrade.dev/problems/stock-not-found",
  "title": "Stock not found",
  "status": 404,
  "detail": "Symbol 'XYZ' is not supported.",
  "instance": "/api/v1/stocks/XYZ",
  "timestamp": "2026-11-26T07:36:10Z",
  "requestId": "0c2d..."
}
```

**409 — conflict**
```json
{
  "type": "https://pulsetrade.dev/problems/watchlist-duplicate",
  "title": "Symbol already in watchlist",
  "status": 409,
  "detail": "Symbol 'TSLA' is already in your watchlist.",
  "instance": "/api/v1/watchlists/items",
  "timestamp": "2026-11-26T07:36:10Z",
  "requestId": "91ab..."
}
```

**Catalogue**

| Status | `type` suffix | Cause |
|--------|---------------|-------|
| 400 | `validation-error` | Bad params/body, malformed JSON |
| 404 | `stock-not-found`, `watchlist-item-not-found` | Unknown resource |
| 405 | `method-not-allowed` | Wrong verb |
| 409 | `watchlist-duplicate` | Duplicate add |
| 500 | `internal-error` | Unhandled; no stack traces exposed |
| 503 | `quotes-unavailable` | Redis down / no tick yet |

## 4. WebSocket / STOMP Contract

**Endpoint:** `ws://localhost:8080/ws` (or `ws://localhost:3000/ws` via nginx)
**Protocol:** STOMP 1.2, heartbeat `10000,10000` ms. App prefix `/app`, broker prefix `/topic`. Server→client only in MVP; allowed origins from `PULSETRADE_CORS_ALLOWED_ORIGINS`.

| Destination | Direction | Rate | Payload |
|-------------|-----------|------|---------|
| `/topic/quotes/{symbol}` | server→client | every tick (0.5–1 s) | `Quote` |
| `/topic/market-overview` | server→client | ≤ 1 / s | `MarketOverview` |
| `/topic/candles/{symbol}/{interval}` | server→client | every tick | `CandleUpdate` |
| `/topic/depth/{symbol}` | server→client | every tick | `Depth` |
| `/app/ping` | client→server | on demand | `{}` → reply on `/user/queue/pong` (diagnostics) |

### 4.1 Connection Example (`@stomp/stompjs`)

```ts
const client = new Client({
  brokerURL: `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`,
  reconnectDelay: 2000,
  heartbeatIncoming: 10000,
  heartbeatOutgoing: 10000,
});
client.onConnect = () => {
  client.subscribe('/topic/market-overview', m => handleOverview(JSON.parse(m.body)));
  client.subscribe('/topic/quotes/AAPL',     m => handleQuote(JSON.parse(m.body)));
};
client.activate();
```

On (re)connect the client must re-fetch `GET /api/v1/quotes` to close any gap, then resume from the stream. Messages for a symbol with `seq` ≤ last seen are dropped.

### 4.2 `/topic/quotes/{symbol}` — `Quote`

Identical schema to REST §2.4.

| Field | Type | Notes |
|-------|------|-------|
| `symbol` | string | |
| `seq` | long | Monotonic per symbol; ordering/dedup |
| `timestamp` | ISO-8601 | Tick time |
| `price` | number | Last/mid price |
| `bid`, `ask` | number | `ask - bid` = `spread` |
| `bidSize`, `askSize` | int | Top-of-book sizes |
| `open`, `high`, `low` | number | Day values (high/low = Day High/Low metric) |
| `prevClose` | number | Basis for `change` |
| `change`, `changePercent` | number | vs `prevClose` |
| `volume` | long | Cumulative day volume |
| `marketCap` | long | `price × sharesOutstanding` |
| `currency` | string | |

### 4.3 `/topic/market-overview` — `MarketOverview`

```json
{
  "timestamp": "2026-11-26T07:35:22.000Z",
  "advancers": 4,
  "decliners": 3,
  "unchanged": 0,
  "quotes": [
    { "symbol": "AAPL",    "price": 225.74,  "change": 0.43,  "changePercent": 0.19,  "volume": 18420300 },
    { "symbol": "NVDA",    "price": 141.02,  "change": -0.88, "changePercent": -0.62, "volume": 91230000 },
    { "symbol": "2330.TW", "price": 1052,    "change": 12,    "changePercent": 1.15,  "volume": 24110000 }
  ]
}
```

### 4.4 `/topic/candles/{symbol}/{interval}` — `CandleUpdate`

The current, still-forming candle; `isClosed: true` is sent once on rollover.
```json
{
  "symbol": "AAPL",
  "interval": "15m",
  "time": 1764142500,
  "open": 225.31,
  "high": 225.90,
  "low": 225.20,
  "close": 225.74,
  "volume": 183200,
  "isClosed": false
}
```
Client: `candleSeries.update({time, open, high, low, close})`, `volumeSeries.update({time, value: volume, color})`.

### 4.5 `/topic/depth/{symbol}` — `Depth`

Same schema as REST §2.5.

### 4.6 Error / Lifecycle Behaviour

| Situation | Behaviour |
|-----------|-----------|
| Subscribe to unknown symbol | Subscription accepted, no messages (STOMP can't reject by topic cheaply); validated by interceptor → `ERROR` frame with `message: unknown-symbol` |
| Server restart | Socket closes; client reconnects (2 s), resubscribes, refetches snapshot |
| Slow consumer | Outbound channel buffer limits; oldest ticks dropped (latest-wins is safe for quotes) |

## 5. Configuration Contract (env vars)

| Variable | Default | Description |
|----------|---------|-------------|
| `SPRING_DATASOURCE_URL` | — | JDBC URL |
| `SPRING_DATA_REDIS_HOST` / `_PORT` | `localhost` / `6379` | Redis |
| `PULSETRADE_SIMULATOR_TICK_INTERVAL_MS` | `1000` | 500–1000 allowed |
| `PULSETRADE_CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | CSV |

## 6. Resolved Decisions

- **Q3:** watchlist mutation paths as in §2.
- **Q4:** depth is pushed on `/topic/depth/{symbol}`.

## 7. Sidecar VIP Quote Contract & RBAC Dynamic Routing

### 7.1 Redis Keys & Pub/Sub Channels

| Key / Channel | Type | TTL | Producer | Purpose |
|---------------|------|-----|----------|---------|
| `quote:{symbol}` | String (JSON) | 5m–24h | Java Backend | Public / simulated snapshot (`ROLE_GUEST` & fallback) |
| `channel:quotes:public` | Pub/Sub | — | Java Backend | Public / simulated live stream |
| `quote:vip:{symbol}` | String (JSON) | 60 s | Python Collector | Fubon Neo real-time snapshot (`ROLE_ADMIN` only) |
| `quote:vip:index` | Set | — | Python Collector | Active VIP symbol set |
| `channel:quotes:vip` | Pub/Sub | — | Python Collector | Fubon Neo real-time tick stream |
| `heartbeat:fubon_neo` | String (ISO-8601) | 5 s | Python Collector | Refreshed every 2s; expiration (> 5s) triggers automatic fallback |

### 7.2 Standardized VIP Quote JSON (`quote:vip:{symbol}` & `channel:quotes:vip`)

Same schema as `Quote` (§2.4) with `"source": "FUBON_NEO"`, `"stale": false`, and optional 5-level `"bids"` / `"asks"` depth arrays.

### 7.3 RBAC Routing & 5-Second Fallback

- **Auth:** `POST /api/v1/auth/login` returns a JWT carrying `ROLE_ADMIN`. Unauthenticated requests default to `ROLE_GUEST`.
- **REST (`GET /api/v1/quotes/{symbol}`):** `ROLE_GUEST` always reads `quote:{symbol}`. `ROLE_ADMIN` reads `quote:vip:{symbol}` when `heartbeat:fubon_neo` is alive, otherwise seamlessly falls back to `quote:{symbol}`.
- **STOMP WebSocket:** `CONNECT` carries `Authorization: Bearer <JWT>`. `/topic/quotes/vip/{symbol}` is restricted to `ROLE_ADMIN` (`ChannelInterceptor` rejects guests with `access-denied`). When `heartbeat:fubon_neo` is absent for > 5 seconds, `MarketDataRouter` transparently relays `channel:quotes:public` ticks to VIP subscribers without dropping the WebSocket connection.
- **Diagnostics:** `GET /api/v1/markets/feed-status` reports active role, active source (`FUBON_NEO` / `FALLBACK_PUBLIC` / `PUBLIC`), `fubonAlive`, and `lastHeartbeat`.
