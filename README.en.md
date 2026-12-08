English | [繁體中文](README.md)

# PulseTrade

Real-time stock market dashboard: a Spring Boot quote engine streams simulated ticks through Redis Pub/Sub and STOMP WebSockets to a React + TradingView Lightweight Charts UI. It is a portfolio project that demonstrates spec-driven, full-stack, event-driven design.

> **Status:** Phases 1-3 (specs, backend + frontend, tests + CI) are done; only the optional JWT auth is not implemented.

## Features (MVP)

- **Quote engine:** Geometric Brownian Motion ticks with bid/ask spread every 500–1000 ms for AAPL, NVDA, TSLA, MSFT, GOOGL, 2330.TW and 0050.TW.
- **Redis hot path:** `quote:{symbol}` snapshots plus Pub/Sub fan-out to STOMP topics.
- **Historical candles:** PostgreSQL-seeded 15m, 1H and 1D OHLCV, served by a composite-indexed REST endpoint.
- **Dashboard:** live watchlist with green/red flashes and search, candlestick + volume chart with live candle updates, mock order book, and key metrics.
- **Render batching:** WebSocket ticks are coalesced and flushed once per animation frame.
- **Persistent watchlist:** add and remove symbols, stored in PostgreSQL.

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, Zustand, lightweight-charts, @stomp/stompjs |
| Backend | Java 21, Spring Boot 3.4+, Spring Web, WebSocket (STOMP), Data JPA, Data Redis, Flyway, Actuator |
| Data | PostgreSQL 16, Redis 7 |
| Infra | Docker, Docker Compose (multi-arch: arm64 + amd64) |

## Architecture Overview

```mermaid
flowchart LR
    Browser["React SPA<br/>Zustand + rAF batching"] -- "REST /api" --> API["Spring Boot"]
    Browser <-- "STOMP /ws" --> API
    API -- "JPA" --> PG[("PostgreSQL 16")]
    API -- "SET / PUBLISH / SUBSCRIBE" --> RD[("Redis 7")]
    Sim["Quote simulator<br/>(@Scheduled)"] --> API
```

Full details: [Architecture](docs/en/ARCHITECTURE.md) · [API Spec](docs/en/API_SPEC.md) · [DB Schema](docs/en/DB_SCHEMA.md)

## Quickstart

Prerequisites: Docker Desktop 4.x (or Docker Engine + Compose v2). Works on Apple Silicon and x86-64.

```bash
git clone <repo-url> pulsetrade && cd pulsetrade
docker compose up --build
```

| Service | URL |
|---------|-----|
| Dashboard | http://localhost:3000 |
| REST API | http://localhost:8080/api/v1/stocks |
| Health | http://localhost:8080/actuator/health |

Startup order is enforced by healthchecks: Postgres and Redis become healthy, then the backend, then the frontend.

### Configuration

Override via a `.env` file next to `docker-compose.yml`: `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD`, `TICK_INTERVAL_MS`.

### Frontend formatting

The frontend uses Prettier (config in `.prettierrc`). From `frontend/`:

```bash
npm run format
```

### Multi-arch build

```bash
docker buildx build --platform linux/amd64,linux/arm64 -t pulsetrade-backend ./backend
docker buildx build --platform linux/amd64,linux/arm64 -t pulsetrade-frontend ./frontend
```

## Repository Layout

```
pulsetrade/
├── docs/
│   ├── en/               # ARCHITECTURE, API_SPEC, DB_SCHEMA (English)
│   └── zh-TW/            # ARCHITECTURE, API_SPEC, DB_SCHEMA (繁體中文)
├── backend/              # Java 21 + Spring Boot (src/main/java/com/pulsetrade)
├── frontend/             # React + TypeScript + Vite (.prettierrc, npm run format)
└── docker-compose.yml
```

## Roadmap

- [x] Phase 1 — Specs and containerized infrastructure
- [x] Phase 2 — Backend (quote engine, candles, watchlists, STOMP) and frontend (dashboard)
- [x] Phase 3 — Tests (Testcontainers, Vitest) and CI (GitHub Actions)
- [ ] (Optional) JWT authentication

## License

MIT

## Testing

```bash
# Frontend (Vitest + Testing Library + jsdom)
cd frontend && npm ci && npm test

# Backend: unit + integration tests (Testcontainers: postgres:16-alpine, redis:7-alpine)
cd backend && mvn verify    # *IT integration tests run via failsafe
cd backend && mvn test      # unit tests only
```

The integration test (`PulseTradeIT`) needs Docker; without it the tests are skipped (`@Testcontainers(disabledWithoutDocker = true)`) rather than failed.
CI is defined in `.github/workflows/ci.yml` (backend verify, frontend test + build, docker compose build).
