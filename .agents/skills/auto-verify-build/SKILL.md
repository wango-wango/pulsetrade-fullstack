---
name: auto-verify-build
description: >-
  Enforces automatic post-edit compilation, type-checking, unit testing, and
  production build verification across the PulseTrade full-stack monorepo
  (React 19 + Vite + Vitest frontend, Java 21 + Spring Boot 3.4.5 Maven
  backend, and Python collector). Activate this skill after any code edit and
  loop on fixes until every check passes with exit code 0 before ending the
  task. 每當修改本專案前後端或 Collector 程式碼、設定檔或測試時自動啟用，強制於終端機執行編譯、型別檢查、單元測試與建置驗證，並持續修復至全數通過（exit code 0）後才能結束任務。
---

# 自動編譯與測試驗證（PulseTrade）

每當您修改本專案的程式碼、設定檔或測試時，**必須**在結束任務前於終端機執行對應的格式化、編譯、型別檢查、單元測試與建置驗證。只要尚有任何檢查失敗，就**不得**宣告任務完成——必須先排查根因、修復問題並重跑整套驗證，直到所有檢查皆以 `exit code 0` 通過為止。

## 0. Terminal 指令執行規範（白名單相容）

- **禁止串接多個指令**：請勿使用 `&&`、`;` 或 `|` 串接多個指令；需要執行多個步驟時，一律拆分成獨立的單一指令逐次執行，以確保能正確命中終端機白名單。
- **保持指令結構單純**：執行 `docker`、`git`、`npm`、`mvn` 指令時，避免夾帶多餘的 `echo` 分隔符號或不必要的管線處理。

## 1. 異動範圍偵測（Scope Detection）

先判斷本次修改涵蓋 Monorepo 的哪些層級（例如透過 `git status --short`）：

- 修改 `frontend/` 底下檔案 → 執行 **Frontend 驗證**
- 修改 `backend/` 底下檔案 → 執行 **Backend 驗證**
- 修改 `collector/` 底下檔案 → 執行 **Collector 驗證**
- 修改 `docker-compose.yml`、`Dockerfile` 或跨前後端功能 → 同時執行 **Frontend** 與 **Backend** 驗證，並接續執行 **Docker Compose 部署確認**

## 2. 各層級驗證指令

### Frontend（`frontend/` — React 19、TypeScript ~5.6、Vite 6、Vitest 3）

從專案根目錄拆成獨立的單一指令依序執行（避免使用 `&&` 串接）：

```bash
npm --prefix frontend run format
```

```bash
npm --prefix frontend test
```

```bash
npm --prefix frontend run build
```

- `npm --prefix frontend run format`：執行 `prettier --write src` 統一排版格式。**請保留 Prettier 產生的所有排版變更，切勿還原。**
- `npm --prefix frontend test`：執行 `vitest run`，所有單元測試與元件測試皆須通過。
- `npm --prefix frontend run build`：執行 `tsc -b && vite build`，確認零 TypeScript 型別錯誤且生產環境打包成功。

### Backend（`backend/` — Java 21、Spring Boot 3.4.5、Maven）

若本機已安裝 JDK 21 與 Maven，請從專案根目錄以單一指令執行：

```bash
mvn -f backend/pom.xml -B -q test
```

若本機未安裝 Java / Maven，請改用快取 Volume `pulsetrade-m2` 的 Docker Maven 容器執行：

```bash
docker run --rm -v pulsetrade-m2:/root/.m2 -v "$PWD/backend":/w -w /w maven:3.9-eclipse-temurin-21 mvn -B -q test
```

若本次異動包含 `pom.xml`、Flyway migration（`src/main/resources/db/migration/`）或 Spring 設定檔（`application*.yml`），須額外驗證打包（本機可用 `mvn -f backend/pom.xml -B -q package -DskipTests`，或使用下方 Docker 指令）：

```bash
docker run --rm -v pulsetrade-m2:/root/.m2 -v "$PWD/backend":/w -w /w maven:3.9-eclipse-temurin-21 mvn -B -q package -DskipTests
```

### Python Sidecar Collector（`collector/`）

修改 `collector/` 底下任一 Python 檔案後，對整個資料夾進行語法編譯檢查：

```bash
collector/.venv/bin/python -m compileall -q collector/
```

若 `collector/` 底下存在 pytest 測試，一併執行（例如 `collector/.venv/bin/python -m pytest collector/`）並要求 `exit code 0`。

### Docker Compose 部署確認（異動執行期服務時）

```bash
docker compose up --build -d
docker compose ps
```

- 確認 4 個核心容器（`pulsetrade-postgres`、`pulsetrade-redis`、`pulsetrade-backend`、`pulsetrade-frontend`）皆處於 `Healthy` / `Up` 狀態。
- **最高安全紅線**：**絕對禁止**執行 `docker compose down -v`，否則會清除 `postgres_data` Volume 並導致使用者的私人庫存資料永久遺失。

## 3. 錯誤修復迴圈與熔斷機制（Fix-and-Retry Loop & Circuit Breaker）

1. 依異動範圍執行對應層級的所有驗證指令。
2. 若任一指令回傳非 `0` 結束碼，**先判斷是否屬於外部環境阻斷**（例如：Docker daemon 未啟動、缺少 `.env` 必要環境變數、本機 venv 遺失或無法連線至套件來源）：
   - 若屬外部環境問題，**立刻停止修改程式碼**，直接向使用者回報具體阻斷原因與排除方式。
3. 若屬程式碼、型別或測試錯誤：
   - 仔細閱讀編譯錯誤訊息、Stack Trace 或失敗的測試斷言。
   - 修正根本原因（**嚴禁**為了讓測試通過而弱化、跳過或刪除既有的有效測試斷言）。
   - 重新執行該層級的完整驗證流程。
4. **最大重試上限（Circuit Breaker）**：針對**同一錯誤最多嘗試修復 3 次**。若第 3 次仍無法通過，必須立刻停止改碼，向使用者回報根本原因、已嘗試的修復方式與完整錯誤輸出，避免陷入無窮迴圈。
5. 唯有所有適用檢查全部以 `exit code 0` 通過後，才可整理變更摘要並結束任務。

## 4. 最終回覆與機密保護要求

- 如實回報實際執行的指令與驗證結果（包含測試通過數、建置狀態、容器健康狀態）。
- **嚴禁**在最後一次改碼後未實際重跑驗證就宣稱已通過。
- **嚴禁**在終端機輸出、日誌或回覆中印出 `.env` 內的任何金鑰與密碼，亦不得將私密憑證（`*.pfx`、`*.p12`、`*.key`）或個人庫存資料提交至 Git。
