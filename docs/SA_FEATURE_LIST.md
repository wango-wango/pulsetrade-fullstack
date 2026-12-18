# PulseTrade 系統分析功能清單（SA Feature Specification List）

> 對應版本：`release`（基於 `develop` `c1668c7`，涵蓋 Phase 1–4A、4B 完成項目與 4C/4D 選配項目）

## 1. 系統模組總覽

| 模組編號 | 業務模組 | 狀態 | 核心目標 |
|---|---|---|---|
| **M1** | 身分驗證與 RBAC 權限隔離 | ✅ 已完成 | JWT 登入（`ROLE_ADMIN` / `ROLE_GUEST`）、VIP 富邦即時源切換與私人庫存 401 隔離 |
| **M2** | 全市場標的與盤後同步（4A-1） | ✅ 已完成 | 同步 TWSE 上市＋TPEx 上櫃全市場清單（`TWSE`/`TPEX`/`US`/`INDEX`），容錯與冪等寫入 |
| **M3** | 即時行情引擎與降級鏈（4A-2） | ✅ 已完成 | TWSE MIS 盤中報價、`QuoteCache`（Redis TTL）、`QuoteFallbackChain`（`LIVE→CACHE→CLOSE→DB`）與降級 WARN 日誌 |
| **M4** | 大盤指數與期貨總覽（4A-3 + 改版） | ✅ 已完成 | 台灣指數 3 欄主卡（加權／櫃買／台指電子盤）、焦點快報、電子／金融／台指期貨／富台指清單、美股／國際頁與 `stale` 橫幅 |
| **M5** | 自選股多清單看盤（4A-3） | ✅ 已完成 | 多清單 CRUD、即時報價紅上綠下（`▲`/`▼`）、SVG 迷你走勢、`source`/`stale` 與降級快取橫幅 |
| **M6** | 國際財經新聞與 AI 產業流向 | ✅ 已完成 | 多來源 RSS 彙整、Gemini AI 每日焦點與產品流向主題（無金鑰時自動降級規則模板） |
| **M7** | 個股即時看盤與技術／基本／籌碼頁 | ✅ 已完成 | Lightweight Charts K 線、五檔報價、逐筆明細、rAF 批次渲染、主力動能與財報估值頁 |
| **M8** | 庫存損益與持股健檢（4B） | ✅ 已完成 | 持股交易 CRUD、時間序超賣阻擋、除息參考價處理、淨／帳面損益切換、手動 MIS 即時更新、6 卡健檢分析 |
| **M9** | 法人與集保大戶排程同步（4C） | ⏳ 選配 | 收盤後自動同步三大法人買賣超與每週集保股權分散表 |
| **M10** | Gemini 每日盤後結算排程報告（4D） | ⏳ 選配 | 台股法人同步後（或 17:00）與美股 08:00 自動產出 Markdown 結算報告並保存快照 |

---

## 2. 功能明細規格矩陣

### M1. 身分驗證與行情路由（Auth & VIP Feed）
| 功能項目 | API 端點 | 前端元件／路由 | 資料表／快取 | 說明與容錯規則 |
|---|---|---|---|---|
| 管理員登入／登出 | `POST /api/v1/auth/login` | `AdminLoginModal.tsx`、`useAuthStore.ts` | `users` | 簽發 HS256 JWT，前端透過 Axios `apiInterceptors` 自動注入 `Authorization: Bearer` |
| 行情源與 VIP 狀態 | `GET /api/v1/markets/feed-status` | `TopBar.tsx` | Redis `fubon:heartbeat` | 每 5 秒偵測富邦 Python Sidecar 心跳，離線自動降級為公開行情並於介面標示 |

### M2 & M3. 全市場同步、行情 Provider 與降級鏈（Phase 4A-1 / 4A-2）
| 功能項目 | 核心類別 | 資料來源 | 容錯與降級策略 |
|---|---|---|---|
| 上市全市場同步 | `TwseOpenApiProvider`、`MarketSyncService` | TWSE `STOCK_DAY_ALL` | 批次冪等 upsert（`market = TWSE`）；單筆欄位缺失記 WARN 不中斷整批 |
| 上櫃全市場同步 | `TpexOpenApiProvider`、`MarketSyncService` | TPEx `tpex_mainboard_quotes` | 照原樣映射 `LatesAskPrice`、欄位前導空白 trim、民國日期轉西元（`market = TPEX`） |
| 盤中即時報價 | `TwseMisProvider` | TWSE MIS (`tse_` / `otc_`) | `z='-'` 時以 `pz`／`y` 呈現並標 `source=REF`；逾時／空回應不拋例外；連續失敗 5 次熔斷 60s（指數退避上限 5 分鐘） |
| 多層報價降級鏈 | `QuoteFallbackChain`、`QuoteCache` | MIS → Redis → DB Candle → BasePrice | 每次降級皆記錄 WARN log；寫入 Redis 附帶 TTL，永遠不回傳空值並正確標示 `source` 與 `stale` |
| 盤後／手動 MIS 校正 | `MarketSyncService.refreshLatestTwQuotes` | TWSE MIS | 冷啟動、14:15 盤後同步與手動 `?refresh=true` 強制補抓庫存＋自選股當日最新價，避免 `STOCK_DAY_ALL` 尚未換日導致價格落後一天 |

### M4. 大盤指數與期貨總覽（Phase 4A-3 + Taiwan Layout）
| 功能項目 | API 端點 | 前端元件／路由 | 資料來源 | 說明 |
|---|---|---|---|---|
| 台灣指數 3 欄主卡 | `GET /api/v1/markets/overview` | `views/market/MarketOverviewPage.tsx`（`/markets`） | TWSE `MI_INDEX`、TPEx `tpex_index`、`TaifexProvider` | 顯示 `加權指數`、`櫃買指數`、`台指電子盤（TXF-N）`，紅上綠下＋`▲`/`▼`、點擊切換上方走勢圖 |
| 焦點快報條 | `GET /api/v1/markets/news` | `MarketOverviewPage.tsx` | `MarketNewsService` | 顯示最新 `headline`，點擊跳轉「最新消息」分頁 |
| 指數與期貨清單 | `GET /api/v1/markets/overview` | `MarketOverviewPage.tsx` | TWSE `MI_INDEX`（含 `電子工業類指數`）、`TaifexProvider` | 依序呈現 `電子指數`、`金融保險`、`台指期貨（TXF）`、`新加坡富台期指`（無免費源時標示 `暫無即時源`） |
| 美股與國際股市分頁 | `GET /api/v1/markets/overview` | `MarketOverviewPage.tsx` | Twelve Data / DB Fallback | `stale` 或 `CACHE`/`DB` 狀態自動顯示降級提示橫幅（`role="status"`）與資料時間 |

### M5. 自選股多清單（Phase 4A-3）
| 功能項目 | API 端點 | 前端元件／路由 | 資料表／快取 | 說明 |
|---|---|---|---|---|
| 多組清單管理 | `GET/POST/PUT/DELETE /api/v1/watchlists` | `views/portfolio/Watchlist.tsx`（`/watchlist`） | `watchlists`、`watchlist_items` | 支援多清單分頁、防抖搜尋、新增／移除標的 |
| 即時報價與迷你走勢 | `GET /api/v1/quotes`、STOMP `/topic/quotes` | `Watchlist.tsx`（`MiniSparkline`） | Redis `quote:{symbol}` | 每列顯示紅上綠下＋`▲`/`▼`、SVG 迷你走勢、`source`/`stale` 標籤，降級時顯示快取橫幅 |

### M8. 庫存損益與健檢分析（Phase 4B）
| 功能項目 | API 端點 | 前端元件／路由 | 資料表 | 說明與驗證規則 |
|---|---|---|---|---|
| 持股交易 CRUD | `GET/POST/PUT/DELETE /api/v1/trades` | `views/portfolio/PortfolioPage.tsx`（`/portfolio`） | `trades` | 嚴格綁定登入帳號（未登入回 HTTP 401）；支援整股與零股 |
| 超賣阻擋機制 | `PositionService`（Create / Update / Delete） | `PortfolioPage.tsx` | `trades` | 後端重放時間序檢查新增賣出、編輯交易與刪除買進，超賣回 HTTP 400 與繁中提示；前端新增賣出亦即時擋下 |
| 損益與除息參考價 | `GET /api/v1/portfolio?refresh=` | `PortfolioPage.tsx` | `trades` + Redis | 移動平均成本、手續費（0.1425% × 折數，最低 20 元）、證交稅（0.3% / ETF 0.1%）；除息日 `CACHE`/`CLOSE`/`DB` 自動扣現金股利，`LIVE`/`REF` 不重複扣除 |
| 帳面／淨損益切換 | 前端即時計算 | `PortfolioPage.tsx` | — | 支援「淨損益（含預估費稅）」與「帳面損益（`市值 − 總成本`，同籌碼 K 線）」即時切換 |
| 手動即時更新與 `stale` 提示 | `GET /api/v1/portfolio?refresh=true` | `PortfolioPage.tsx` | Redis + TWSE MIS | 點擊「↻ 即時更新」主動向 MIS 拉取最新價；若任一持股為 `stale`/`CACHE`/`DB`/`FALLBACK`，顯示降級橫幅 |
| 庫存健檢與投資動態 | `GET /api/v1/portfolio/health`、`/insights` | `PortfolioHealthPanel.tsx`、`PortfolioInsightsCards.tsx` | `trades`、`candles` | 盈虧圓餅圖、6 張健檢卡片、持股新聞與點擊跳轉即時看盤 |

---

## 3. 選配項目（Phase 4C / 4D — 待後續規劃）

| 項目 | 說明 | 規格參考 |
|---|---|---|
| **4C 法人與集保排程** | `InstitutionalSyncJob`（FinMind + TWSE `T86` / TPEx 交叉驗證寫入 `institutional_flows` 與 `market_institutional_summary`）與每週五 `TdccSyncJob`（寫入 `holder_distribution`） | `docs/zh-TW/PHASE4_SPEC.md` §4、§5 |
| **4D Gemini 每日盤後報告** | `ReportScheduler` 於台股法人同步完成後（或 17:00 確認資料齊全）與美股 08:00 自動產出 Markdown 報告寫入 `daily_reports`，Gemini 失敗自動降級純數據模板 | `docs/zh-TW/PHASE4_SPEC.md` §4.2 |
