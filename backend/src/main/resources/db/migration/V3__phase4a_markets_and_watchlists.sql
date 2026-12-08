-- V3__phase4a_markets_and_watchlists.sql

-- 1. Extend stocks table with market column, INDEX type, and relaxed constraints
ALTER TABLE stocks ADD COLUMN IF NOT EXISTS market VARCHAR(16) NOT NULL DEFAULT 'US';

ALTER TABLE stocks DROP CONSTRAINT IF EXISTS ck_stocks_type;
ALTER TABLE stocks ADD CONSTRAINT ck_stocks_type CHECK (type IN ('STOCK', 'ETF', 'INDEX'));

ALTER TABLE stocks DROP CONSTRAINT IF EXISTS stocks_shares_outstanding_check;
ALTER TABLE stocks ADD CONSTRAINT ck_stocks_shares_outstanding CHECK (shares_outstanding >= 0);

ALTER TABLE stocks DROP CONSTRAINT IF EXISTS stocks_base_price_check;
ALTER TABLE stocks ADD CONSTRAINT ck_stocks_base_price CHECK (base_price >= 0);

CREATE INDEX IF NOT EXISTS idx_stocks_market ON stocks (market);

-- 2. Tag existing seeded stocks with their market
UPDATE stocks SET market = 'TWSE' WHERE symbol IN ('2330.TW', '0050.TW');
UPDATE stocks SET market = 'US'   WHERE symbol IN ('AAPL', 'NVDA', 'TSLA', 'MSFT', 'GOOGL');

-- 3. Seed key TW, US, and International indices
INSERT INTO stocks (symbol, name, type, exchange, currency, shares_outstanding, base_price, price_scale, market) VALUES
 ('^TWII',   '加權指數',       'INDEX', 'TWSE',   'TWD', 0, 22000.00, 2, 'INDEX'),
 ('^TWOII',  '櫃買指數',       'INDEX', 'TPEX',   'TWD', 0,   250.00, 2, 'INDEX'),
 ('^TWELEC', '電子類指數',     'INDEX', 'TWSE',   'TWD', 0,  1200.00, 2, 'INDEX'),
 ('^TWFIN',  '金融保險指數',   'INDEX', 'TWSE',   'TWD', 0,  2000.00, 2, 'INDEX'),
 ('SPX',     'S&P 500',        'INDEX', 'NYSE',   'USD', 0,  5800.00, 2, 'INDEX'),
 ('IXIC',    'NASDAQ 綜合',    'INDEX', 'NASDAQ', 'USD', 0, 18500.00, 2, 'INDEX'),
 ('DJI',     '道瓊工業',       'INDEX', 'NYSE',   'USD', 0, 43000.00, 2, 'INDEX'),
 ('SOX',     '費城半導體',     'INDEX', 'NASDAQ', 'USD', 0,  5000.00, 2, 'INDEX'),
 ('N225',    '日經 225',       'INDEX', 'TSE',    'JPY', 0, 38500.00, 2, 'INDEX'),
 ('HSI',     '香港恆生',       'INDEX', 'HKEX',   'HKD', 0, 20000.00, 2, 'INDEX'),
 ('KS11',    '韓國 KOSPI',     'INDEX', 'KRX',    'KRW', 0,  2500.00, 2, 'INDEX'),
 ('GDAXI',   '德國 DAX',       'INDEX', 'XETRA',  'EUR', 0, 19500.00, 2, 'INDEX')
ON CONFLICT (symbol) DO NOTHING;

-- 4. Seed 2 extra watchlists for demo user (keep 00000000-0000-0000-0000-0000000000a1 intact and empty)
INSERT INTO watchlists (id, user_id, name) VALUES
 ('00000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-000000000001', '自選股清單 2'),
 ('00000000-0000-0000-0000-0000000000a3', '00000000-0000-0000-0000-000000000001', '自選股清單 3')
ON CONFLICT DO NOTHING;

-- 5. Provider rate-limit quota tracking table
CREATE TABLE IF NOT EXISTS provider_quota (
    provider     VARCHAR(32) PRIMARY KEY,
    window_start TIMESTAMPTZ NOT NULL,
    used         INT         NOT NULL DEFAULT 0
);
