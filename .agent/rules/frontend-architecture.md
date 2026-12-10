---
trigger: glob
globs: frontend/src/**/*.{ts,tsx}
---

# 前端架構與風格規範（Frontend Architecture）

套用範圍：`frontend/src/**/*.{ts,tsx}`

## 1. 程式碼風格鐵律
- **全面使用箭頭函式**：所有 React 元件、Custom Hooks、事件處理器、Zustand Actions 與工具函式一律使用 `const fn = () => { ... }`，禁止傳統 `function` 宣告（除非有明確 Hoisting 需求並附註解）。
- **非同步一律 `async / await` + `try / catch`**：所有 REST API 呼叫與狀態載入皆須使用 `async / await` 搭配 `try / catch`，**禁止 `.then().catch()` 鏈式呼叫**。

## 2. 網路請求與即時行情渲染
- **禁止裸 `fetch()`**：所有 HTTP 請求一律透過 `frontend/src/api/request.ts`（`apiInterceptors(method, url, data)`，內含 JWT Bearer Token 自動注入與 RFC 7807 `ApiError` 統一攔截）與 `frontend/src/api/modules/*.api.ts` 發送。
- **WebSocket 與高頻批次渲染**：即時行情訂閱統一透過 `frontend/src/lib/realtime.ts`（STOMP Client）與 `frontend/src/hooks/useRealtime.ts`，高頻報價更新必須經由 `frontend/src/lib/quoteBuffer.ts` 進行 `requestAnimationFrame` Render Batching（每幀至多一次 Zustand commit）。

## 3. 模組化目錄職責
- `views/{market,stock,portfolio,workbench}/`：系統業務頁面，僅負責版面編排與資料串接。
- `components/ui/`：原子 UI 元件（`Button`、`Card`、`Badge` 等），以 `variant`/`size` 控制外觀，禁止在頁面重複複製相同 Tailwind 樣式。
- `components/layout/`：全域骨架（`MainLayout`、`Sidebar`、`TopBar`、`SubNavBars`）。
- `router/modules/`：各領域獨立路由設定，由 `router/index.tsx` 彙整；`App.tsx` 保持極簡。
- `hooks/`：綁定 React 狀態與生命週期的 `use*.ts` Custom Hooks。
- `store/modules/`：依系統切分的 Zustand Store Hooks。
- `lib/`：純 TS 看盤領域核心模組（指標、STOMP、緩衝、匯出）；`utils/`：無狀態跨專案純工具函式。

## 4. 資安與驗證
- 嚴禁使用未淨化的 `dangerouslySetInnerHTML`。
- 修改完成後必跑：`(cd frontend && npm run format && npm test && npm run build)`，保留 Prettier 排版結果並確認零錯誤。
