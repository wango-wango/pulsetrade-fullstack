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
