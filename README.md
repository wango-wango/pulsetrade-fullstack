[English](README.en.md) | 繁體中文

# PulseTrade

即時股市儀表板：Spring Boot 報價引擎產生模擬 tick，經由 Redis Pub/Sub 與 STOMP WebSocket 串流至以 React + TradingView Lightweight Charts 打造的前端介面。這是一個作品集專案，展示以規格驅動（spec-driven）、全端、事件驅動的設計。

> **狀態：** Phase 1、Phase 2 與 Phase 3（測試、CI）皆已完成；僅選配的 JWT 身分驗證尚未實作。

## 功能（MVP）

- **報價引擎：** 以 Geometric Brownian Motion 產生帶有 bid/ask 價差的 tick，每 500–1000 ms 一筆，涵蓋 AAPL、NVDA、TSLA、MSFT、GOOGL、2330.TW 與 0050.TW。
- **Redis 熱路徑：** `quote:{symbol}` 快照，加上 Pub/Sub 扇出至 STOMP topic。
- **歷史 K 線：** 以 PostgreSQL 種子的 15m、1H、1D OHLCV，由具複合索引的 REST 端點提供。
- **儀表板：** 即時自選股清單（綠／紅閃爍與搜尋）、可即時更新 K 線的蠟燭圖＋成交量圖表、模擬五檔，以及關鍵指標。
- **渲染批次處理：** WebSocket tick 會先合併，每個 animation frame 僅 flush 一次。
- **自選股持久化：** 可新增與移除標的，並儲存於 PostgreSQL。

## 技術棧

| 層級 | 技術 |
|------|------|
| 前端 | React 19、TypeScript、Vite、Tailwind CSS、Zustand、lightweight-charts、@stomp/stompjs |
| 後端 | Java 21、Spring Boot 3.4+、Spring Web、WebSocket (STOMP)、Data JPA、Data Redis、Flyway、Actuator |
| 資料 | PostgreSQL 16、Redis 7 |
| 基礎設施 | Docker、Docker Compose（多架構：arm64 + amd64） |

## 架構總覽

```mermaid
flowchart LR
    Browser["React SPA<br/>Zustand + rAF 批次處理"] -- "REST /api" --> API["Spring Boot"]
    Browser <-- "STOMP /ws" --> API
    API -- "JPA" --> PG[("PostgreSQL 16")]
    API -- "SET / PUBLISH / SUBSCRIBE" --> RD[("Redis 7")]
    Sim["報價模擬器<br/>(@Scheduled)"] --> API
```

完整文件：[架構](docs/zh-TW/ARCHITECTURE.md) · [API 規格](docs/zh-TW/API_SPEC.md) · [資料庫 Schema](docs/zh-TW/DB_SCHEMA.md)

## 快速開始

先決條件：Docker Desktop 4.x（或 Docker Engine + Compose v2）。支援 Apple Silicon 與 x86-64。

```bash
git clone <repo-url> pulsetrade && cd pulsetrade
docker compose up --build
```

| 服務 | URL |
|------|-----|
| 儀表板 | http://localhost:3000 |
| REST API | http://localhost:8080/api/v1/stocks |
| 健康檢查 | http://localhost:8080/actuator/health |

啟動順序由 healthcheck 強制確保：Postgres 與 Redis 先就緒，接著是後端，最後是前端。

### 設定

可透過 `docker-compose.yml` 旁的 `.env` 檔覆寫：`POSTGRES_DB`、`POSTGRES_USER`、`POSTGRES_PASSWORD`、`TICK_INTERVAL_MS`。

### 前端程式碼格式化

前端使用 Prettier（設定位於 `.prettierrc`）。在 `frontend/` 目錄下執行：

```bash
npm run format
```

### 多架構建置

```bash
docker buildx build --platform linux/amd64,linux/arm64 -t pulsetrade-backend ./backend
docker buildx build --platform linux/amd64,linux/arm64 -t pulsetrade-frontend ./frontend
```

## 專案結構

```
pulsetrade/
├── docs/
│   ├── en/               # ARCHITECTURE、API_SPEC、DB_SCHEMA（英文）
│   └── zh-TW/            # ARCHITECTURE、API_SPEC、DB_SCHEMA（繁體中文）
├── backend/              # Java 21 + Spring Boot (src/main/java/com/pulsetrade)
├── frontend/             # React + TypeScript + Vite (.prettierrc, npm run format)
└── docker-compose.yml
```

## 路線圖

- [x] Phase 1 — 規格與容器化基礎設施
- [x] Phase 2 — 後端（報價引擎、K 線、自選股、STOMP）與前端（儀表板）
- [x] Phase 3 — 測試（Testcontainers、Vitest）與 CI（GitHub Actions）
- [ ] （選配）JWT 身分驗證

## 授權

MIT

## 測試

```bash
# 前端（Vitest + Testing Library + jsdom）
cd frontend && npm ci && npm test

# 後端：單元測試 + 整合測試（Testcontainers：postgres:16-alpine、redis:7-alpine）
cd backend && mvn verify    # 整合測試 *IT 由 failsafe 執行
cd backend && mvn test      # 僅單元測試
```

整合測試（`PulseTradeIT`）需要 Docker；沒有 Docker 時會自動略過（`@Testcontainers(disabledWithoutDocker = true)`），不會失敗。
CI 設定見 `.github/workflows/ci.yml`（後端 verify、前端測試＋建置、docker compose build）。
