-- V4__phase4bd_trades_and_reports.sql

-- Phase 4B: Trades table for portfolio P&L tracking
CREATE TABLE IF NOT EXISTS trades (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    symbol     VARCHAR(16) NOT NULL,
    side       VARCHAR(4) NOT NULL CHECK (side IN ('BUY', 'SELL')),
    quantity   BIGINT NOT NULL CHECK (quantity > 0),
    price      NUMERIC(18,4) NOT NULL CHECK (price > 0),
    fee        NUMERIC(18,4) NOT NULL DEFAULT 0,
    tax        NUMERIC(18,4) NOT NULL DEFAULT 0,
    traded_at  TIMESTAMPTZ NOT NULL,
    note       VARCHAR(255)
);

CREATE INDEX IF NOT EXISTS idx_trades_user_symbol_time ON trades (user_id, symbol, traded_at);

-- Phase 4D: Daily TW/US summary reports
CREATE TABLE IF NOT EXISTS daily_reports (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    report_date   DATE NOT NULL,
    market        VARCHAR(2) NOT NULL CHECK (market IN ('TW', 'US')),
    content_md    TEXT NOT NULL,
    data_snapshot JSONB NOT NULL,
    generated_by  VARCHAR(16) NOT NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (report_date, market)
);
