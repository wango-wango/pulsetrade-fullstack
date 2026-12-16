---
description: 執行推版前敏感資料安全掃描，並依 Conventional Commits 繁體中文規範產生 Commit Message（不自動 push）
---

# `/git-commit` — 推版前安全掃描與 Commit Message 產生器

執行本工作流時，請嚴格依序完成以下步驟（**未經使用者明確同意，嚴禁執行 `git push`**）：

## 步驟 1：分支檢查與敏感資料安全掃描（Hard Stop 阻斷機制）
1. 檢查 `git branch --show-current`：若目前位在 `main` 分支，**立刻提醒並切換至從 `develop` 切出的 `feature/<slug>`（或 `fix/<slug>`）分支**，禁止直接提交至 `main`。
2. 執行 `git status --short`、`git diff --cached`（若暫存區為空則檢查 `git diff`）以及 `git ls-files --others --exclude-standard`。
2. 嚴格掃描是否夾帶下列任一禁止項目：
   - **環境變數與私密憑證**：`.env`、`.env.*`（僅 `.env.example` 例外）、`*.pfx`、`*.p12`、`*.key`、`*.pem`、`*.crt`、`*.cer`。
   - **券商與第三方機密**：富邦 API 金鑰、身分證字號、帳密、JWT Secret、Gemini / FinMind / Twelve Data 真實 API Key、Token 或 Cookie。
   - **執行期日誌與個人庫存**：根目錄 `log/`、`logs/`、`collector/logs/`、資料庫匯出檔（`*.sql.local`、`*.dump`、`*.csv`、`*.xlsx`、`portfolio-*.json`）、個人真實持股清單、對帳單或測試截圖。
3. **Hard Stop**：若發現任何疑似外洩項目：
   - **立刻中止** `git commit` 與 `git push`。
   - 明確列出可疑檔案路徑與行號警告使用者（**切勿印出真實金鑰或密碼原文**）。
   - 協助執行 `git restore --staged <file>` 移出暫存區並補齊 `.gitignore`，重掃歸零後才可繼續。

## 步驟 2：產出 Conventional Commits 繁體中文 Commit Message
掃描完全通過後，檢視本次異動內容並依下列格式撰寫 Commit Message：

- **Header**：`<type>(<scope>): <subject>`（50～72 字元內，結尾不加句號）
  - `type`：`feat` | `fix` | `docs` | `style` | `refactor` | `perf` | `test` | `chore`
  - `scope`：`frontend` | `backend` | `collector` | `docs` | `docker` | `router` | `api` | `ui` | `skills` | `repo`
- **Body**（異動較大時必填）：空一行後以條列式繁體中文說明「修改了什麼（What）」與「為什麼這樣改（Why）」（技術專有名詞保留英文）。
- **Footer**（選填）：`BREAKING CHANGE:` 或關聯 Issue。

## 步驟 3：Atomic Commits、PR 到 `develop` 與人工確認
- 若本次異動跨越不同系統或性質（例如同時修改 `frontend/`、`backend/` 與 `docs/`），主動建議拆分為多個職責單一的 **Atomic Commits**，並分別列出建議的 `git add` 範圍與對應 Commit Message。
- 呈現掃描報告與 Commit Message 供使用者確認；未獲明確指示前**不可執行 `git push`**。
- 獲准推送 `feature/*` 分支後，同步產出指向 **`develop`** 的 GitHub Compare / PR 連結與完整 PR 描述（包含變更摘要、測試結果、驗收清單對照）。
