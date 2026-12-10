[繁體中文](../zh-TW/ARCHITECTURE.md) | English

# PulseTrade — Architecture Specification

**Status:** Draft for review (Phase 1) · **Scope:** MVP

## 1. Purpose & Scope

PulseTrade is a real-time stock market dashboard. A backend worker simulates tick-by-tick quotes for a curated symbol universe, caches and distributes them via Redis, and streams them to browsers over STOMP/WebSocket. Historical OHLCV candles and user watchlists are persisted in PostgreSQL.

**In scope (MVP):** simulated quote engine, candle REST API, live watchlist, candlestick + volume chart, mock order book & key metrics, watchlist persistence (default demo user).
**Out of scope (MVP):** real market data vendors, order execution, multi-tenant auth (JWT is an optional extension, see ADR-006), horizontal autoscaling tests.

### 1.1 Non-Functional Requirements

| ID | Requirement | Target |
|----|-------------|--------|
| NFR-1 | Tick-to-screen latency (simulator → rendered DOM), local | p95 < 250 ms |
| NFR-2 | Quote generation cadence | 1 tick per symbol every 500–1000 ms (configurable) |
| NFR-3 | Candle API latency (limit ≤ 1000) | p95 < 100 ms |
| NFR-4 | Frontend render rate under load | ≤ 1 React commit per animation frame (~60/s max) |
| NFR-5 | Startup | `docker compose up --build` yields a working stack with no manual steps |
| NFR-6 | Portability | Images run on linux/arm64 (Apple Silicon) and linux/amd64 |
| NFR-7 | Backend scalability | Stateless; multiple instances can run behind a load balancer |

### 1.2 Supported Symbols

| Symbol | Name | Type | Currency | Exchange |
|--------|------|------|----------|----------|
| AAPL | Apple Inc. | STOCK | USD | NASDAQ |
| NVDA | NVIDIA Corp. | STOCK | USD | NASDAQ |
| TSLA | Tesla Inc. | STOCK | USD | NASDAQ |
| MSFT | Microsoft Corp. | STOCK | USD | NASDAQ |
| GOOGL | Alphabet Inc. | STOCK | USD | NASDAQ |
| 2330.TW | Taiwan Semiconductor Mfg. | STOCK | TWD | TWSE |
| 0050.TW | Yuanta/P-shares Taiwan Top 50 ETF | ETF | TWD | TWSE |

## 2. System Context

```mermaid
flowchart LR
    User(["Trader / Browser user"])
    PT["PulseTrade<br/>Dashboard"]
    Sim[["Simulated Market<br/>(internal GBM engine)"]]
    User -- "HTTPS / WSS" --> PT
    Sim -. "synthetic ticks" .-> PT
```

*The simulator is internal; a future adapter could replace it with a real vendor feed (e.g. Polygon, TWSE) behind the same `QuoteSource` interface.*

## 3. (a) High-Level System Architecture

```mermaid
flowchart TB
    subgraph Client["Browser"]
        UI["React 19 + TS + Tailwind"]
        Store["Zustand store<br/>(rAF-batched flush)"]
        Chart["lightweight-charts<br/>candles + volume"]
        UI --- Store
        UI --- Chart
    end

    subgraph Edge["frontend container (nginx)"]
        Static["Static SPA assets"]
        Proxy["Reverse proxy<br/>/api, /ws"]
    end

    subgraph Sidecar["collector (Python Sidecar)"]
        Fubon["fubon_bridge.py<br/>fubon-neo SDK (Fubon Neo API)"]
    end

    subgraph Backend["backend container (Spring Boot 3.4, Java 21)"]
        REST["REST controllers<br/>stocks, candles, watchlists, auth"]
        WS["STOMP WebSocket endpoint<br/>/ws + RBAC topic guard"]
        Router["MarketDataRouter<br/>RBAC routing + 5s fallback"]
        PublicFeed["Public / Sim Feed<br/>TWSE / TPEx / FinMind / Simulator"]
        Pub["RedisQuotePublisher"]
        Sub["RedisQuoteSubscriber<br/>subscribes public & vip"]
        Svc["Services + Repos"]
        PublicFeed --> Pub
        Sub --> Router
        Router --> WS
        REST --> Svc
    end

    subgraph Data["Data tier"]
        PG[("PostgreSQL 16<br/>stocks, candles,<br/>users, watchlists")]
        RD[("Redis 7<br/>quote:{symbol} & quote:vip:{symbol}<br/>channel:quotes:public / vip<br/>heartbeat:fubon_neo")]
    end

    UI -- "HTTP / JWT" --> Proxy
    UI -- "WebSocket / STOMP" --> Proxy
    Proxy --> REST
    Proxy --> WS
    Static --> UI
    Fubon -- "SET quote:vip:* + heartbeat<br/>PUBLISH channel:quotes:vip" --> RD
    Pub -- "SET quote:*<br/>PUBLISH channel:quotes:public" --> RD
    RD -- "SUBSCRIBE public & vip" --> Sub
    REST -- "GET quote:* / quote:vip:*" --> RD
    Svc --> PG
```

### 3.1 Component Responsibilities

| Component | Responsibility |
|-----------|----------------|
| `QuoteSimulator` | Every tick interval, advances each symbol's price with GBM, derives bid/ask, updates day OHLC/volume, emits `QuoteTick`. |
| `RedisQuotePublisher` | Writes `quote:{symbol}` (JSON, TTL 60s) and publishes to Pub/Sub channel `pulsetrade:quotes`. |
| `RedisQuoteSubscriber` | Receives every published tick on every backend instance, forwards to STOMP topics `/topic/quotes/{symbol}` and a throttled `/topic/market-overview`. |
| `CandleSeeder` | On startup, if `candles` is empty, generates realistic historical OHLCV for 15m, 1H, 1D (idempotent). |
| `CandleAggregator` | Folds live ticks into the in-progress candle per interval; emits `CandleUpdate` on `/topic/candles/{symbol}/{interval}`. |
| `WatchlistService` | CRUD of multi-watchlist entries for the user. |
| `fubon_bridge.py` (Sidecar) | Uses the official `fubon-neo` Python SDK to subscribe to Fubon Neo real-time trades & 5-level books, normalizes to JSON (`source: "FUBON_NEO"`), writes `quote:vip:{symbol}`, publishes to `channel:quotes:vip`, and refreshes `heartbeat:fubon_neo` (TTL 5s) every 2s. |
| `MarketDataRouter` | Dynamically routes quotes based on user role (`ROLE_GUEST` vs `ROLE_ADMIN`) and `FUBON_NEO` heartbeat health; seamlessly falls back to public/simulated feed if heartbeat is absent for > 5 seconds. |
| Frontend `QuoteBuffer` | Accumulates incoming ticks in a mutable map outside React; flushes into Zustand once per animation frame. |

## 4.1 Sidecar Ingestion, RBAC Dynamic Routing & Auto-Fallback

```mermaid
sequenceDiagram
    autonumber
    participant F as Python Fubon Collector<br/>(fubon-neo Sidecar)
    participant P as Public / Sim Engine<br/>(TWSE / TPEx / GBM)
    participant R as Redis 7
    participant Router as Java MarketDataRouter<br/>(RBAC + 5s Fallback)
    participant Guest as Guest Browser (ROLE_GUEST)
    participant Admin as Owner Browser (ROLE_ADMIN)

    par VIP feed into Redis
        F->>R: SET quote:vip:{sym} + PUBLISH channel:quotes:vip
        F->>R: SET heartbeat:fubon_neo EX 5 (every 2s)
    and Public / Sim feed
        P->>R: SET quote:{sym} + PUBLISH channel:quotes:public
    end

    R-->>Router: Receive public & vip messages
    Router->>Guest: Route channel:quotes:public -> /topic/quotes/{sym}

    alt heartbeat:fubon_neo alive (<= 5s)
        Router->>Admin: Route channel:quotes:vip -> /topic/quotes/vip/{sym}<br/>(source=FUBON_NEO)
    else No heartbeat > 5s (offline / off-hours)
        Router->>Admin: Seamless fallback to channel:quotes:public -> /topic/quotes/vip/{sym}<br/>(fallback=true, source=CLOSE/CACHE/SIM)
    end
```

### ADR-007: Python Sidecar + Redis Pub/Sub for Fubon Neo API with RBAC & 5s Fallback

- **Status:** Accepted
- **Context:** Fubon Neo API provides an official `fubon-neo` Python SDK requiring a personal `.pfx` certificate and broker credentials, which should remain decoupled from the core Java Spring Boot service.
- **Decision:** Run `collector/fubon_bridge.py` as a Python Sidecar pushing normalized quotes (`source: "FUBON_NEO"`) and 2-second heartbeats (`heartbeat:fubon_neo`) into Redis. Java's `MarketDataRouter` enforces RBAC (`ROLE_GUEST` -> `channel:quotes:public`; `ROLE_ADMIN` -> `channel:quotes:vip`) and automatically falls back to public/simulated feeds if `heartbeat:fubon_neo` expires (> 5s).
- **Consequences:** Clean language/runtime decoupling, zero `.pfx` files or secrets in Git or Docker images, and uninterrupted UI availability off-hours.

## 4. (b) Real-Time Quote Data Flow

```mermaid
sequenceDiagram
    autonumber
    participant Sch as Scheduler (@Scheduled)
    participant Sim as QuoteSimulator
    participant Agg as CandleAggregator
    participant R as Redis
    participant Sub as RedisQuoteSubscriber
    participant B as STOMP Broker
    participant WS as Browser WebSocket
    participant Buf as QuoteBuffer (rAF)
    participant Z as Zustand Store
    participant UI as React UI / Chart

    Sch->>Sim: tick() every 500-1000 ms
    loop each symbol
        Sim->>Sim: GBM step, bid/ask, day high/low, volume
        Sim->>Agg: apply(tick)
        Sim->>R: SET quote:{symbol} EX 60
        Sim->>R: PUBLISH pulsetrade:quotes {tick}
    end
    R-->>Sub: message(tick)
    Sub->>B: convertAndSend /topic/quotes/{symbol}
    Sub->>B: (throttled 1/s) /topic/market-overview
    Agg->>B: /topic/candles/{symbol}/{interval}
    B-->>WS: STOMP MESSAGE frame
    WS->>Buf: enqueue(tick) [no React state update]
    Note over Buf: latest tick per symbol overwrites previous
    Buf->>Z: requestAnimationFrame -> flush batch (1 set())
    Z->>UI: selector-based re-render of changed rows only
    UI->>UI: flash green/red, series.update(currentCandle)
```

**Initial load:** the browser first calls `GET /api/v1/quotes` (served from Redis) and `GET /api/v1/stocks/{symbol}/candles` (PostgreSQL), then subscribes to topics. Deltas that arrive during the REST calls are buffered and reconciled by `timestamp`/`seq`.

## 5. Deployment View

```mermaid
flowchart LR
    subgraph Compose["docker compose network"]
        FE["frontend :3000→80"]
        BE["backend :8080"]
        PG[("postgres :5432")]
        RD[("redis :6379")]
    end
    FE --> BE
    BE -- "service_healthy" --> PG
    BE -- "service_healthy" --> RD
```

Startup order is enforced with `depends_on: condition: service_healthy`: Postgres (`pg_isready`) and Redis (`redis-cli ping`) → backend (`/actuator/health`) → frontend.

## 6. Cross-Cutting Concerns

- **Error handling:** RFC 7807 `application/problem+json` via `@RestControllerAdvice` (see API_SPEC §3).
- **Observability:** Spring Actuator (`/actuator/health`, `/actuator/metrics`), structured logs, a counter for ticks published/sec and a gauge for connected WebSocket sessions.
- **Configuration:** 12-factor; all settings overridable via environment variables (see docker-compose.yml).
- **Security (MVP):** default demo user, CORS allowlist, input validation (`@Validated`), symbol whitelist, no secrets in images. Optional JWT in ADR-006.
- **Schema management:** Flyway migrations (`V1__init.sql`) — `ddl-auto=validate`.
- **Time:** all timestamps are UTC, serialized as ISO-8601 (`Instant`); candles also expose epoch seconds (`time`) for lightweight-charts.

## 7. Architecture Decision Records

### 7.1 ADR Overview

```mermaid
flowchart TD
    ADR1["ADR-001<br/>PostgreSQL + Redis<br/>(polyglot persistence)"]
    ADR2["ADR-002<br/>STOMP over WebSocket"]
    ADR3["ADR-003<br/>Frontend render batching<br/>(rAF + Zustand)"]
    ADR4["ADR-004<br/>Redis Pub/Sub fan-out"]
    ADR5["ADR-005<br/>Simulated GBM feed"]
    ADR6["ADR-006<br/>Demo user first, JWT optional"]
    ADR1 --> ADR4
    ADR2 --> ADR4
    ADR2 --> ADR3
    ADR5 --> ADR4
```

### ADR-001: PostgreSQL for durable data + Redis for hot data

- **Status:** Accepted
- **Context:** Two access patterns coexist. (1) Relational, durable, queried by range: users, watchlists, stock metadata, millions of historical OHLCV rows. (2) Ephemeral, extremely hot, overwritten every second: the latest quote per symbol.
- **Decision:** PostgreSQL 16 is the system of record. Redis 7 holds `quote:{symbol}` snapshots (TTL 60 s) and carries Pub/Sub traffic.
- **Rationale:**
  - Writing every tick to Postgres would add ~7+ writes/s of low-value data and bloat WAL/indexes; only candle closes are persisted.
  - Redis `GET` is sub-millisecond, suited to snapshot reads for page load and to serving the order-book mock.
  - Postgres gives constraints, composite indexes, transactions, and `ON CONFLICT` upserts for candles and watchlists.
- **Alternatives considered:** TimescaleDB (excellent for OHLCV, but adds an extension and image complexity; may be adopted later since the schema is compatible with hypertables); Postgres only (simpler but poor fit for sub-second fan-out); in-memory `ConcurrentHashMap` (not shareable across instances).
- **Consequences:** Two stores to operate; cache is rebuildable and non-authoritative (a Redis flush is harmless—the simulator repopulates within one tick). Backend must degrade gracefully if Redis is unavailable (readiness fails, REST candles still work).

### ADR-002: STOMP over WebSocket (Spring) instead of raw WebSocket or SSE

- **Status:** Accepted
- **Context:** Clients need per-symbol subscriptions plus a market-wide feed, with reconnect and heartbeat handling.
- **Decision:** Use Spring's STOMP support at endpoint `/ws` with `@stomp/stompjs` on the client (native WebSocket first, SockJS not used). Destinations: `/topic/quotes/{symbol}`, `/topic/market-overview`, `/topic/candles/{symbol}/{interval}`.
- **Rationale:**
  - Built-in pub/sub semantics: the client subscribes only to symbols it displays, reducing bandwidth.
  - Standard framing, heartbeats, and receipts; `@stomp/stompjs` handles auto-reconnect and resubscription.
  - First-class Spring integration (`SimpMessagingTemplate`, security interceptors).
  - A message broker can be swapped from the in-memory simple broker to an external relay (RabbitMQ) without changing client contracts.
- **Alternatives considered:** raw WebSocket (must hand-build routing/subscriptions); SSE (one-way, simple, but no multiplexed subscriptions and HTTP/1.1 connection limits); Socket.IO (not Spring-native).
- **Consequences:** Slight framing overhead versus raw WS; simple broker is per-instance—which is why Redis Pub/Sub feeds every instance's broker (ADR-004).

### ADR-003: Frontend render batching with requestAnimationFrame

- **Status:** Accepted
- **Context:** 7 symbols × 1–2 ticks/s is modest, but the design must hold at 100s of symbols or sub-100 ms ticks. Calling `setState` per message triggers a React commit per tick, causing jank, dropped frames, and wasted CPU.
- **Decision:** The WebSocket handler writes into a mutable `Map<symbol, Quote>` (last-write-wins) outside React. A single `requestAnimationFrame` loop flushes the map into Zustand with **one** `set()` per frame, only if dirty. Components use narrow selectors (`useQuote(symbol)`); the chart bypasses React and calls `series.update()` directly.
- **Rationale:** Coalescing bounds renders to ≤ display refresh rate regardless of inbound rate; intermediate ticks are redundant for display since only the latest price matters. rAF pauses automatically in background tabs (saves battery); on resume the buffer holds only the latest state.
- **Alternatives considered:** `setInterval` throttle (not aligned with paint, runs in hidden tabs); lodash throttle (similar, extra dependency); `useSyncExternalStore` direct (viable, but loses batching across symbols); server-side throttling only (reduces fidelity for all clients).
- **Consequences:** Up to ~16 ms added display latency (negligible against NFR-1). Flash animations key off a per-row `lastDirection` computed during flush. Candle volume and OHLC accumulation still operate on the latest tick per frame; the authoritative candle is computed server-side, so coalescing never corrupts history.

### ADR-004: Redis Pub/Sub as the fan-out backbone

- **Status:** Accepted
- **Context:** The WebSocket broker in Spring is in-memory per instance. With >1 backend instance, a client must receive ticks regardless of which instance it is connected to.
- **Decision:** The simulator (leader-elected or running on any instance with idempotent per-symbol state, MVP: single instance) publishes to channel `pulsetrade:quotes`. Every instance subscribes and relays to its local STOMP broker.
- **Consequences:** At-most-once delivery (acceptable for quotes—next tick supersedes). Ticks carry a monotonic `seq` so clients can discard out-of-order messages.

### ADR-005: Simulated market data via Geometric Brownian Motion

- **Status:** Accepted
- **Decision:** Price step `S(t+Δt) = S(t)·exp((μ − σ²/2)Δt + σ√Δt·Z)`, `Z ~ N(0,1)`, with per-symbol drift μ and volatility σ; bid/ask = mid ∓ half-spread (spread in bps per symbol, TWD stocks respect TWSE tick sizes). Order book depth is generated from the mid price with exponentially decaying size. Seeded RNG option for reproducible tests.
- **Rationale:** No API keys/rate limits/licensing, deterministic demos, realistic volatility clustering is not required for MVP.

### ADR-006: Default demo user now, JWT later

- **Status:** Accepted
- **Decision:** MVP resolves every request to seeded user `demo` (id fixed UUID). Watchlist endpoints are already scoped by user, so adding Spring Security + JWT (`Authorization: Bearer`) later only changes how the user is resolved.
- **Consequences:** No login UI in MVP; schema includes `users.password_hash` (nullable) to avoid a later migration.

---

## Appendix: Spec-Driven Development & AI Governance Pipeline

To maintain consistent engineering quality, token efficiency, and zero secret leakage across the full-stack monorepo (React 19 / Spring Boot 3 / Python `fubon-neo` Collector), PulseTrade enforces a layered **AI Governance & Verification Pipeline** compatible with both Antigravity (`.agent/` & `.agents/`) and GitHub Copilot (`.github/`):

```mermaid
flowchart LR
    Spec["1. Human-Agent Spec<br/>docs/specs/*.md"] --> Gate["2. Pre-Edit Plan Approval<br/>general-rules.md"]
    Gate --> Rules["3. Path-Scoped Architecture Rules<br/>frontend / backend-collector"]
    Rules --> Build["4. Auto Verify & Build Loop<br/>auto-verify-build"]
    Build --> Verify["5. Diff vs Spec Audit<br/>/verify-spec"]
    Verify --> Commit["6. Security Guard & Atomic Commit<br/>/git-commit"]
```

| Governance Layer | Paths | Purpose & Token Budget Strategy |
| :--- | :--- | :--- |
| **Always-On General Rules** | `.agent/rules/general-rules.md`<br/>`.github/copilot-instructions.md` | Compact (≤ 60 lines); enforces mandatory pre-edit plan confirmation, security redlines (no hardcoded keys/certs/XSS), and build/test entrypoints. |
| **Path-Scoped Architecture Rules** | `.agent/rules/frontend-architecture.md`<br/>`.agent/rules/backend-collector-architecture.md`<br/>`.github/instructions/*.instructions.md` | Loaded on demand by glob (`frontend/src/**/*.{ts,tsx}`, `backend/src/**/*.java`, `collector/**/*.py`) so doc tasks pay zero rule-token overhead. |
| **Auto-Verification Skills** | `.agents/skills/auto-verify-build/`<br/>`.agents/skills/frontend-architecture/`<br/>`.agents/skills/git-commit-guard/` | Enforces post-edit Prettier, Vitest, Vite Build, Maven Test, Python `compileall`, and a 3-attempt circuit breaker. |
| **Spec Audit & Safe Commit Workflows** | `docs/specs/00-template.md`<br/>`.agent/workflows/{verify-spec,git-commit}.md`<br/>`.github/prompts/*.prompt.md` | Zero idle tokens; `/verify-spec` audits `git diff` against acceptance checkboxes, while `/git-commit` hard-stops on `.env`, `*.pfx`, SDK logs, or personal holdings before drafting Conventional Commits. |
