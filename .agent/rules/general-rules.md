---
trigger: always_on
---

# PulseTrade 全域開發總則（General Rules）

## 1. 執行前確認鐵律（最高優先級）
- 凡收到**修改、重構或新增程式碼**的請求，**嚴禁直接動手編輯檔案**。
- 必須先條列出預計變更的「**工項 1、2、3、4…**」（註明目標檔案路徑與修改重點），並停下來等待使用者明確回覆「**確認**」或「**OK**」後，才可開始改碼。
- 純查詢、唯讀分析或已獲使用者明確指示「直接執行」之單純驗證不在此限。

## 2. 本專案技術棧（Monorepo）
- **Frontend**：React 19 + TypeScript + Vite 6 + Tailwind CSS + Zustand 5 + React Router + Axios（`frontend/`）
- **Backend**：Java 21 + Spring Boot 3.4.5 + Maven + Flyway + PostgreSQL 16 + Redis 7（`backend/`）
- **Collector**：Python `fubon-neo` Sidecar 採集器（`collector/fubon_bridge.py`）
- **Infra**：Docker Compose 4 容器（`postgres`、`redis`、`backend`、`frontend`）

## 3. Terminal 指令與驗證規範（修改後必跑）
- **單一指令鐵律**：請勿使用 `&&`、`;` 或 `|` 串接多個指令；多步驟一律拆分成獨立單一指令逐次執行，且 `git` / `docker` 指令不夾帶多餘 `echo` 或管線，確保命中終端機白名單。
- **Frontend**：依序單獨執行 `npm --prefix frontend run format`、`npm --prefix frontend test`、`npm --prefix frontend run build`
- **Backend**：`mvn -f backend/pom.xml -B -q test`（本機無 JDK 時使用 `docker run --rm -v pulsetrade-m2:/root/.m2 -v "$PWD/backend":/w -w /w maven:3.9-eclipse-temurin-21 mvn -B -q test`）
- **Collector**：`collector/.venv/bin/python -m compileall -q collector/`
- **Docker**：`docker compose up --build -d`（**嚴禁執行 `docker compose down -v`**，以免清除 PostgreSQL 個人庫存資料）

## 4. 最高資安紅線
- **嚴禁 Hardcode 或輸出任何機密**：包含 API Key（Gemini / FinMind / Twelve Data）、富邦證券帳密、`.pfx` / `.p12` 憑證路徑與密碼、JWT Secret、個人真實股票庫存。
- 所有機密一律存於 `.env`（已被 `.gitignore` 排除），程式碼內僅能透過環境變數讀取。
- **前端防 XSS**：嚴禁使用未淨化的 `dangerouslySetInnerHTML`。
- 未經使用者明確同意，**嚴禁擅自執行 `git push`**。

## 5. 按需載入指引（節省 Token）
- 編輯 `frontend/src/**/*.{ts,tsx}` → 遵循 `frontend-architecture` 規範。
- 編輯 `backend/src/**/*.java` 或 `collector/**/*.py` → 遵循 `backend-collector-architecture` 規範。
- 準備提交 → 使用 `/git-commit`；驗收規格 → 使用 `/verify-spec`。
