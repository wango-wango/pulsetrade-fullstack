[English](../en/API_SPEC.md) | 繁體中文

# PulseTrade — API 規格

**Base URL：** `http://localhost:8080`（直連）或 `http://localhost:3000`（經 nginx 代理）
**REST 前綴：** `/api/v1` · **WebSocket 端點：** `/ws`（STOMP 1.2）
**Content type：** `application/json`（錯誤：`application/problem+json`） · **時間戳記：** ISO-8601 UTC

## 1. 慣例

- **身分驗證（MVP）：** 無；所有請求皆以種子使用者 `demo` 身分執行。未來：`Authorization: Bearer <JWT>`。
- **價格：** JSON 數字（十進位），依該標的的 `priceScale` 四捨五入。
- **週期（Intervals）：** `15m`、`1H`、`1D`。
- **代號（Symbols）：** 輸入不分大小寫，回傳一律大寫。須符合 `^[A-Z0-9]{1,6}(\.[A-Z]{2})?$` 且存在於 `stocks`。
- **關聯追蹤：** 每個回應皆帶有 `X-Request-Id`。

## 2. REST 端點

| Method | Path | 說明 | 成功 |
|--------|------|------|------|
| GET | `/api/v1/stocks` | 列出支援的股票／ETF | 200 |
| GET | `/api/v1/stocks/{symbol}` | 股票中繼資料 | 200 |
| GET | `/api/v1/stocks/{symbol}/candles` | 歷史 OHLCV | 200 |
| GET | `/api/v1/quotes` | 所有標的的最新快照（Redis） | 200 |
| GET | `/api/v1/quotes/{symbol}` | 最新快照（Redis） | 200 |
| GET | `/api/v1/stocks/{symbol}/depth` | 模擬五檔快照 | 200 |
| GET | `/api/v1/watchlists` | 取得使用者的自選股清單 | 200 |
| POST | `/api/v1/watchlists/items` | 將標的加入預設自選股清單 | 201 |
| DELETE | `/api/v1/watchlists/items/{symbol}` | 移除標的 | 204 |
| GET | `/actuator/health` | Liveness/readiness | 200 |

> **決策（Q3）：** 變更操作置於子資源 `/api/v1/watchlists/items`。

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

與上述相同的物件，僅單筆。若代號未知則回傳 **404**。

### 2.3 `GET /api/v1/stocks/{symbol}/candles`

| 參數 | 型別 | 預設值 | 限制 |
|------|------|--------|------|
| `interval` | enum | `1D` | `15m` \| `1H` \| `1D` |
| `limit` | int | `100` | 1–1000 |
| `to` | ISO-8601 | 現在 | 選填；回傳 `ts < to` 的 K 線（向前分頁） |

K 線以**遞增**時間順序回傳（可直接供 lightweight-charts 使用）；查詢會先選取最新的 `limit` 筆資料（`ORDER BY ts DESC LIMIT n`），再反轉順序。

**請求：** `GET /api/v1/stocks/AAPL/candles?interval=1D&limit=3`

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
`time` = UTC epoch **秒數**（lightweight-charts 的 `UTCTimestamp`）。

### 2.4 `GET /api/v1/quotes` 與 `/api/v1/quotes/{symbol}`

**200（單筆）** — `Quote` 物件（與 WebSocket payload 相同，見 §4.2）：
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
`GET /api/v1/quotes` 回傳 `{ "quotes": [Quote, ...], "asOf": "<ISO>" }`。若模擬器尚未產生第一筆 tick，則回傳 **503**（`Retry-After: 1`）。

### 2.5 `GET /api/v1/stocks/{symbol}/depth`

模擬 Level-2 委託簿，每側 10 檔，由目前的 mid price 推導。
```json
{
  "symbol": "AAPL",
  "timestamp": "2026-11-26T07:35:21.482Z",
  "bids": [ { "price": 225.73, "size": 400 }, { "price": 225.72, "size": 620 } ],
  "asks": [ { "price": 225.75, "size": 300 }, { "price": 225.76, "size": 540 } ]
}
```
（此處陣列已截短；實際回應每側各有 10 檔。）深度資料也會推送至 `/topic/depth/{symbol}`（§4.4）。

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

**請求**
```json
{ "symbol": "TSLA" }
```
**201**（`Location: /api/v1/watchlists/items/TSLA`）
```json
{ "symbol": "TSLA", "position": 2, "addedAt": "2026-11-26T07:36:02Z" }
```
**錯誤：** 400 代號格式無效 · 404 不支援的代號 · 409 已在自選股清單中。

### 2.8 `DELETE /api/v1/watchlists/items/{symbol}`

**204** 無內容。若不在自選股清單中則回傳 **404**。

## 3. 錯誤格式 — RFC 7807 Problem Details

所有錯誤皆使用 `Content-Type: application/problem+json`（Spring `ProblemDetail`）。

| 欄位 | 型別 | 說明 |
|------|------|------|
| `type` | URI | 穩定的錯誤識別碼，`https://pulsetrade.dev/problems/{code}` |
| `title` | string | 簡短、人類可讀的摘要 |
| `status` | int | HTTP 狀態碼 |
| `detail` | string | 針對該次錯誤的說明 |
| `instance` | URI | 請求路徑 |
| `timestamp` | ISO-8601 | 擴充欄位 |
| `requestId` | string | 擴充欄位，與 `X-Request-Id` 一致 |
| `errors` | array | 擴充欄位，僅限驗證錯誤：`[{ "field", "message" }]` |

**400 — 驗證錯誤**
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

**404 — 找不到資源**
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

**409 — 衝突**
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

**錯誤目錄**

| 狀態 | `type` 後綴 | 原因 |
|------|-------------|------|
| 400 | `validation-error` | 參數／body 錯誤、JSON 格式不正確 |
| 404 | `stock-not-found`、`watchlist-item-not-found` | 資源不存在 |
| 405 | `method-not-allowed` | HTTP method 錯誤 |
| 409 | `watchlist-duplicate` | 重複加入 |
| 500 | `internal-error` | 未處理的錯誤；不暴露 stack trace |
| 503 | `quotes-unavailable` | Redis 當機／尚無 tick |

## 4. WebSocket / STOMP 契約

**端點：** `ws://localhost:8080/ws`（或經 nginx 的 `ws://localhost:3000/ws`）
**協定：** STOMP 1.2，heartbeat `10000,10000` ms。App 前綴 `/app`，broker 前綴 `/topic`。MVP 僅支援伺服器→用戶端；允許的 origin 來自 `PULSETRADE_CORS_ALLOWED_ORIGINS`。

| Destination | 方向 | 頻率 | Payload |
|-------------|------|------|---------|
| `/topic/quotes/{symbol}` | server→client | 每筆 tick（0.5–1 s） | `Quote` |
| `/topic/market-overview` | server→client | ≤ 1 / s | `MarketOverview` |
| `/topic/candles/{symbol}/{interval}` | server→client | 每筆 tick | `CandleUpdate` |
| `/topic/depth/{symbol}` | server→client | 每筆 tick | `Depth` |
| `/app/ping` | client→server | 視需要 | `{}` → 回覆於 `/user/queue/pong`（診斷用） |

### 4.1 連線範例（`@stomp/stompjs`）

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

（重新）連線時，用戶端必須重新取得 `GET /api/v1/quotes` 以彌補資料缺口，再接續串流。某標的 `seq` ≤ 已見最後值的訊息會被丟棄。

### 4.2 `/topic/quotes/{symbol}` — `Quote`

Schema 與 REST §2.4 相同。

| 欄位 | 型別 | 備註 |
|------|------|------|
| `symbol` | string | |
| `seq` | long | 每檔標的單調遞增；用於排序／去重 |
| `timestamp` | ISO-8601 | Tick 時間 |
| `price` | number | 最新價／中間價 |
| `bid`, `ask` | number | `ask - bid` = `spread` |
| `bidSize`, `askSize` | int | 最佳一檔的掛單量 |
| `open`, `high`, `low` | number | 當日數值（high/low = 當日最高／最低指標） |
| `prevClose` | number | `change` 的基準 |
| `change`, `changePercent` | number | 相對於 `prevClose` |
| `volume` | long | 當日累計成交量 |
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

目前仍在形成中的 K 線；換根時會送出一次 `isClosed: true`。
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
用戶端：`candleSeries.update({time, open, high, low, close})`、`volumeSeries.update({time, value: volume, color})`。

### 4.5 `/topic/depth/{symbol}` — `Depth`

Schema 與 REST §2.5 相同。

### 4.6 錯誤／生命週期行為

| 情境 | 行為 |
|------|------|
| 訂閱未知的標的 | 訂閱會被接受但不會有訊息（STOMP 無法低成本地依 topic 拒絕）；由 interceptor 驗證 → 回傳 `ERROR` frame，`message: unknown-symbol` |
| 伺服器重啟 | Socket 關閉；用戶端於 2 秒後重連、重新訂閱並重新取得快照 |
| 慢速消費者 | 受 outbound channel 緩衝上限限制；最舊的 tick 會被丟棄（對報價而言 latest-wins 是安全的） |

## 5. 設定契約（環境變數）

| 變數 | 預設值 | 說明 |
|------|--------|------|
| `SPRING_DATASOURCE_URL` | — | JDBC URL |
| `SPRING_DATA_REDIS_HOST` / `_PORT` | `localhost` / `6379` | Redis |
| `PULSETRADE_SIMULATOR_TICK_INTERVAL_MS` | `1000` | 允許 500–1000 |
| `PULSETRADE_CORS_ALLOWED_ORIGINS` | `http://localhost:5173` | 以逗號分隔（CSV） |

## 6. 已定案決策

- **Q3：** 自選股變更操作的路徑如 §2 所述。
- **Q4：** 深度資料推送至 `/topic/depth/{symbol}`。

## 7. Sidecar VIP 行情契約與 RBAC 動態路由

為整合富邦新一代 API（`fubon-neo` Python Sidecar），Redis 內部契約與 WebSocket RBAC 規格如下：

### 7.1 Redis Key 與 Pub/Sub 頻道

| Key / Channel | 類型 | TTL | 寫入端 | 說明 |
|---------------|------|-----|--------|------|
| `quote:{symbol}` | String (JSON) | 5m–24h | Java 後端 | 公開／模擬最新快照（`ROLE_GUEST` 與降級用） |
| `channel:quotes:public` | Pub/Sub | — | Java 後端 | 公開／模擬即時推播頻道（取代原單一頻道或並行） |
| `quote:vip:{symbol}` | String (JSON) | 60 s | Python Collector | 富邦新一代即時快照（僅 `ROLE_ADMIN` 可讀） |
| `quote:vip:index` | Set | — | Python Collector | 目前活躍之 VIP 標的集合 |
| `channel:quotes:vip` | Pub/Sub | — | Python Collector | 富邦新一代即時 tick 頻道 |
| `heartbeat:fubon_neo` | String (ISO-8601) | 5 s | Python Collector | 每 2 秒刷新一次；逾時即視為 Sidecar 離線並觸發降級 |

### 7.2 標準化 VIP 報價 JSON（`quote:vip:{symbol}` & `channel:quotes:vip`）

```json
{
  "symbol": "2330.TW",
  "seq": 4012,
  "timestamp": "2026-12-02T01:15:03.120Z",
  "price": 2285.0,
  "bid": 2280.0,
  "ask": 2285.0,
  "spread": 5.0,
  "bidSize": 145,
  "askSize": 92,
  "open": 2270.0,
  "high": 2295.0,
  "low": 2265.0,
  "prevClose": 2280.0,
  "change": 5.0,
  "changePercent": 0.22,
  "volume": 28412000,
  "marketCap": 0,
  "currency": "TWD",
  "source": "FUBON_NEO",
  "stale": false,
  "bids": [
    { "price": 2280.0, "size": 145 },
    { "price": 2275.0, "size": 310 }
  ],
  "asks": [
    { "price": 2285.0, "size": 92 },
    { "price": 2290.0, "size": 215 }
  ]
}
```

### 7.3 RBAC 身分驗證與動態路由規則

- **登入端點（提案）：** `POST /api/v1/auth/login`（`{ "username", "password" }`）→ 回傳 `{ "token": "<JWT>", "role": "ROLE_ADMIN" }`。
- **REST 報價路由（`GET /api/v1/quotes/{symbol}`）：**
  - `ROLE_GUEST`（未帶 JWT）：永遠讀取 `quote:{symbol}`（公開／模擬）。
  - `ROLE_ADMIN`（有效 JWT）：若 `heartbeat:fubon_neo` 存在且 `quote:vip:{symbol}` 存在，回傳富邦新一代即時報價（`source: "FUBON_NEO"`）；否則自動降級回傳 `quote:{symbol}`。
- **STOMP WebSocket 路由：**
  - `CONNECT` frame 攜帶 `Authorization: Bearer <JWT>` 標頭完成身分解析。
  - `/topic/quotes/{symbol}`：所有角色可訂閱，接收 `channel:quotes:public`。
  - `/topic/quotes/vip/{symbol}`：僅限 `ROLE_ADMIN` 訂閱（`ROLE_GUEST` 訂閱時由 `ChannelInterceptor` 拒絕並回傳 `ERROR` frame `access-denied`）。當 `heartbeat:fubon_neo` 存活時推送富邦即時 tick；若超過 **5 秒**無心跳，`MarketDataRouter` 自動改將 `channel:quotes:public` 訊息轉送至此 topic，前端無需重新訂閱即可無縫降級。
- **狀態診斷端點：** `GET /api/v1/markets/feed-status` → 回傳 `{ "role": "ROLE_ADMIN", "activeSource": "FUBON_NEO", "fubonAlive": true, "lastHeartbeat": "2026-12-04T01:15:02Z" }`。
