# [SPEC-XX] 需求名稱（請替換為具體功能標題）

- **狀態**：`Draft` | `In Progress` | `Verified`
- **建立日期**：`YYYY-MM-DD`
- **負責人 / 驗收人**：
- **關聯文件**：`docs/zh-TW/ARCHITECTURE.md`、`docs/zh-TW/API_SPEC.md`

---

## 1. 背景與目標（Why & What）
- **問題背景**：簡述目前痛點或使用者需求。
- **預期目標**：條列本次交付後系統應具備的核心能力與成功標準。

---

## 2. 修改範圍與目標檔案（Scope & Target Files）

| 層級 | 目標檔案 / 資源路徑 | 異動重點 |
| :--- | :--- | :--- |
| **Frontend** | `frontend/src/views/...`、`frontend/src/api/modules/...` | 新增／修改頁面、元件或 API 呼叫 |
| **Backend** | `backend/src/main/java/com/pulsetrade/...` | Controller / Service / Repository 邏輯 |
| **Redis** | `quote:vip:{symbol}` / `channel:quotes:vip` / 快取鍵 | 快取策略、TTL 或 Pub/Sub 通道變更（若無填 N/A） |
| **Database** | `backend/src/main/resources/db/migration/V*.sql` | Schema / Index / 資料異動（若無填 N/A） |
| **Collector** | `collector/fubon_bridge.py` | 採集器欄位或串流調整（若無填 N/A） |

---

## 3. 前置條件與測試環境設定（Prerequisites & Environment）
- **Docker 服務狀態**：`docker compose ps` 確認 `pulsetrade-postgres`、`pulsetrade-redis`、`pulsetrade-backend`、`pulsetrade-frontend` 皆為 `Healthy` / `Up`。
- **測試帳號與權限**：
  - 訪客（未登入）：預期僅能存取公開行情，私人庫存 API 必須回傳 `401 Unauthorized`。
  - 管理員（已登入 JWT `ROLE_ADMIN`）：可存取綁定個人 `user_id` 之庫存與交易資料。
- **Mock / 測試資料**：說明所需的單元測試 Mock、測試環境變數（不得寫入真實密碼或金鑰）。

---

## 4. 人機共讀驗收測試案例（Acceptance Checklist）

### 4.1 自動化驗證（Agent 執行）
- [ ] **AC-01（前端編譯與測試）**：`(cd frontend && npm run format && npm test && npm run build)` 以 `exit code 0` 通過。
- [ ] **AC-02（後端單元測試）**：Maven `mvn -B -q test` 全數通過。
- [ ] **AC-03（API 契約與權限）**：驗證核心端點回傳結構、HTTP 狀態碼與 RFC 7807 錯誤格式。

### 4.2 業務邏輯與邊界情境（Agent 比對 Diff ＋ 人工抽驗）
- [ ] **AC-04（正向流程）**：描述主要操作路徑與預期顯示結果。
- [ ] **AC-05（異常與降級）**：描述外部 API 逾時、無資料、未登入或 Sidecar 離線時的降級表現。
- [ ] **AC-06（資安與隱私）**：確認無 Hardcode 金鑰、無未淨化 `dangerouslySetInnerHTML`、無個人庫存外洩。

### 4.3 瀏覽器與視覺實測（人工確認）
- [ ] **UI-01（版面與響應式）**：於桌面版與窄視窗檢視無破版、文字未重疊。
- [ ] **UI-02（即時互動）**：圖表縮放、十字游標、分頁切換與主題（靛夜／日間、紅漲綠跌）正常運作。
