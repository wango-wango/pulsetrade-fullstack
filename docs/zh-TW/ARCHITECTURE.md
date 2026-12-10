[English](../en/ARCHITECTURE.md) | 繁體中文

# PulseTrade — 架構規格

**狀態：** 待審閱草案（Phase 1） · **範圍：** MVP

## 1. 目的與範圍

PulseTrade 是一個即時股市儀表板。後端 worker 針對精選的標的清單模擬逐筆（tick-by-tick）報價，透過 Redis 快取與分發，並以 STOMP/WebSocket 串流至瀏覽器。歷史 OHLCV K 線與使用者自選股清單則持久化於 PostgreSQL。

**範圍內（MVP）：** 模擬報價引擎、K 線 REST API、即時自選股清單、K 線＋成交量圖表、模擬五檔（order book）與關鍵指標、自選股持久化（預設 demo 使用者）。
**範圍外（MVP）：** 真實行情供應商、下單執行、多租戶身分驗證（JWT 為選配延伸，見 ADR-006）、水平擴展壓測。

### 1.1 非功能需求

| ID | 需求 | 目標 |
|----|------|------|
| NFR-1 | Tick 到畫面的延遲（模擬器 → 渲染後 DOM），本機環境 | p95 < 250 ms |
| NFR-2 | 報價產生頻率 | 每檔標的每 500–1000 ms 一筆 tick（可設定） |
| NFR-3 | K 線 API 延遲（limit ≤ 1000） | p95 < 100 ms |
| NFR-4 | 高負載下的前端渲染頻率 | 每個 animation frame 至多一次 React commit（上限約 60/s） |
| NFR-5 | 啟動 | `docker compose up --build` 即可得到可運作的環境，無需手動步驟 |
| NFR-6 | 可攜性 | 映像檔可在 linux/arm64（Apple Silicon）與 linux/amd64 執行 |
| NFR-7 | 後端可擴展性 | 無狀態；可在負載平衡器後方執行多個實例 |

### 1.2 支援的標的

| 代號 | 名稱 | 類型 | 幣別 | 交易所 |
|------|------|------|------|--------|
| AAPL | Apple Inc. | STOCK | USD | NASDAQ |
| NVDA | NVIDIA Corp. | STOCK | USD | NASDAQ |
| TSLA | Tesla Inc. | STOCK | USD | NASDAQ |
| MSFT | Microsoft Corp. | STOCK | USD | NASDAQ |
| GOOGL | Alphabet Inc. | STOCK | USD | NASDAQ |
| 2330.TW | Taiwan Semiconductor Mfg.（台積電） | STOCK | TWD | TWSE |
| 0050.TW | Yuanta/P-shares Taiwan Top 50 ETF（元大台灣50） | ETF | TWD | TWSE |

## 2. 系統脈絡

```mermaid
flowchart LR
    User(["交易者 / 瀏覽器使用者"])
    PT["PulseTrade<br/>儀表板"]
    Sim[["模擬市場<br/>（內部 GBM 引擎）"]]
    User -- "HTTPS / WSS" --> PT
    Sim -. "合成 tick" .-> PT
```

*模擬器為系統內部元件；未來可在同一個 `QuoteSource` 介面後方，以轉接器（adapter）替換為真實行情來源（例如 Polygon、TWSE）。*

## 3. (a) 高階系統架構

```mermaid
flowchart TB
    subgraph Client["瀏覽器"]
        UI["React 19 + TS + Tailwind"]
        Store["Zustand store<br/>（rAF 批次 flush）"]
        Chart["lightweight-charts<br/>K 線 + 成交量"]
        UI --- Store
        UI --- Chart
    end

    subgraph Edge["frontend 容器（nginx）"]
        Static["靜態 SPA 資源"]
        Proxy["反向代理<br/>/api, /ws"]
    end

    subgraph Sidecar["collector（Python Sidecar）"]
        Fubon["fubon_bridge.py<br/>fubon-neo SDK（富邦新一代 API）"]
    end

    subgraph Backend["backend 容器（Spring Boot 3.4, Java 21）"]
        REST["REST controllers<br/>stocks, candles, watchlists, auth"]
        WS["STOMP WebSocket 端點<br/>/ws + RBAC 頻道授權"]
        Router["MarketDataRouter<br/>RBAC 路由 + 5s 心跳降級"]
        PublicFeed["公開／模擬報價引擎<br/>TWSE / TPEx / FinMind / Simulator"]
        Pub["RedisQuotePublisher"]
        Sub["RedisQuoteSubscriber<br/>訂閱 public & vip 頻道"]
        Svc["Services + Repos"]
        PublicFeed --> Pub
        Sub --> Router
        Router --> WS
        REST --> Svc
    end

    subgraph Data["資料層"]
        PG[("PostgreSQL 16<br/>stocks, candles,<br/>users, watchlists")]
        RD[("Redis 7<br/>quote:{symbol} & quote:vip:{symbol}<br/>channel:quotes:public / vip<br/>heartbeat:fubon_neo")]
    end

    UI -- "HTTP / JWT" --> Proxy
    UI -- "WebSocket / STOMP" --> Proxy
    Proxy --> REST
    Proxy --> WS
    Static --> UI
    Fubon -- "SET quote:vip:* + heartbeat<br/>PUBLISH channel:quotes:vip" --> RD
    Pub -- "SET quote:*<br/>PUBLISH channel:quotes:public" --> RD
    RD -- "SUBSCRIBE public & vip" --> Sub
    REST -- "GET quote:* / quote:vip:*" --> RD
    Svc --> PG
```

### 3.1 元件職責

| 元件 | 職責 |
|------|------|
| `QuoteSimulator` | 每個 tick 間隔以 GBM 推進各標的價格，推導 bid/ask、更新當日 OHLC／成交量，並送出 `QuoteTick`。 |
| `RedisQuotePublisher` | 寫入 `quote:{symbol}`（JSON，TTL 60s），並發布至 Pub/Sub channel `pulsetrade:quotes`。 |
| `RedisQuoteSubscriber` | 在每個後端實例上接收所有已發布的 tick，轉送至 STOMP topic `/topic/quotes/{symbol}`，以及經節流的 `/topic/market-overview`。 |
| `CandleSeeder` | 啟動時若 `candles` 為空，則產生擬真的 15m、1H、1D 歷史 OHLCV（冪等）。 |
| `CandleAggregator` | 將即時 tick 彙整進各週期尚在形成中的 K 線，並在 `/topic/candles/{symbol}/{interval}` 送出 `CandleUpdate`。 |
| `WatchlistService` | 針對使用者的多組自選股清單進行 CRUD。 |
| `fubon_bridge.py`（Sidecar） | 透過官方 `fubon-neo` Python SDK 訂閱富邦新一代 API 逐筆成交與五檔，轉為標準化 JSON（`source: "FUBON_NEO"`）寫入 `quote:vip:{symbol}`、發布至 `channel:quotes:vip`，並每 2 秒更新 `heartbeat:fubon_neo`（TTL 5 秒）。 |
| `MarketDataRouter` | 依使用者角色（`ROLE_GUEST` vs `ROLE_ADMIN`）與 `FUBON_NEO` 心跳狀態動態路由報價來源；超過 5 秒無心跳時自動無縫降級回公開／模擬報價源。 |
| 前端 `QuoteBuffer` | 在 React 之外以可變 map 累積收到的 tick；每個 animation frame 僅一次 flush 至 Zustand。 |

## 4.1 Sidecar 串接、RBAC 動態路由與自動降級流程

```mermaid
sequenceDiagram
    autonumber
    participant F as Python Fubon Collector<br/>(fubon-neo Sidecar)
    participant P as Public / Sim Engine<br/>(TWSE / TPEx / GBM)
    participant R as Redis 7
    participant Router as Java MarketDataRouter<br/>(RBAC + 5s Fallback)
    participant Guest as 訪客瀏覽器 (ROLE_GUEST)
    participant Admin as 本人瀏覽器 (ROLE_ADMIN)

    par 即時資料源寫入 Redis
        F->>R: SET quote:vip:{sym} + PUBLISH channel:quotes:vip
        F->>R: SET heartbeat:fubon_neo EX 5 (每 2s)
    and 公開／模擬資料源
        P->>R: SET quote:{sym} + PUBLISH channel:quotes:public
    end

    R-->>Router: 接收 public & vip 頻道訊息
    Router->>Guest: 僅轉送 channel:quotes:public -> /topic/quotes/{sym}

    alt heartbeat:fubon_neo 存活 (<= 5s)
        Router->>Admin: 優先轉送 channel:quotes:vip -> /topic/quotes/vip/{sym}<br/>(source=FUBON_NEO)
    else 超過 5 秒無心跳（離線／非交易時段）
        Router->>Admin: 自動降級轉送 channel:quotes:public -> /topic/quotes/vip/{sym}<br/>(fallback=true, source=CLOSE/CACHE/SIM)
    end
```

- **角色隔離（RBAC）：** 券商授權之即時行情僅允許 `ROLE_ADMIN`（本人登入取得 JWT）訂閱 `/topic/quotes/vip/**` 與讀取 `quote:vip:*`；未登入訪客（`ROLE_GUEST`）若嘗試訂閱 VIP topic，STOMP `ChannelInterceptor` 直接拒絕（`403`），確保符合券商個人使用條款並保護即時行情不外流。
- **自動降級（5 秒熔斷切換）：** `MarketDataRouter` 持續追蹤最後一次收到 `FUBON_NEO` 心跳或 VIP tick 的時間（同時檢查 Redis `heartbeat:fubon_neo`）。只要超過 **5 秒**未收到更新，系統不中斷 WebSocket 連線，直接改將公開／快取／模擬報價注入同一路由，並在 payload 標記 `source` 與 `stale`，確保非交易時段或 Sidecar 關閉時畫面依然完整。

## 4. (b) 即時報價資料流

```mermaid
sequenceDiagram
    autonumber
    participant Sch as Scheduler (@Scheduled)
    participant Sim as QuoteSimulator
    participant Agg as CandleAggregator
    participant R as Redis
    participant Sub as RedisQuoteSubscriber
    participant B as STOMP Broker
    participant WS as 瀏覽器 WebSocket
    participant Buf as QuoteBuffer (rAF)
    participant Z as Zustand Store
    participant UI as React UI / 圖表

    Sch->>Sim: tick() 每 500-1000 ms
    loop 每檔標的
        Sim->>Sim: GBM 步進、bid/ask、當日高低、成交量
        Sim->>Agg: apply(tick)
        Sim->>R: SET quote:{symbol} EX 60
        Sim->>R: PUBLISH pulsetrade:quotes {tick}
    end
    R-->>Sub: message(tick)
    Sub->>B: convertAndSend /topic/quotes/{symbol}
    Sub->>B: （節流 1/s）/topic/market-overview
    Agg->>B: /topic/candles/{symbol}/{interval}
    B-->>WS: STOMP MESSAGE frame
    WS->>Buf: enqueue(tick) [不更新 React state]
    Note over Buf: 每檔標的最新的 tick 會覆蓋前一筆
    Buf->>Z: requestAnimationFrame -> flush 批次（1 次 set()）
    Z->>UI: 以 selector 僅重新渲染有變動的列
    UI->>UI: 綠/紅閃爍，series.update(currentCandle)
```

**初始載入：** 瀏覽器先呼叫 `GET /api/v1/quotes`（由 Redis 提供）與 `GET /api/v1/stocks/{symbol}/candles`（PostgreSQL），再訂閱各 topic。REST 呼叫期間到達的增量資料會先緩衝，並依 `timestamp`／`seq` 進行對帳。

## 5. 部署視圖

```mermaid
flowchart LR
    subgraph Compose["docker compose 網路"]
        FE["frontend :3000→80"]
        BE["backend :8080"]
        PG[("postgres :5432")]
        RD[("redis :6379")]
    end
    FE --> BE
    BE -- "service_healthy" --> PG
    BE -- "service_healthy" --> RD
```

啟動順序以 `depends_on: condition: service_healthy` 強制確保：Postgres（`pg_isready`）與 Redis（`redis-cli ping`）→ backend（`/actuator/health`）→ frontend。

## 6. 橫切關注點

- **錯誤處理：** 透過 `@RestControllerAdvice` 回傳 RFC 7807 `application/problem+json`（見 API_SPEC §3）。
- **可觀測性：** Spring Actuator（`/actuator/health`、`/actuator/metrics`）、結構化日誌、每秒發布 tick 數的 counter，以及已連線 WebSocket session 數的 gauge。
- **設定：** 遵循 12-factor；所有設定皆可透過環境變數覆寫（見 docker-compose.yml）。
- **安全性（MVP）：** 預設 demo 使用者、CORS 白名單、輸入驗證（`@Validated`）、標的白名單、映像檔內不含機密。選配 JWT 見 ADR-006。
- **Schema 管理：** Flyway migration（`V1__init.sql`）— `ddl-auto=validate`。
- **時間：** 所有時間戳記皆為 UTC，序列化為 ISO-8601（`Instant`）；K 線另提供 epoch 秒數（`time`）供 lightweight-charts 使用。

## 7. 架構決策紀錄（ADR）

### 7.1 ADR 總覽

```mermaid
flowchart TD
    ADR1["ADR-001<br/>PostgreSQL + Redis<br/>（多元持久化）"]
    ADR2["ADR-002<br/>STOMP over WebSocket"]
    ADR3["ADR-003<br/>前端渲染批次處理<br/>（rAF + Zustand）"]
    ADR4["ADR-004<br/>Redis Pub/Sub 扇出"]
    ADR5["ADR-005<br/>模擬 GBM 行情"]
    ADR6["ADR-006<br/>先用 demo 使用者，JWT 為選配"]
    ADR1 --> ADR4
    ADR2 --> ADR4
    ADR2 --> ADR3
    ADR5 --> ADR4
```

### ADR-001：以 PostgreSQL 存放持久資料，Redis 存放熱資料

- **狀態：** 已採納
- **背景：** 系統同時存在兩種存取模式。(1) 關聯式、需持久、以範圍查詢：使用者、自選股清單、股票中繼資料、數百萬筆歷史 OHLCV 資料列。(2) 短暫、極熱、每秒覆寫：每檔標的的最新報價。
- **決策：** PostgreSQL 16 為系統的權威資料來源（system of record）。Redis 7 存放 `quote:{symbol}` 快照（TTL 60 s）並承載 Pub/Sub 流量。
- **理由：**
  - 若每筆 tick 都寫入 Postgres，每秒會增加約 7 次以上低價值寫入，並使 WAL／索引膨脹；因此僅持久化 K 線收盤資料。
  - Redis `GET` 為次毫秒等級，適合頁面載入時的快照讀取，以及提供模擬五檔資料。
  - Postgres 提供約束、複合索引、交易，以及用於 K 線與自選股的 `ON CONFLICT` upsert。
- **考慮過的替代方案：** TimescaleDB（非常適合 OHLCV，但需額外安裝 extension 並增加映像檔複雜度；因 schema 與 hypertable 相容，日後可能採用）；僅用 Postgres（較簡單，但不適合次秒級扇出）；記憶體內 `ConcurrentHashMap`（無法跨實例共用）。
- **影響：** 需維運兩套儲存系統；快取可重建且非權威（Redis flush 無害——模擬器會在一個 tick 內重新填入）。Redis 不可用時後端必須優雅降級（readiness 失敗，但 REST K 線仍可運作）。

### ADR-002：採用 STOMP over WebSocket（Spring），而非原生 WebSocket 或 SSE

- **狀態：** 已採納
- **背景：** 用戶端需要逐檔標的的訂閱，以及全市場的推播，並需處理重連與 heartbeat。
- **決策：** 使用 Spring 的 STOMP 支援，端點為 `/ws`，用戶端採用 `@stomp/stompjs`（優先使用原生 WebSocket，不使用 SockJS）。Destination：`/topic/quotes/{symbol}`、`/topic/market-overview`、`/topic/candles/{symbol}/{interval}`。
- **理由：**
  - 內建 pub/sub 語意：用戶端只訂閱畫面上顯示的標的，降低頻寬。
  - 標準的 framing、heartbeat 與 receipt；`@stomp/stompjs` 負責自動重連與重新訂閱。
  - 與 Spring 深度整合（`SimpMessagingTemplate`、security interceptor）。
  - 訊息 broker 可從記憶體內的 simple broker 換成外部 relay（RabbitMQ），而無需變更用戶端契約。
- **考慮過的替代方案：** 原生 WebSocket（需自行實作路由／訂閱）；SSE（單向、簡單，但不支援多工訂閱，且受 HTTP/1.1 連線數限制）；Socket.IO（非 Spring 原生）。
- **影響：** 相較原生 WS 有少許 framing 開銷；simple broker 為各實例獨立——這正是由 Redis Pub/Sub 為每個實例的 broker 供應資料的原因（ADR-004）。

### ADR-003：以 requestAnimationFrame 進行前端渲染批次處理

- **狀態：** 已採納
- **背景：** 7 檔標的 × 每秒 1–2 筆 tick 的量並不大，但設計必須能撐住數百檔標的或低於 100 ms 的 tick。每則訊息都呼叫 `setState` 會使每筆 tick 觸發一次 React commit，造成卡頓、掉幀與 CPU 浪費。
- **決策：** WebSocket handler 寫入位於 React 之外、可變的 `Map<symbol, Quote>`（last-write-wins）。單一 `requestAnimationFrame` 迴圈在資料有變動（dirty）時，每個 frame 僅以**一次** `set()` 將 map flush 至 Zustand。元件使用窄範圍的 selector（`useQuote(symbol)`）；圖表繞過 React，直接呼叫 `series.update()`。
- **理由：** 合併（coalescing）可將渲染次數限制在不超過螢幕更新率，不論輸入速率多高；中間的 tick 對顯示而言是多餘的，因為只有最新價格有意義。rAF 在背景分頁會自動暫停（節省電量）；恢復時緩衝區只會保有最新狀態。
- **考慮過的替代方案：** `setInterval` 節流（未對齊繪製時機，且在隱藏分頁仍會執行）；lodash throttle（效果類似，但多一個相依套件）；直接使用 `useSyncExternalStore`（可行，但會失去跨標的的批次處理）；僅在伺服器端節流（會降低所有用戶端的資料精細度）。
- **影響：** 顯示延遲最多增加約 16 ms（相對於 NFR-1 可忽略）。閃爍動畫依據 flush 期間計算的每列 `lastDirection`。K 線的成交量與 OHLC 累計仍以每個 frame 的最新 tick 運作；權威的 K 線由伺服器端計算，因此合併不會破壞歷史資料。

### ADR-004：以 Redis Pub/Sub 作為扇出骨幹

- **狀態：** 已採納
- **背景：** Spring 的 WebSocket broker 是各實例獨立的記憶體內元件。當後端實例多於 1 個時，不論用戶端連到哪個實例，都必須收到 tick。
- **決策：** 模擬器（採 leader election，或在任一實例上以冪等的逐標的狀態運行；MVP：單一實例）發布至 channel `pulsetrade:quotes`。每個實例皆訂閱，並轉送至本機的 STOMP broker。
- **影響：** 至多一次（at-most-once）投遞（對報價而言可接受——下一筆 tick 會取代前一筆）。Tick 帶有單調遞增的 `seq`，讓用戶端可丟棄亂序訊息。

### ADR-005：以 Geometric Brownian Motion 模擬行情資料

- **狀態：** 已採納
- **決策：** 價格步進 `S(t+Δt) = S(t)·exp((μ − σ²/2)Δt + σ√Δt·Z)`，`Z ~ N(0,1)`，每檔標的有各自的漂移 μ 與波動度 σ；bid/ask = mid ∓ 半價差（價差以各標的的 bps 設定，TWD 股票遵循 TWSE 升降單位）。五檔深度由 mid price 產生，掛單量呈指數衰減。提供固定種子的 RNG 選項以利重現測試。
- **理由：** 無需 API key、無速率限制、無授權問題，demo 結果可重現；MVP 不需要擬真的波動度群聚（volatility clustering）。

### ADR-006：現階段使用預設 demo 使用者，之後再導入 JWT

- **狀態：** 已更新（延伸至 ADR-007 RBAC 路由）
- **決策：** 未登入預設為 `ROLE_GUEST`（demo 使用者），保留完整看盤與自選股功能；導入輕量 JWT（`Authorization: Bearer`）後，本人登入取得 `ROLE_ADMIN` 即可解鎖元大即時行情頻道。
- **影響：** 訪客體驗零門檻；`users.password_hash` 與角色欄位無需破壞既有公開端點。

### ADR-007：以 Python Sidecar + Redis Pub/Sub 串接富邦新一代 API（Fubon Neo），搭配 RBAC 與 5 秒自動降級

- **狀態：** 已採納
- **背景：** 富邦新一代 API 官方提供 `fubon-neo` Python SDK，需透過個人電子憑證（`*.pfx`）與帳號登入，屬於券商個人授權之即時行情，不適合直接耦合進 Java Spring Boot 核心服務。
- **決策：**
  1. 在 `/collector` 建立獨立 Python Sidecar（`fubon_bridge.py`），使用 `fubon-neo` 連線富邦即時 WebSocket（`trades` / `books`），正規化 JSON（`source: "FUBON_NEO"`）並寫入 Redis（`quote:vip:{symbol}`、`channel:quotes:vip`、`heartbeat:fubon_neo`）。
  2. Java 後端新增 `MarketDataRouter`，以 RBAC 隔離 `ROLE_GUEST`（公開／模擬）與 `ROLE_ADMIN`（富邦 VIP），並以 5 秒心跳逾時自動降級回公開／模擬資料源。
  3. 透過 `.gitignore` 嚴格排除 `*.pfx`、`.env` 與本機機密檔案，避免憑證外洩。
- **理由：** 完全解耦作業系統與語言限制（macOS Python/.NET vs Linux Java）；Redis 作為中介層讓後端無需關心行情來源實作細節；5 秒自動降級確保週末、盤後或 Collector 離線時系統零故障。
- **影響：** 開發者於盤中需在本機啟動一個額外的 Python Sidecar 行程；後續若要部署至雲端，可選擇只跑公開模式（自動降級）或透過安全通道將本機 Sidecar 推流至遠端 Redis。

---

## 附錄：規格驅動開發與 AI 治理管線（Spec-Driven & AI Governance Pipeline）

為確保 Monorepo 跨層級（React 19 / Spring Boot 3 / Python Collector）在高度迭代下仍維持一致的工程品質與零機密外洩，本專案導入分層式 **AI Governance & Verification Pipeline**（同時相容 Antigravity `.agent/`、`.agents/` 與 GitHub `.github/` 規範）：

```mermaid
flowchart LR
    Spec["1. 人機共讀規格<br/>docs/specs/*.md"] --> Gate["2. 執行前工項確認<br/>general-rules.md"]
    Gate --> Rules["3. 按路徑載入架構規範<br/>frontend / backend-collector"]
    Rules --> Build["4. 自動編譯與測試迴圈<br/>auto-verify-build"]
    Build --> Verify["5. 規格比對驗收<br/>/verify-spec"]
    Verify --> Commit["6. 資安掃描與原子提交<br/>/git-commit"]
```

| 治理層級 | 設定路徑 | 核心職責與 Token 最佳化策略 |
| :--- | :--- | :--- |
| **全域開發總則（Always-On）** | `.agent/rules/general-rules.md`<br/>`.github/copilot-instructions.md` | 精簡控制在 60 行內；強制「改碼前先條列工項並等待人工確認」、資安紅線與驗證指令摘要。 |
| **分層架構規範（Path-Scoped）** | `.agent/rules/frontend-architecture.md`<br/>`.agent/rules/backend-collector-architecture.md`<br/>`.github/instructions/*.instructions.md` | 依檔案路徑（`frontend/src/**/*.{ts,tsx}`、`backend/src/**/*.java`、`collector/**/*.py`）按需載入，寫文件時不消耗 Context Token。 |
| **技能與自動驗證（Skills）** | `.agents/skills/auto-verify-build/`<br/>`.agents/skills/frontend-architecture/`<br/>`.agents/skills/git-commit-guard/` | 修改後自動執行 Prettier、Vitest、Vite Build、Maven Test、Python `compileall` 與 3 次修復熔斷上限。 |
| **規格驗收與安全提交（On-Demand）** | `docs/specs/00-template.md`<br/>`.agent/workflows/{verify-spec,git-commit}.md`<br/>`.github/prompts/*.prompt.md` | 平時 0 Token；呼叫 `/verify-spec` 比對 `git diff` 產出三段式驗收報告，呼叫 `/git-commit` 掃描憑證／日誌／個人庫存並產出 Conventional Commits 訊息。 |
