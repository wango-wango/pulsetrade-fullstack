# PulseTrade

**Real-time Taiwan & US Market Intelligence and Portfolio Analytics Dashboard** — a spec-driven, event-driven full-stack monorepo built with **React 19 + TypeScript + Zustand**, **Java 21 + Spring Boot 3.4**, **PostgreSQL 16**, **Redis 7**, and a **Python Fubon Neo Sidecar**.

> **Release Status:** Phase 1–3 (Core Infrastructure, Real-time Streaming, Testcontainers/Vitest CI), **Phase 4A** (Real TWSE/TPEx/TAIFEX/MIS Market Data, Multi-Tier Fallback Chain, Taiwan Indices & Watchlist UI), and **Phase 4B** (Account-Bound Portfolio CRUD, Oversell Protection, Ex-Dividend Reference Pricing, Gross/Net P&L) are complete. Phase 4C (Institutional/TDCC sync) and Phase 4D (Scheduled Gemini Daily Reports) are optional add-ons.

---

## Positioning

PulseTrade demonstrates production-grade full-stack engineering for retail/quant financial dashboards:

- **Resilient Market Data Ingestion:** Never renders blank prices. Combines official TWSE/TPEx OpenAPI, TWSE MIS intraday feeds, TAIFEX futures (`TXF` / `TXF-N`), Twelve Data, and an optional Fubon Neo broker sidecar behind a circuit-broken fallback chain (`LIVE → CACHE → CLOSE → DB`) with explicit `source` and `stale` telemetry.
- **Privacy-First Portfolio Management:** User holdings and trade histories are strictly bound to authenticated JWT accounts in local PostgreSQL (`HTTP 401` for guests) and excluded from version control.
- **Spec-Driven & AI-Governed Engineering:** Standardized architecture rules, pre-commit secret scanning, contract-fixture unit tests (zero live API calls in CI), and automated post-edit verification.

---

## Key Features

### 1. Market Overview & Taiwan Indices (`大盤`)
- **Taiwan Indices & Futures Layout:** Top interactive chart (`TradingView Lightweight Charts`), 3-column primary index cards (`加權指數 ^TWII`, `櫃買指數 ^TWOII`, `台指電子盤 TXF-N`), clickable **AI Focus News Banner (`🚀 焦點快報`)**, and secondary list (`電子指數 ^TWELEC`, `金融保險 ^TWFIN`, `台指期貨 TXF`, `新加坡富台期指`).
- **US & International Tabs:** S&P 500, NASDAQ, Dow Jones, SOX, Nikkei 225, Hang Seng, KOSPI, DAX.
- **Data Freshness Transparency:** Taiwan red-up (`▲`) / green-down (`▼`) convention, explicit `資料時間`, per-item `source` badges, and top-level `stale` / degraded cache banners (`role="status"`).
- **Market News & AI Product Flow:** Aggregated financial RSS feeds with Gemini/template-backed AI focus summary and sector flow themes.

### 2. Multi-Watchlist & Real-Time Streaming (`自選股`)
- **Multi-List CRUD:** Create, rename, switch, and edit watchlists across all TWSE + TPEx (~1,800+ listed/OTC) and US symbols.
- **Mini Intraday Sparklines:** Per-row SVG sparkline rendered from live WebSocket ticks (with intraday `[prevClose, open, high/low, price]` + dashed `prevClose` reference fallback).
- **Render Batching:** High-frequency STOMP ticks are coalesced in `quoteBuffer` and flushed once per `requestAnimationFrame` (`rAF`).

### 3. Account-Bound Portfolio & P&L Analytics (`庫存損益`)
- **Full Trade CRUD (`GET / POST / PUT / DELETE /api/v1/trades`):** Supports whole shares and odd lots across TWSE, TPEx, and US markets.
- **Strict Oversell Protection:** Timeline replay validation on **create SELL**, **edit trade**, and **delete BUY** (plus instant frontend guard) blocks overselling with clear Traditional Chinese error messages.
- **Moving-Average Cost & Ex-Dividend Reference Pricing:**
  - Taiwan broker fee (`0.1425% × discount`, min NT\$20) and securities transaction tax (`0.3%` stocks / `0.1%` ETFs).
  - **Ex-Dividend Reference Price:** Automatically deducts today's cash dividend from `prevClose` when quotes come from `CACHE` / `CLOSE` / `DB`, while avoiding double-subtraction when `LIVE` / `REF` upstream feeds already carry the official ex-dividend reference price.
  - **Gross vs. Net P&L Toggle:** Switch between Net P&L (after estimated sell fees/taxes) and Gross P&L (`Market Value − Total Cost`) for 1:1 brokerage reconciliation.
- **On-Demand Live Refresh (`↻ 即時更新`):** Triggers `GET /api/v1/portfolio?refresh=true` to pull fresh same-day quotes from TWSE MIS even before late-afternoon `STOCK_DAY_ALL` publication.
- **Portfolio Health & Insights:** 6-card portfolio diagnostics, P&L donut chart, and clickable live-chart jump.

---

## Architecture Overview

```mermaid
flowchart LR
    subgraph Client["Frontend (React 19 + TS + Zustand + Vite)"]
        UI["Views: Market / Watchlist / Portfolio / Stock"]
        Buf["quoteBuffer + rAF Render Batching"]
        API_C["Axios apiInterceptors + STOMP Client"]
        UI --> API_C
        API_C --> Buf --> UI
    end

    subgraph Backend["Backend (Java 21 + Spring Boot 3.4.5)"]
        CTRL["REST Controllers + RFC 7807 ProblemDetail"]
        SVC["PositionService / MarketSyncService / MarketNewsService"]
        CHAIN["QuoteFallbackChain + QuoteCache"]
        ROUTER["MarketDataRouter (VIP vs Public)"]
        CTRL --> SVC
        SVC --> ROUTER
        ROUTER --> CHAIN
    end

    subgraph Storage["Data Layer"]
        PG[("PostgreSQL 16<br/>stocks, candles, trades, watchlists")]
        RD[("Redis 7 (Memory-Only)<br/>quote:{symbol}, Pub/Sub, indices")]
    end

    subgraph External["External Market Providers"]
        TWSE["TWSE OpenAPI + MIS"]
        TPEX["TPEx OpenAPI"]
        TAIFEX["TAIFEX MIS Futures"]
        EXT["FinMind / Twelve Data / Gemini"]
        FUBON["Python Fubon Neo Sidecar<br/>(Optional VIP Feed)"]
    end

    API_C -- "REST /api/v1 (JWT)" --> CTRL
    API_C <-- "STOMP /ws (/topic/quotes, /topic/indices)" --> Backend
    SVC --> PG
    CHAIN <--> RD
    CHAIN --> TWSE
    CHAIN --> TPEX
    SVC --> TAIFEX
    SVC --> EXT
    FUBON -- "Redis Pub/Sub (channel:quotes:vip)" --> RD
```

Detailed specifications:
- [System Architecture (EN)](docs/en/ARCHITECTURE.md) · [系統架構 (zh-TW)](docs/zh-TW/ARCHITECTURE.md)
- [SA Feature Specification List](docs/SA_FEATURE_LIST.md)
- [API Specification](docs/en/API_SPEC.md) · [DB Schema](docs/en/DB_SCHEMA.md) · [Phase 4 Spec](docs/zh-TW/PHASE4_SPEC.md)

---

## Key Technical Decisions

| Area | Decision | Rationale |
|---|---|---|
| **Quote Resilience** | `QuoteFallbackChain` (`LIVE → CACHE → CLOSE → DB`) + `QuoteCache` TTL + WARN logging | Guarantees zero blank prices during network blips, rate limits, or off-hours, while surfacing `source` and `stale` directly to the UI. |
| **Post-Close Freshness** | `MarketSyncService.refreshLatestTwQuotes()` queries TWSE MIS for portfolio/watchlist symbols on startup, post-close, and `?refresh=true` | `STOCK_DAY_ALL` often lags until late afternoon; TWSE MIS holds today's official 13:30 close immediately. |
| **Ex-Dividend Handling** | Source-aware `resolveReferencePrice()` | Subtracts cash dividend on `CACHE`/`CLOSE`/`DB` quotes while never double-subtracting on `LIVE`/`REF` quotes where TWSE MIS `y` is already adjusted. |
| **Portfolio Privacy** | Strict JWT RBAC (`ROLE_ADMIN` required on `/api/v1/portfolio*` and `/api/v1/trades*`, `401` for guests) | Ensures personal holdings stay isolated in local PostgreSQL and are never committed to Git. |
| **Redis Durability** | Memory-only cache (`--appendonly no --save ""`) | Redis stores ephemeral quote/index caches only; disabling AOF/RDB prevents `MISCONF` write stalls after host sleep/wake. |
| **Frontend Modularity** | Feature-based `views/`, `router/modules/`, `api/modules/`, `store/modules/`, `components/ui/`, `hooks/` | Keeps `App.tsx` minimal and enforces Arrow Function + `async/await` + unified Axios interceptors. |

---

## Docker One-Click Quickstart

### Prerequisites
- Docker Desktop 4.x (or Docker Engine + Compose v2). Supports Apple Silicon (`arm64`) and `x86-64`.

### Launch
```bash
git clone https://github.com/wango-wango/pulsetrade-fullstack.git
cd pulsetrade-fullstack
cp .env.example .env
docker compose up --build -d
```

Check container health:
```bash
docker compose ps
```

| Service | URL | Notes |
|---|---|---|
| **Web Dashboard** | http://localhost:3000 | React 19 SPA served via Nginx |
| **REST API** | http://localhost:8080/api/v1/markets/overview | Spring Boot 3.4.5 |
| **Health Check** | http://localhost:8080/actuator/health | Enforces startup order via `depends_on` |

> **Warning:** Never run `docker compose down -v` if you want to keep your local PostgreSQL portfolio and trade records (`postgres_data` volume). Use `docker compose down` instead.

### Optional API Keys (`.env`)
All keys are optional for core Taiwan market functionality:
- `FINMIND_API_TOKEN`: Higher FinMind rate limit (works without token on free unauthenticated quota).
- `TWELVE_DATA_API_KEY`: US stocks & international indices.
- `GEMINI_API_KEY`: AI market news focus & optional daily summary reports (falls back to deterministic templates when unset).
- `FUBON_*`: Optional Python `fubon-neo` Sidecar (`collector/fubon_bridge.py`) for VIP real-time tick streaming.

---

## Testing & Verification

All unit and component tests run **offline with deterministic contract fixtures** (zero live external API calls).

### Frontend (Vitest + React Testing Library + TypeScript + Vite)
```bash
npm --prefix frontend run format
npm --prefix frontend test
npm --prefix frontend run build
```

### Backend (Java 21 + Maven + JUnit 5 + Mockito)
```bash
mvn -f backend/pom.xml -B -q test
```

Without local JDK/Maven (via Docker):
```bash
docker run --rm -v pulsetrade-m2:/root/.m2 -v "$PWD/backend":/w -w /w maven:3.9-eclipse-temurin-21 mvn -B test
```

### Python Collector Syntax Check
```bash
collector/.venv/bin/python -m compileall -q collector/
```

---

## Roadmap

- [x] **Phase 1** — Architecture/API/DB Specs & Multi-Arch Docker Compose Infrastructure
- [x] **Phase 2** — Real-Time Streaming Engine (Redis Pub/Sub + STOMP), K-Line Charts, Multi-Watchlist
- [x] **Phase 3** — Unit/Component Tests (JUnit 5 + Vitest), Testcontainers IT, GitHub Actions CI
- [x] **Phase 4A** — Real TWSE/TPEx/TAIFEX/MIS Market Sync, `QuoteCache` & `QuoteFallbackChain`, Taiwan Indices + Watchlist UI (`stale` banners, mini sparklines)
- [x] **Phase 4B** — Account-Bound Portfolio CRUD, Oversell Blocking, Ex-Dividend Reference Pricing, Gross/Net P&L Toggle, On-Demand MIS Refresh
- [ ] **Phase 4C (Optional)** — Scheduled Institutional Flows (`T86` / `tpex_3insti`) & Weekly TDCC Whale Distribution Sync
- [ ] **Phase 4D (Optional)** — Automated Scheduled Gemini Daily Market Close Reports (TW 17:00 / US 08:00)

---

## License

MIT
