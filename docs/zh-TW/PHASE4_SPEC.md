# Phase 4 規格書：籌碼 K 線風格看盤 App（真實資料）

狀態：待審閱。審閱通過前不寫任何實作程式碼。

## 1. 目標與範圍

把 PulseTrade 從 7 檔模擬股票，升級成參考「籌碼 K 線」的真實資料看盤 App。

| # | 功能 | 對應截圖 |
|---|------|---------|
| F1 | 真實行情：台股全市場（上市、上櫃）、ETF | 自選股、個股即時 |
| F2 | 大盤：台灣指數、美股行情、國際股市 | 大盤頁 |
| F3 | 庫存股：多筆交易紀錄，計算今日損益、累積損益、股票市值、獲利/虧損檔數 | 庫存股頁 |
| F4 | 多組自選股清單（清單 1、2、3），可編輯 | 自選股頁 |
| F5 | 個股法人籌碼：外資、投信、自營商每日買賣超 | 個股「法人」分頁 |
| F6 | 個股大戶：集保大戶持股比例（週資料） | 個股「大戶」分頁 |
| F7 | 每日外資買賣超結算（全市場合計 + 個股排行） | 籌碼日報 |
| F8 | 每日「台股總結算報告」（台股收盤後）與「美股總結算報告」（台灣早上） | 無 |

## 2. 資料來源驗證結果

2026-11-30 實測，以下來源都有回傳資料。

| 資料 | 來源與端點 | 更新時間 | 備註 |
|------|-----------|----------|------|
| **台股歷史日 K（上市＋上櫃）** | **FinMind** `https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockPrice&data_id=2330&start_date=YYYY-MM-DD` | 盤後 | 主力來源，一次請求可取多年資料，不需逐月。實測上市（2330）與上櫃（6488）皆回傳。欄位：`date, stock_id, Trading_Volume, Trading_money, open, max, min, close, spread, Trading_turnover` |
| **個股三大法人買賣超（上市＋上櫃）** | **FinMind** `dataset=TaiwanStockInstitutionalInvestorsBuySell` | 約 16:00 後 | 主力來源。每列為 `{date, stock_id, name, buy, sell}`，`name` 為 `Foreign_Investor`、`Foreign_Dealer_Self`、`Investment_Trust`、`Dealer_self`、`Dealer_Hedging`。外資 = 前兩者合計，自營商 = 後兩者合計，淨買賣超 = buy − sell |
| 台股盤後全市場行情（上市） | `https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL` | 盤後 | 官方 OpenAPI，免 key。一次一個請求涵蓋全上市，用於收盤快照與 fallback |
| **台股盤後全市場行情（上櫃）** | `https://www.tpex.org.tw/openapi/v1/tpex_mainboard_quotes` | 盤後 | 已實測。欄位：`SecuritiesCompanyCode, CompanyName, Close, Change, Open, High, Low, TradingShares, LatestBidPrice, LatesAskPrice`（注意官方欄位名稱 `LatesAskPrice` 有拼字錯誤，DTO 需照原樣映射）。日期為民國格式 `1151130` |
| 台股盤中即時（上市＋上櫃） | `https://mis.twse.com.tw/stock/api/getStockInfo.jsp?ex_ch=tse_2330.tw\|otc_6488.tw\|tse_t00.tw\|otc_o00.tw` | 盤中，約 5 秒延遲 | 非官方介面。**上市前綴 `tse_`、上櫃前綴 `otc_`**，兩者皆已實測。含五檔（`a`、`b`）。限制：每次最多 50 檔、間隔 5 秒以上 |
| 台灣各指數收盤（上市） | `https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?type=IND` | 盤後 | 含加權、電子、金融保險等 |
| **櫃買指數** | `https://www.tpex.org.tw/openapi/v1/tpex_index` | 盤後 | 已實測。欄位：`Date, Open, High, Low, Close, Change`。日期格式為西元 `20261102` |
| 三大法人買賣超（上市，補充與交叉驗證） | `https://www.twse.com.tw/rwd/zh/fund/T86?date=YYYYMMDD&selectType=ALLBUT0999` | 約 16:00 後 | 單位：股。用來和 FinMind 交叉驗證 |
| **三大法人買賣超（上櫃，補充與交叉驗證）** | `https://www.tpex.org.tw/openapi/v1/tpex_3insti_daily_trading` | 約 16:00 後 | 已實測。欄位名稱是長英文（如 `Foreign Investors include Mainland Area Investors (Foreign Dealers excluded)-Difference`），DTO 用 `@JsonProperty` 映射。部分欄位名稱開頭有空白，需 trim |
| 三大法人買賣超（全市場合計） | TWSE `BFI82U`、TPEx 對應合計 | 約 16:00 後 | 外資合計買賣超金額，用於 F7。上市上櫃分開存，報告中合併顯示 |
| 集保股權分散表 | `https://opendata.tdcc.com.tw/getOD.ashx?id=1-5` | 每週 | 持股分級 1–17，用來算大戶比例 |
| 美股、國際指數、個股 | Twelve Data（`/time_series`、`/quote`），需免費 API key | 即時或延遲 | 已選。免費額度有限，需快取並限速 |

### 已知限制

1. 大戶資料每週更新，沒有每日或盤中資料。截圖中「大戶控盤」的盤中累積買超是券商專屬計算，無免費公開來源。本專案用「集保每週大戶比例變化」加「法人每日買賣超」近似，介面會標註資料頻率。
2. 三大法人資料要等收盤後約 16:00 才有，所以「每日外資買賣超」是盤後結算，不是盤中。
3. TWSE mis 即時介面不是正式 API，可能變動或限流。後端要做快取、退避重試，失敗時退回上一筆快照。
4. Twelve Data 免費方案每分鐘與每日請求數有限，美股盤中只能輪詢少數標的。需你申請 key，放在 `.env` 的 `TWELVE_DATA_API_KEY`。
5. 外部資料僅供參考，不構成投資建議，報告和介面都要加免責聲明。

## 3. 大戶定義

集保股權分散表分 17 級。預設定義：持股 400 張（400,000 股）以上，也就是第 12 級以上，為「大戶」。大戶比例 = 該級距以上股數合計 ÷ 集保庫存數。門檻可設定，預設值在 `application.yml`。

## 4. 後端設計

新增模組，沿用現有 Spring Boot 與 Redis Pub/Sub 架構。

| 模組 | 說明 |
|------|------|
| `MarketDataProvider`（介面） | 依能力拆成多個實作：`FinMindProvider`（台股歷史日 K、法人，上市＋上櫃）、`TwseMisProvider`（盤中即時，`tse_`／`otc_`）、`TwseOpenApiProvider`（上市盤後全市場、指數）、`TpexOpenApiProvider`（上櫃盤後行情 `tpex_mainboard_quotes`、櫃買指數、上櫃法人）、`TdccProvider`、`TwelveDataProvider`。取代舊的 `QuoteSimulator`，模擬器保留為 `simulator` profile 用於離線展示 |
| `FinMindClient` | 呼叫 FinMind v4。有 `FINMIND_API_TOKEN` 時以 `Authorization: Bearer` 帶入，沒有時走未登入額度；兩種模式都要能運作。內建 token bucket 限流（有 token 預設每小時 550 次，保留餘裕；未登入預設每小時 250 次，可設定），超額時排隊或回傳快取，不丟錯給使用者。HTTP 402 或額度回應視為額度用盡，進入冷卻 |
| `MarketRouter` | 依代號判斷上市或上櫃（由 `stocks.market` 欄位：`TWSE`、`TPEX`），決定 mis 前綴與 provider |
| `QuoteFallbackChain` | 報價取得順序與降級，見 4.3 |
| `QuotePoller` | 盤中依市場開盤時間輪詢，結果寫入 Redis `quote:{symbol}` 並 publish，下游 STOMP 推播機制不變 |
| `HistoryBackfillJob` | 啟動時與每日收盤後。優先用 FinMind 一次抓整段日 K 寫入 `candles`（`1D`）；每次只抓缺的區間；15m、1H 在台股沒有免費歷史來源，改由盤中輪詢的即時資料自行聚合，並在介面標註「僅涵蓋開始執行後的資料」 |
| `InstitutionalSyncJob` | 收盤後（台灣時間 16:30 起重試）。主力：FinMind 法人資料；交叉驗證：T86、TPEx `tpex_3insti_daily_trading`。兩邊淨買賣超差異超過 1% 時記錄警告並以官方資料為準，寫入 `institutional_flows` |
| `TdccSyncJob` | 每週五晚上抓集保資料，寫入 `holder_distribution` |
| `PositionService` | 交易紀錄、持股、損益計算 |
| `ReportService` | 組裝資料並呼叫 Gemini API 產生報告，寫入 `daily_reports` |
| `ReportScheduler` | 台股報告於 `InstitutionalSyncJob` 法人同步完成後自動觸發，並設台北時間 17:00 補跑排程且檢查當日 `institutional_flows` 與 `market_institutional_summary` 資料完整性（理由：三大法人資料約 16:00 後陸續公布、`InstitutionalSyncJob` 自 16:30 起重試，若於 16:30 固定產報易與同步產生競態條件導致報告缺法人數據）；美股報告於台北時間 08:00 產生 |

### 4.0 FinMind 額度策略

- 免費額度為每小時 600 次，所有同步任務共用一個限流器。
- 全市場約 1,800 檔，若逐檔回填不可行。因此回填分層：先回填「自選股、庫存股、指數成分重點股」，其他股票在使用者第一次打開個股頁時才懶載入（lazy load）並快取 24 小時。
- 日常增量更新（每日新增一天）改用「盤後全市場」來源：上市用 `STOCK_DAY_ALL`，上櫃用 `tpex_mainboard_quotes`，各只需一個請求，不消耗 FinMind 額度。
- FinMind 只負責「歷史回填」與「個股法人明細」。
- 所有 FinMind 回應寫入 PostgreSQL 後才對外提供，API 請求不會直接穿透到 FinMind。

### 4.3 盤中報價容錯與降級（Fallback）

目標：前端永遠不顯示空值，並標示資料新鮮度。

```mermaid
flowchart TD
    A["QuotePoller 輪詢"] --> B{"交易時段?<br/>09:00-13:30 台北時間"}
    B -- "是" --> C["mis 抓取<br/>tse_ / otc_"]
    B -- "否" --> F
    C --> D{"成功且有成交價?"}
    D -- "是" --> E["寫入 Redis<br/>source=LIVE"]
    D -- "否 (逾時/限流/空值)" --> G["指數退避重試<br/>最多 3 次"]
    G --> H{"仍失敗?"}
    H -- "否" --> E
    H -- "是" --> I["讀取 Redis 上一筆<br/>source=CACHE"]
    I --> J{"快取存在?"}
    J -- "是" --> K["回傳並標示 stale"]
    J -- "否" --> F["使用當日收盤快照<br/>STOCK_DAY_ALL 或 tpex_mainboard_quotes<br/>source=CLOSE"]
    F --> L{"當日資料已有?"}
    L -- "是" --> M["回傳"]
    L -- "否" --> N["使用資料庫最近一根日 K 收盤價<br/>source=DB"]
```

規則：

1. **非交易時段**（含週末、國定假日）不打 mis，直接使用收盤快照，避免無謂請求與被擋風險。
2. mis 空價處理：試撮階段或無成交時 `z` 欄位為 `-`，此時用 `pz` 或昨收 `y`，並標為 `source=REF`，不得回傳 null。
3. **熔斷**：連續 5 次失敗後暫停 mis 60 秒，期間全部走快取，並以指數退避延長（上限 5 分鐘）。
4. **請求節流**：每次最多 50 檔、最短間隔 5 秒，只輪詢「前端有人訂閱的股票」與指數，不輪詢全市場。
5. **User-Agent 與 Cookie**：mis 需先取得 session cookie，請求帶瀏覽器 User-Agent 並重用連線。
6. 所有報價 payload 新增欄位：`source`（`LIVE`、`CACHE`、`CLOSE`、`REF`、`DB`）與 `stale`（布林）。前端對非 `LIVE` 顯示小標籤與資料時間。
7. 收盤快照在每日 14:00 之後抓取一次寫入 Redis，另在啟動時若 Redis 為空就立刻補抓，確保冷啟動也有資料。

### 4.1 損益計算規則（台股）

- 手續費：成交金額 × 0.1425%，可設折扣（預設 6 折），最低 20 元。
- 證交稅：賣出時 成交金額 × 0.3%（ETF 為 0.1%）。
- 持股採移動平均成本。
- 未實現損益 = 現價 × 股數 − 成本 − 預估賣出手續費與稅。
- 已實現損益 = 賣出金額 − 賣出費稅 − 對應買入成本。
- 今日損益 = (現價 − 參考價) × 持有股數；當日買賣的部分另外處理。
- 報酬率 = 損益 ÷ 成本。
- 支援整股與零股。

### 4.2 報告產生流程

```mermaid
sequenceDiagram
    autonumber
    participant S as ReportScheduler
    participant D as 資料庫與 Redis
    participant G as Gemini API
    participant P as daily_reports
    S->>D: 取當日指數、漲跌家數、成交量
    S->>D: 取外資、投信、自營商買賣超與個股排行
    S->>D: 取使用者庫存與損益
    S->>G: 傳入結構化 JSON 與提示詞
    G-->>S: 繁體中文報告（Markdown）
    S->>P: 存檔（日期、市場、內容、使用資料快照）
```

- 提示詞只提供查到的數字，並要求不得自行編造數據；每份報告保存當時的資料快照，方便稽核。
- Gemini 呼叫失敗時，退回規則模板產生「純數據版」報告，保證每天都有內容。
- 台股報告內容：加權、櫃買、電子指數漲跌；成交量；外資、投信、自營商買賣超；買超、賣超前 10 名；與美股、期貨的對照；對使用者庫存的影響。
- 美股報告內容：S&P 500、NASDAQ、道瓊、費半收盤；重點個股；對隔天台股的可能影響。

## 5. 資料庫變更

新增 Flyway migration（`V3`、`V4`…）。

```sql
CREATE TABLE trades (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    symbol     VARCHAR(16) NOT NULL,
    side       VARCHAR(4) NOT NULL CHECK (side IN ('BUY','SELL')),
    quantity   BIGINT NOT NULL CHECK (quantity > 0),        -- 股數
    price      NUMERIC(18,4) NOT NULL CHECK (price > 0),
    fee        NUMERIC(18,4) NOT NULL DEFAULT 0,
    tax        NUMERIC(18,4) NOT NULL DEFAULT 0,
    traded_at  TIMESTAMPTZ NOT NULL,
    note       VARCHAR(255)
);
CREATE INDEX idx_trades_user_symbol_time ON trades (user_id, symbol, traded_at);

CREATE TABLE institutional_flows (
    trade_date   DATE NOT NULL,
    symbol       VARCHAR(16) NOT NULL,
    foreign_net  BIGINT NOT NULL,   -- 外資買賣超股數
    trust_net    BIGINT NOT NULL,   -- 投信
    dealer_net   BIGINT NOT NULL,   -- 自營商
    PRIMARY KEY (symbol, trade_date)
);
CREATE INDEX idx_inst_date ON institutional_flows (trade_date);

CREATE TABLE market_institutional_summary (
    trade_date         DATE NOT NULL,
    market             VARCHAR(8) NOT NULL CHECK (market IN ('TWSE','TPEX')),
    foreign_net_amount BIGINT NOT NULL,   -- 元
    trust_net_amount   BIGINT NOT NULL,
    dealer_net_amount  BIGINT NOT NULL,
    PRIMARY KEY (trade_date, market)
);

CREATE TABLE holder_distribution (
    data_date  DATE NOT NULL,
    symbol     VARCHAR(16) NOT NULL,
    level      SMALLINT NOT NULL,
    holders    BIGINT NOT NULL,
    shares     BIGINT NOT NULL,
    ratio      NUMERIC(8,4) NOT NULL,
    PRIMARY KEY (symbol, data_date, level)
);

CREATE TABLE daily_reports (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    report_date DATE NOT NULL,
    market      VARCHAR(2) NOT NULL CHECK (market IN ('TW','US')),
    content_md  TEXT NOT NULL,
    data_snapshot JSONB NOT NULL,
    generated_by VARCHAR(16) NOT NULL,   -- GEMINI 或 TEMPLATE
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (report_date, market)
);
```

另外需要調整：

- `stocks` 擴充為全市場上市櫃清單，由 TWSE `STOCK_DAY_ALL` 與 TPEx `tpex_mainboard_quotes` 同步，`stocks.market` 欄位值統一為 `TWSE`（上市）、`TPEX`（上櫃）、`US`、`INDEX`。
- `watchlists` 已支援多清單，開放 API 建立、改名、刪除清單。
- 現有 `candles` 改由真實歷史資料回填：台股（上市＋上櫃）用 **FinMind `TaiwanStockPrice`**，美股用 Twelve Data。**不再逐月呼叫 TWSE `STOCK_DAY`。** 模擬資料不再寫入。
- `institutional_flows` 增加 `source` 欄位（`FINMIND`、`TWSE`、`TPEX`）與 `market` 欄位（`TWSE`、`TPEX`），主鍵維持 `(symbol, trade_date)`。
- 新增 `provider_quota`（`provider`、`window_start`、`used`）記錄 FinMind 與 Twelve Data 的用量，重啟後仍能延續限流狀態。

## 6. 新增 API（摘要）

| 方法 | 路徑 | 說明 |
|------|------|------|
| GET | `/api/v1/markets/overview` | 台灣、美股、國際指數即時概況 |
| GET | `/api/v1/markets/{region}/indices` | region 為 `tw`、`us`、`intl` |
| GET/POST/PUT/DELETE | `/api/v1/watchlists`、`/api/v1/watchlists/{id}` | 多清單管理 |
| GET/POST/DELETE | `/api/v1/trades` | 交易紀錄 |
| GET | `/api/v1/portfolio` | 持股、今日損益、累積損益、市值、獲利/虧損檔數、損益占比 |
| GET | `/api/v1/stocks/{symbol}/institutional?days=30` | 個股法人每日買賣超 |
| GET | `/api/v1/stocks/{symbol}/holders?weeks=26` | 大戶持股比例週走勢 |
| GET | `/api/v1/institutional/daily?date=` | 全市場外資、投信、自營商結算與前 10 名排行 |
| GET | `/api/v1/reports?market=TW&date=` | 取得每日報告；`/reports/latest?market=` 取最新 |
| POST | `/api/v1/reports/generate?market=` | 手動重新產生 |

錯誤格式沿用 RFC 7807。WebSocket 新增 `/topic/indices`（指數推播）。

## 7. 前端設計

底部導覽，仿截圖：庫存股、自選股、選股（暫不實作）、大盤、報告。

- **庫存股**：今日損益、累積損益、股票市值、獲利與虧損檔數、損益占比圓餅圖、持股列表，新增交易表單。
- **自選股**：清單 1、2、3 分頁，欄位為股價、漲跌幅、即時迷你走勢，並顯示台灣風格紅漲綠跌。
- **大盤**：台灣指數、美股行情、國際股市三個分頁，指數走勢與成分概況。
- **個股頁**：即時、K 線、法人、大戶、新聞（先不做）分頁。K 線沿用 lightweight-charts，加上法人買賣超柱狀副圖。
- **報告頁**：台股、美股報告列表與內文閱讀。
- 色彩改為台灣習慣：紅漲、綠跌（可在設定切換）。

## 8. 實作階段（審閱通過後）

| 階段 | 內容 | 驗收 |
|------|------|------|
| 4A | 真實行情 provider（FinMind、TWSE、TPEx、mis）、全市場股票清單（上市＋上櫃）、指數、報價降級鏈、前端大盤與自選股 | 開盤時段看到真實價格，與 TWSE/TPEx 官網一致；斷網或非交易時段不出現空值；上櫃股（如 6488）與興櫃測試股行為已驗證；FinMind 有/無 token 都能運作 |
| 4B | 交易紀錄與損益、庫存股頁 | 手算案例的測試全過 |
| 4C | 法人、集保同步任務，個股法人與大戶頁，每日外資結算 | 與 TWSE 官網同日資料比對相符 |
| 4D | Gemini 報告、排程與報告頁 | 每日兩份報告自動產生，失敗時有模板後備 |

## 9. 風險與待確認

- 非官方介面（TWSE mis、Twelve Data 免費額度）可能被限流，需要快取層。
- 環境變數都放 `.env`，不寫進程式碼或映像：`TWELVE_DATA_API_KEY`、`GEMINI_API_KEY`、`FINMIND_API_TOKEN`（選填，沒有時走未登入額度）。`.env` 必須在 `.gitignore`，並提供不含金鑰的 `.env.example`。
- FinMind 的法人欄位是依投資人類別分列（外資、投信、自營商自行買賣、自營商避險），外資和自營商的合併規則見第 2 節，需有單元測試保證和 TWSE T86 的合計一致。
- TPEx OpenAPI 欄位名稱較長且有拼字錯誤與前導空白，DTO 映射要容錯，欄位缺失時寫警告但不讓整批同步失敗。
- 興櫃股票不在 `tpex_mainboard_quotes`（上櫃主板）範圍內。FinMind 與 mis 是否涵蓋興櫃尚未實測，4A 驗收時會一併測試，若不支援會在介面標註。
- 目前仍是單一 demo 使用者。若要部署給多人，需先做登入（JWT）。
- 交易紀錄損益只依你輸入的資料計算，不連券商帳戶。
- 這是看盤與紀錄工具，不提供下單，報告不構成投資建議。
