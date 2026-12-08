[English](../en/DB_SCHEMA.md) | 繁體中文

# PulseTrade — 資料庫 Schema（PostgreSQL 16）

Migration 由 Flyway 管理（`backend/src/main/resources/db/migration`）。Hibernate 以 `ddl-auto=validate` 執行。

## 1. ER 圖

```mermaid
erDiagram
    USERS ||--o{ WATCHLISTS : owns
    WATCHLISTS ||--o{ WATCHLIST_ITEMS : contains
    STOCKS ||--o{ WATCHLIST_ITEMS : "referenced by"
    STOCKS ||--o{ CANDLES : has

    USERS {
        uuid id PK
        varchar username UK
        varchar email UK
        varchar password_hash "可為 null（JWT 階段）"
        timestamptz created_at
    }
    WATCHLISTS {
        uuid id PK
        uuid user_id FK
        varchar name
        timestamptz created_at
    }
    WATCHLIST_ITEMS {
        uuid watchlist_id PK,FK
        varchar symbol PK,FK
        int position
        timestamptz added_at
    }
    STOCKS {
        varchar symbol PK
        varchar name
        varchar type "STOCK 或 ETF"
        varchar exchange
        varchar currency
        bigint shares_outstanding
        numeric base_price
        smallint price_scale
        timestamptz created_at
    }
    CANDLES {
        bigint id PK
        varchar symbol FK
        varchar timeframe "15m, 1H, 1D"
        timestamptz ts "K 線開盤時間（UTC）"
        numeric open
        numeric high
        numeric low
        numeric close
        bigint volume
    }
```

## 2. DDL

```sql
-- V1__init.sql
CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- gen_random_uuid()

CREATE TABLE users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    username      VARCHAR(50)  NOT NULL,
    email         VARCHAR(255) NOT NULL,
    password_hash VARCHAR(255),
    created_at    TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_users_username UNIQUE (username),
    CONSTRAINT uq_users_email    UNIQUE (email)
);

CREATE TABLE stocks (
    symbol             VARCHAR(16)   PRIMARY KEY,
    name               VARCHAR(120)  NOT NULL,
    type               VARCHAR(10)   NOT NULL,
    exchange           VARCHAR(16)   NOT NULL,
    currency           CHAR(3)       NOT NULL,
    shares_outstanding BIGINT        NOT NULL CHECK (shares_outstanding > 0),
    base_price         NUMERIC(18,4) NOT NULL CHECK (base_price > 0),
    price_scale        SMALLINT      NOT NULL DEFAULT 2,
    created_at         TIMESTAMPTZ   NOT NULL DEFAULT now(),
    CONSTRAINT ck_stocks_type CHECK (type IN ('STOCK', 'ETF'))
);

CREATE TABLE watchlists (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID         NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name       VARCHAR(80)  NOT NULL DEFAULT 'Default',
    created_at TIMESTAMPTZ  NOT NULL DEFAULT now(),
    CONSTRAINT uq_watchlists_user_name UNIQUE (user_id, name)
);

CREATE TABLE watchlist_items (
    watchlist_id UUID        NOT NULL REFERENCES watchlists(id) ON DELETE CASCADE,
    symbol       VARCHAR(16) NOT NULL REFERENCES stocks(symbol) ON DELETE CASCADE,
    position     INT         NOT NULL DEFAULT 0,
    added_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (watchlist_id, symbol)
);

CREATE TABLE candles (
    id       BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    symbol   VARCHAR(16)   NOT NULL REFERENCES stocks(symbol) ON DELETE CASCADE,
    timeframe VARCHAR(4)   NOT NULL,
    ts       TIMESTAMPTZ   NOT NULL,
    open     NUMERIC(18,4) NOT NULL,
    high     NUMERIC(18,4) NOT NULL,
    low      NUMERIC(18,4) NOT NULL,
    close    NUMERIC(18,4) NOT NULL,
    volume   BIGINT        NOT NULL CHECK (volume >= 0),
    CONSTRAINT ck_candles_timeframe CHECK (timeframe IN ('15m', '1H', '1D')),
    CONSTRAINT ck_candles_ohlc CHECK (
        high >= GREATEST(open, close, low) AND low <= LEAST(open, close, high)
    ),
    CONSTRAINT uq_candles_symbol_timeframe_ts UNIQUE (symbol, timeframe, ts)
);

-- Serves: WHERE symbol=? AND timeframe=? ORDER BY ts DESC LIMIT n
-- via backward scan of uq_candles_symbol_timeframe_ts (no separate DESC index).

CREATE INDEX idx_watchlist_items_symbol ON watchlist_items (symbol);
CREATE INDEX idx_watchlists_user_id     ON watchlists (user_id);
```

> **決策（Q1）：** 欄位命名為 `timeframe`，以避開保留字 `interval`；REST API 仍以 `interval` 參數對外提供。

### 2.1 種子資料（可重複執行）

```sql
-- V2__seed_reference_data.sql
INSERT INTO users (id, username, email)
VALUES ('00000000-0000-0000-0000-000000000001', 'demo', 'demo@pulsetrade.dev')
ON CONFLICT DO NOTHING;

INSERT INTO watchlists (id, user_id, name)
VALUES ('00000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-000000000001', 'Default')
ON CONFLICT DO NOTHING;

INSERT INTO stocks (symbol, name, type, exchange, currency, shares_outstanding, base_price, price_scale) VALUES
 ('AAPL',    'Apple Inc.',                         'STOCK','NASDAQ','USD',15300000000, 225.00, 2),
 ('NVDA',    'NVIDIA Corp.',                       'STOCK','NASDAQ','USD',24400000000, 140.00, 2),
 ('TSLA',    'Tesla Inc.',                         'STOCK','NASDAQ','USD', 3200000000, 340.00, 2),
 ('MSFT',    'Microsoft Corp.',                    'STOCK','NASDAQ','USD', 7430000000, 430.00, 2),
 ('GOOGL',   'Alphabet Inc.',                      'STOCK','NASDAQ','USD',12100000000, 175.00, 2),
 ('2330.TW', 'Taiwan Semiconductor Mfg.',          'STOCK','TWSE',  'TWD',25930000000,1050.00, 0),
 ('0050.TW', 'Yuanta/P-shares Taiwan Top 50 ETF',  'ETF',  'TWSE',  'TWD', 1400000000, 190.00, 2)
ON CONFLICT (symbol) DO NOTHING;
```

歷史 K 線**不**放在 SQL 中：若某個 symbol／interval 的 `candles` 為空，Java 的 `CandleSeeder` 會在啟動時產生（GBM，以 `base_price` 為錨點，終點為「現在」）。

## 3. K 線種子資料量

| 週期 | 每檔標的 K 線數 | 涵蓋期間 | 資料列 × 7 檔標的 |
|------|-----------------|----------|-------------------|
| 1D | 500 | 約 2 年的交易日（平日） | 3,500 |
| 1H | 1,000 | 約 6 個月的交易時段小時數 | 7,000 |
| 15m | 2,000 | 約 3 個月的交易時段 15 分鐘數 | 14,000 |

總計約 24.5k 列：透過 JDBC 批次寫入（`reWriteBatchedInserts=true`）可在 < 2 秒內完成種子。

## 4. 索引策略

| 索引 | 欄位 | 用途 |
|------|------|------|
| `uq_candles_symbol_timeframe_ts`（unique） | `(symbol, timeframe, ts)` | 確保每個時間格僅有一根 K 線；透過 `INSERT … ON CONFLICT (symbol, timeframe, ts) DO UPDATE` 讓種子與即時 K 線持久化具冪等性。 |
| `idx_watchlist_items_symbol` | `(symbol)` | 反向查詢（誰在關注 X）；提升 FK cascade 效能。 |
| `idx_watchlists_user_id` | `(user_id)` | 列出使用者的自選股清單；FK cascade。 |
| PK `(watchlist_id, symbol)` | 複合 | 防止重複 → 衝突時 POST 回傳 409。 |

**為什麼欄位順序很重要：** 建立在 `(symbol, timeframe, ts)` 上的 B-tree，可用於任何限制左側前綴（left prefix）的查詢。`WHERE symbol=? AND timeframe=? ORDER BY ts DESC LIMIT 100` 只需走訪 100 筆索引項目；若把順序改成 `(ts, symbol, interval)`，則必須掃描整段時間範圍。

> **決策（Q2）：** 不另建 DESC 索引；PostgreSQL 會反向掃描 unique B-tree，避免寫入放大（write amplification）。

**驗證計畫（Phase 2）：** K 線查詢的 `EXPLAIN (ANALYZE, BUFFERS)` 必須顯示在複合索引上使用 `Index Scan`（或 `Index Scan Backward`），且沒有 `Sort`。

## 5. 資料生命週期與擴展備註

- **寫入：** 歷史 K 線僅種子一次；當時間桶（bucket）滾動時，`CandleAggregator` 會 upsert *已收盤* 的 K 線（約 7 檔標的 × 3 個週期，量極小）。進行中的 K 線存在記憶體內，並透過 WebSocket 推送。
- **分區（未來）：** 依 `ts` 對 `candles` 做 range partition（按月），或遷移至以 `ts` 分區、並以 `symbol` 為空間維度的 TimescaleDB hypertable。
- **保留策略（未來）：** 透過 detach partition 移除超過 1 年的 15m K 線。
- **金額型別：** `NUMERIC(18,4)` 可避免浮點數誤差累積；Java 端對應為 `BigDecimal`。模擬器內部以 `double` 運算，並在邊界處依 `price_scale` 四捨五入。

## 6. Redis 資料模型（非關聯式）

| Key / Channel | 型別 | TTL | 內容 |
|---------------|------|-----|------|
| `quote:{symbol}` | String（JSON） | 60 s | 最新的 `Quote` 快照（見 API_SPEC §4.2） |
| `pulsetrade:quotes` | Pub/Sub channel | — | 每筆 tick，JSON 同上 |
| `quote:index` | Set | 無 | 活躍標的（供 `GET /api/v1/quotes` 使用） |

## 7. 已定案決策

- **Q1：** `candles.interval` 更名為 `timeframe`。
- **Q2：** 移除多餘的 DESC 索引。
