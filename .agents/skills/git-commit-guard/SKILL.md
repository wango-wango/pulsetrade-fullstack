---
name: git-commit-guard
description: >-
  Enforces pre-commit and pre-push sensitive data security scanning (blocking
  .env secrets, broker certificates/API keys, SDK logs, and personal stock
  portfolio/trade records) and standardized Traditional Chinese Conventional
  Commits message guidelines. Activate automatically before running git add,
  git commit, git push, or drafting any Commit Message. 每當執行 git add、
  git commit、git push 或撰寫 Commit Message 前自動啟用，強制掃描並阻斷任何
  機密憑證、API 金鑰、SDK 日誌或個人真實股票庫存外洩，並依 Conventional
  Commits 繁體中文規範撰寫標準 Commit Message。
---

# Git 安全檢查與 Commit 規範（Git Commit Guard）

每次執行 `git add`、`git commit`、`git push`，或協助撰寫 Commit Message 前，**必須**嚴格執行以下兩大機制。未經使用者明確同意，**不得**擅自執行 `git push`。

---

## 0. Terminal 指令執行規範（白名單相容）

- **禁止串接多個指令**：請勿使用 `&&`、`;` 或 `|` 串接多個指令。需要執行多個步驟時（例如 `git fetch` 後再 `git log`，或 `git add` 後再 `git commit`），一律拆分成獨立的單一指令逐次執行，以確保能正確命中終端機白名單。
- **保持指令結構單純**：執行 `git` 或 `docker` 指令時，維持單純結構，避免夾帶多餘的 `echo` 分隔符號或不必要的管線處理。

---

## 1. 推版前敏感資料安全掃描（Pre-Commit & Pre-Push Security Guard）

在暫存、提交或推送任何變更前，必須先檢視 `git status --short`、`git diff --cached`（或 `git diff`）以及即將被納入追蹤的檔案清單，確認下列敏感資料**絕對不會**進入版本控制：

### 1.1 環境變數、私密憑證與日誌
- 環境設定檔：`.env`、`.env.*`（僅允許不含真實金鑰的 `.env.example`）。
- 數位憑證與金鑰：`*.pfx`、`*.p12`、`*.key`、`*.pem`、`*.crt`、`*.cer`。
- 機密憑證內容：券商 API Key、身分證字號、帳號密碼、JWT Secret、OAuth Token、Cookie 或第三方 API 金鑰（如 Gemini / FinMind / Twelve Data 真實金鑰）。
- 執行期日誌：根目錄 `log/`、`logs/` 與 `collector/logs/`（特別注意富邦 SDK 產生的 `client.log.YYYYMMDD`、`notify.log.YYYYMMDD` 等含個資日誌）。

### 1.2 個人真實股票庫存與交易資料
- 確認專案目錄中**不存在**任何資料庫匯出檔或本地備份檔：`*.sql.local`、`*.dump`、`portfolio-*.json`、`portfolio-*.csv`、`*.xlsx`。
- 確認程式碼、SQL migration 與測試檔中**沒有**硬編碼個人真實持股清單、股數、均價、對帳單或個人截圖（個人庫存僅能存在於本機 Docker `postgres_data` Volume 中，並綁定登入帳號隔離）。
- 確認 `.gitignore` 已完整涵蓋上述所有敏感路徑。

### 1.3 安全阻斷機制（Hard Stop）
- 只要掃描出任何疑似機密、API 金鑰、個資日誌或個人真實庫存資料：
  1. **立刻中止** `git commit` / `git push`。
  2. 明確列出可疑檔案路徑與行號警告使用者（**不得**把真實密碼或完整金鑰印出）。
  3. 協助將檔案移出暫存區（`git restore --staged <file>`）並補齊 `.gitignore` 規則，重掃確認歸零後才可繼續。

---

## 2. Git Commit Message 撰寫規範

遵循 Conventional Commits 繁體中文標準（參考 [git-commit-message-guideline](https://hackmd.io/@dh46tw/git-commit-message-guideline)）：

### 2.1 標準格式
```text
<type>(<scope>): <subject>

- <修改了什麼（What）與為什麼這樣改（Why）>
- <條列式補充關鍵異動>

<footer>
```

### 2.2 標題（Header）規範
- 格式：`<type>(<scope>): <subject>`
- 長度控制在 **50～72 字元以內**，簡潔明確，**結尾不加句號**。
- **常用 `type` 定義**：
  - `feat`：新增功能
  - `fix`：修補 Bug
  - `docs`：文件或 Skill 規範調整（如 `README.md`、`docs/`、`.agents/skills/`）
  - `style`：不影響程式邏輯的格式排版（如 Prettier 縮排、空白調整）
  - `refactor`：重構程式碼架構（既非新功能也非修 Bug）
  - `perf`：效能優化
  - `test`：新增或修改測試
  - `chore`：建置工具、套件相依、Docker 或設定檔變動
- **`scope` 範圍標註**：明確指出影響的模組，例如 `frontend`、`router`、`api`、`ui`、`store`、`backend`、`collector`、`skills`、`docker`、`repo`。

### 2.3 內文（Body）與頁尾（Footer）規範
- **內文（Body）**：當變更幅度較大或跨越數個檔案時**必須填寫**。與標題空一行，以條列式繁體中文說明「修改了什麼」與「為什麼這樣改」（技術專有名詞與檔名保留英文）。
- **頁尾（Footer，選填）**：僅在有破壞性變更（`BREAKING CHANGE: <說明>`）或關聯 Issue（`Closes #<編號>`）時填寫。

### 2.4 Atomic Commits（原子提交）原則
- 若工作區同時包含不同性質的變更（例如「建立 Agent Skills 文件」與「前端架構重構」），應主動建議使用者拆分為多個職責單一的 Atomic Commits，並分別提供對應的 `git add` 範圍與 Commit Message。
