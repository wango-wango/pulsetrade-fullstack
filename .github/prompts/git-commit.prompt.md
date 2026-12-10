---
mode: agent
description: 執行推版前敏感資料安全掃描，並依 Conventional Commits 繁體中文規範產生 Commit Message（不自動 push）
---

請執行推版前敏感資料安全掃描並產生標準 Commit Message，嚴格遵循以下步驟（**未經使用者明確同意，嚴禁執行 `git push`**）：

1. **安全掃描（Hard Stop）**：
   - 檢查 `git status --short`、`git diff --cached`（或 `git diff`）及未追蹤檔案。
   - 若偵測到 `.env`（`.env.example` 除外）、`*.pfx`/`*.p12`/`*.key`/`*.pem`/`*.crt`、富邦 API 金鑰/日誌（`log/`）、個人帳號密碼、真實 API Key 或個人股票庫存/匯出檔（`*.dump`/`*.csv`/`*.xlsx`/`portfolio-*.json`），**立刻中止提交**，列出可疑路徑與行號警告使用者，並協助移出暫存區與更新 `.gitignore`。
2. **撰寫 Conventional Commits（繁體中文）**：
   - Header：`<type>(<scope>): <subject>`（50～72 字元，結尾不加句號；`scope` 如 `frontend`、`backend`、`collector`、`docs`、`docker`）。
   - Body：空一行後以條列式說明 What 與 Why。
   - 若跨越前後端或不同性質異動，主動建議拆分為多個 Atomic Commits 並分別提供 `git add` 範圍與 Commit Message。
3. 將掃描結果與建議的 Commit Message 呈現給使用者確認，未經同意不得執行 `git push`。
