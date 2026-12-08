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
