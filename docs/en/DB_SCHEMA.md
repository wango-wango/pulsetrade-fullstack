[繁體中文](../zh-TW/DB_SCHEMA.md) | English

# PulseTrade — Database Schema (PostgreSQL 16)

Migrations are managed by Flyway (`backend/src/main/resources/db/migration`). Hibernate runs with `ddl-auto=validate`.

## 1. ER Diagram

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
        varchar password_hash "nullable (JWT phase)"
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
        varchar type "STOCK or ETF"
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
        timestamptz ts "candle open time (UTC)"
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

> **Decision (Q1):** the column is named `timeframe` to avoid the reserved word `interval`; the REST API still exposes it as the `interval` parameter.

### 2.1 Seed Data (repeatable)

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

Historical candles are **not** in SQL: the Java `CandleSeeder` generates them at startup (GBM, anchored to `base_price`, ending at "now") if `candles` is empty for a symbol/interval.

## 3. Candle Seeding Volume

| Interval | Bars per symbol | Span | Rows × 7 symbols |
|----------|-----------------|------|------------------|
| 1D | 500 | ~2 years of trading days (weekdays) | 3,500 |
| 1H | 1,000 | ~6 months of session hours | 7,000 |
| 15m | 2,000 | ~3 months of session quarter-hours | 14,000 |

Total ≈ 24.5k rows: seeds in < 2 s via JDBC batch inserts (`reWriteBatchedInserts=true`).

## 4. Indexing Strategy

| Index | Columns | Purpose |
|-------|---------|---------|
| `uq_candles_symbol_timeframe_ts` (unique) | `(symbol, timeframe, ts)` | Enforces one candle per slot; makes seeding and live-candle persistence idempotent via `INSERT … ON CONFLICT (symbol, timeframe, ts) DO UPDATE`. |
| `idx_watchlist_items_symbol` | `(symbol)` | Reverse lookup (who watches X); FK cascade performance. |
| `idx_watchlists_user_id` | `(user_id)` | List a user's watchlists; FK cascade. |
| PK `(watchlist_id, symbol)` | composite | Prevents duplicates → POST returns 409 on conflict. |

**Why column order matters:** a B-tree on `(symbol, timeframe, ts)` can be used for any query that constrains a left prefix. `WHERE symbol=? AND timeframe=? ORDER BY ts DESC LIMIT 100` walks 100 index entries; reversing the order to `(ts, symbol, interval)` would force scanning the entire time range.

> **Decision (Q2):** no separate DESC index; PostgreSQL scans the unique B-tree backward, avoiding write amplification.

**Verification plan (Phase 2):** `EXPLAIN (ANALYZE, BUFFERS)` of the candle query must show `Index Scan` (or `Index Scan Backward`) on the composite index with no `Sort`.

## 5. Data Lifecycle & Scaling Notes

- **Writes:** historical candles are seeded once; the `CandleAggregator` upserts the *closed* candle when a bucket rolls over (≈ 7 symbols × 3 intervals, tiny volume). The in-progress candle lives in memory and is pushed via WebSocket.
- **Partitioning (future):** range-partition `candles` by `ts` (monthly) or migrate to TimescaleDB hypertable partitioned on `ts` with `symbol` space dimension.
- **Retention (future):** drop 15m candles older than 1 year via partition detach.
- **Money types:** `NUMERIC(18,4)` avoids floating-point drift; Java maps to `BigDecimal`. Simulator math uses `double` internally and rounds to `price_scale` at the edge.

## 6. Redis Data Model (non-relational)

| Key / Channel | Type | TTL | Content |
|---------------|------|-----|---------|
| `quote:{symbol}` | String (JSON) | 60 s | Latest `Quote` snapshot (see API_SPEC §4.2) |
| `pulsetrade:quotes` | Pub/Sub channel | — | Each tick, same JSON as above |
| `quote:index` | Set | none | Active symbols (used by `GET /api/v1/quotes`) |

## 7. Resolved Decisions

- **Q1:** `candles.interval` renamed to `timeframe`.
- **Q2:** redundant DESC index dropped.
