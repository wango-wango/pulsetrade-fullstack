---
trigger: glob
globs: backend/src/**/*.java,collector/**/*.py
---

# 後端與採集器架構規範（Backend & Collector Architecture）

套用範圍：`backend/src/**/*.java`、`collector/**/*.py`

## 1. Java 21 / Spring Boot 3.4.5 後端規範（`backend/`）
- **嚴格分層架構**：`web`（`*Controller`）→ `service`（`*Service`）→ `repo`（`*Repository`）。
  - `Controller` 僅負責請求參數驗證（`@Valid`）、JWT 身分解析（`JwtService`）與回傳 DTO，不得撰寫商業邏輯或直接操作資料庫。
  - 涉及個人庫存與交易紀錄的端點（`/api/v1/portfolio/**`、`/api/v1/trades/**`）必須強制驗證 JWT 並以登入帳號的 `user_id` 隔離資料，未登入一律回傳 HTTP `401`。
- **統一 RFC 7807 例外處理**：所有業務錯誤一律拋出 `ApiException`，由 `GlobalExceptionHandler` 統一轉為 Spring `ProblemDetail`（RFC 7807）；**嚴禁將例外 Stack Trace 或內部 SQL 訊息直接暴露給前端**。
- **資料庫遷移**：所有 Schema 異動必須透過 Flyway 版本化腳本（`src/main/resources/db/migration/V*.sql`），不得手動修改既有已上線的 migration。
- **台股代號保留後綴**：上市股票統一使用 `.TW`、上櫃股票使用 `.TWO`（如 `2330.TW`、`3491.TWO`），不得隨意截斷。

## 2. Python `fubon-neo` 採集器規範（`collector/`）
- **單一職責原則**：`collector/fubon_bridge.py` 僅負責透過富邦新一代 API 接收盤中即時行情，轉換為標準 JSON 結構後發布至 Redis Pub/Sub（`channel:quotes:vip`）並維持心跳鍵（`heartbeat:fubon_neo`），不得混入下單執行或前端商業邏輯。
- **零機密硬編碼**：所有帳號、密碼、API Key、`.pfx` 憑證路徑與憑證密碼一律透過 `os.getenv()` 從 `.env` 讀取，日誌輸出必須遮罩敏感欄位（如身分證字號僅保留前 3 碼）。
- **優雅降級與清理**：終止時必須乾淨斷開 WebSocket、登出 SDK 並關閉 Redis 連線，讓後端 `MarketDataRouter` 能在 5 秒心跳逾時後無縫切換回公開行情。

## 3. 修改後驗證
- **Backend**：`(cd backend && mvn -B -q test)`（或透過 Docker `maven:3.9-eclipse-temurin-21` 容器執行）。
- **Collector**：`collector/.venv/bin/python -m compileall -q collector/`。
