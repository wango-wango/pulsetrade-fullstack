---
name: frontend-architecture
description: >-
  Enforces the PulseTrade React + TypeScript frontend architecture, Arrow
  Function and async/await coding standards, feature-modular directory layout
  (views, router, api, store, hooks, lib, utils, components/ui,
  components/layout), and unified Axios apiInterceptors pattern. Activate
  whenever creating or modifying any frontend page, component, API call,
  Zustand store, hook, or route. 每當新增或修改前端頁面、元件、API 請求、
  狀態管理（Store）、Hook、業務模組或路由時自動啟用，強制遵循箭頭函式、
  async/await、功能模組化目錄架構、Axios 統一攔截器與 UI 原子元件抽離規範。
---

# 前端架構與開發規範（PulseTrade Frontend Architecture）

本規範定義 `frontend/src/` 的程式碼風格、模組化目錄架構、Axios 統一請求攔截器、路由拆分與共用 UI 元件設計原則。凡新增或重構前端程式碼，皆須嚴格遵守下列鐵律。

---

## 1. 程式碼風格鐵律

### 1.1 一律使用箭頭函式（Arrow Function）
- 所有一般函式、React 元件、自訂 Hook、事件處理器與工具函式，**一律使用箭頭函式**（`const fn = () => { ... }`）。
- **禁止**使用傳統 `function Foo() {}` 宣告式寫法（僅在極少數必須仰賴函式提升 Hoisting 或第三方型別強制要求時例外，並須加上註解說明）。

```tsx
// ✅ 正確
export const StockCard = ({ symbol }: StockCardProps) => {
  const handleClick = () => {
    // ...
  };
  return <Card onClick={handleClick}>{symbol}</Card>;
};

// ❌ 禁止
export function StockCard({ symbol }: StockCardProps) {
  function handleClick() {}
  return <div onClick={handleClick}>{symbol}</div>;
}
```

### 1.2 非同步操作一律使用 `async / await` + `try / catch`
- 所有 API 呼叫、非同步流程控制與 Effect 內的非同步載入，**一律使用 `async / await` 搭配 `try / catch`**。
- **禁止**使用 `.then().catch().finally()` 鏈式呼叫。

```ts
// ✅ 正確
const loadPortfolio = async () => {
  setLoading(true);
  try {
    const data = await portfolioApi.getSummary();
    setPortfolio(data);
  } catch (err) {
    setError(err instanceof Error ? err.message : "載入失敗");
  } finally {
    setLoading(false);
  }
};

// ❌ 禁止
api.portfolio().then(setPortfolio).catch(setError).finally(() => setLoading(false));
```

---

## 2. 功能模組化目錄架構

嚴禁將所有頁面平鋪塞在 `components/` 或把所有路由條件判斷堆疊在 `App.tsx`。必須依「系統 / 業務功能」分層與模組化：

```text
frontend/src/
├── assets/
│   └── styles/             # 全域樣式、Tailwind 擴充設定與少數客製化 CSS/SCSS
├── components/             # 全域共用元件（嚴禁放業務頁面）
│   ├── ui/                 # 基礎 UI 原子元件（Button, Card, Input, Badge, Modal 等）
│   └── layout/             # 全域版面骨架（Sidebar, TopBar, SubNavBars, MainLayout 等）
├── views/                  # 各系統與功能頁面（按系統分類，再細分父層與子層）
│   ├── market/             # 行情中心系統（MarketOverviewPage, HeavyweightsPage, SectorFlowsPage, WarRoomPage, ReportsPage）
│   ├── stock/              # 個股分析系統（LivePage, OverviewPage, MomentumPage, FundamentalsPage, ValuationPage, ChipsPage, StockDetail）
│   ├── portfolio/          # 投資組合與自選系統（PortfolioPage, PortfolioHealthPanel, PortfolioInsightsCards, Watchlist）
│   └── workbench/          # 工作台與學習中心（WorkbenchPage, AcademyPage）
├── router/                 # 路由管理（類似 Vue Router 模組化設計）
│   ├── index.tsx           # 主路由入口，彙整各系統子路由與 Layout
│   └── modules/            # 各系統獨立路由設定檔（market.routes.tsx, stock.routes.tsx, portfolio.routes.tsx, workbench.routes.tsx）
├── api/                    # Axios 實體與 API 請求封裝
│   ├── request.ts          # 建立 axios instance、request/response 攔截器、統一封裝 apiInterceptors(method, url, data)
│   └── modules/            # 依系統功能拆分的 API 模組（auth.api.ts, market.api.ts, stock.api.ts, portfolio.api.ts, watchlist.api.ts, report.api.ts）
├── store/                  # 狀態管理（依系統功能拆分為獨立 Store，禁止全部塞進單一超大檔案）
│   └── modules/            # useAuthStore.ts, useMarketStore.ts, useStockStore.ts, usePortfolioStore.ts, useUiStore.ts
├── hooks/                  # React Custom Hooks（use*.ts 開頭、綁定 React 狀態與生命週期的邏輯，如 useRealtime.ts, useStockData.ts；檔案變多時可依系統分資料夾）
├── lib/                    # 看盤領域核心業務模組、即時串流控制與演算法（如 indicators.ts、quoteBuffer.ts、realtime.ts、exportReport.ts 等；檔案變多時可依系統分資料夾）
└── utils/                  # 無狀態、跨專案通用的純工具函式庫（如 format.ts 日期與數字格式化、漲跌顏色判斷等）
```

### 目錄職責邊界（`api/` vs `lib/` vs `utils/`，不另設 `services/`）
- **`api/`**：專責處理 HTTP 請求、Axios 實體與攔截器（`request.ts`）以及各系統 API 端點模組（`modules/*.api.ts`），統一承接原本的 `lib/api.ts`，不混雜 UI 或業務運算。
- **`lib/`**（搭配頂層 `hooks/`）：存放看盤領域的核心業務模組、即時串流控制與 Custom Hooks（例如 `indicators.ts`、`quoteBuffer.ts`、`realtime.ts`、`exportReport.ts`、`useRealtime.ts`、`useStockData.ts` 等；檔案變多時可依系統切分子資料夾）。不另外設立 `services/` 以避免與 `lib/` 功能重疊。
- **`utils/`**：只放無狀態、跨專案通用的純工具函式（例如 `format.ts` 的日期與金融數字格式化、紅綠漲跌 class 判斷），不涉及任何領域狀態或副作用。

---

## 3. Axios 統一攔截器模式（`src/api/request.ts`）

所有 HTTP 請求皆須透過 `src/api/request.ts` 發送，嚴禁在頁面或元件內直接呼叫裸 `fetch()` 或自行 `new axios()`：

1. **獨立實體**：使用 `axios.create({ baseURL, timeout })` 建立專屬 HTTP client。
2. **Request 攔截器（`interceptors.request`）**：
   - 自動從 Auth Store / `sessionStorage` 讀取 JWT Token，注入 `Authorization: Bearer <token>` 與 `Content-Type: application/json`。
3. **Response 攔截器（`interceptors.response`）**：
   - 統一處理 HTTP `2xx` 成功回應並直接回傳解析後的資料（`response.data`）。
   - 統一攔截非 `2xx` 錯誤，解析後端 RFC 7807 `ProblemDetail`（`detail` / `title`），拋出標準化 `ApiError(status, message)`。
4. **統一入口函式 `apiInterceptors(method, url, data)`**：
   - `get`：透過 `{ params: data }` 傳遞查詢參數。
   - `post` / `put` / `patch`：透過 request body 傳遞 `data`。
   - `delete`：視需求透過 `{ data }` 傳遞 payload。
   - 各 `api/modules/*.api.ts` 函式一律使用 `async / await` 呼叫 `apiInterceptors<T>(...)`。

```ts
export const apiInterceptors = async <T>(
  method: HttpMethod,
  url: string,
  data?: unknown,
): Promise<T> => {
  try {
    switch (method) {
      case "get":
        return await http.get<never, T>(url, { params: data });
      case "post":
        return await http.post<never, T>(url, data);
      case "put":
        return await http.put<never, T>(url, data);
      case "patch":
        return await http.patch<never, T>(url, data);
      case "delete":
        return await http.delete<never, T>(url, { data });
    }
  } catch (error) {
    throw toApiError(error);
  }
};
```

---

## 4. 共用 UI 元件與樣式原則（`src/components/ui/`）

- **頁面只負責編排與串接**：`views/` 底下的頁面只負責資料載入、狀態組合與版面結構。
- **重複樣式必須抽離**：按鈕、卡片、標籤、輸入框、彈窗等重複出現的 Tailwind class 組合，必須抽離至 `components/ui/`（如 `Button`、`Card`、`Badge`、`Input`、`Modal`），並透過 `variant`、`size`、`className` 等 Props 控制變化。
- **禁止複製貼上樣式**：禁止在多個頁面反覆手寫同一組 `rounded-xl bg-accent px-3.5 py-2 text-xs font-bold text-white ...` 按鈕樣式。

---

## 5. 路由模組化規範（`src/router/`）

- `App.tsx` 必須保持極簡，僅負責掛載全域 Provider / `<AppRouter />`。
- 各大系統路由拆分至 `router/modules/*.routes.tsx`（回傳 `RouteObject[]`），由 `router/index.tsx` 統一組裝至 `<MainLayout />` 底下。
- 新增頁面時，先在對應 `views/<domain>/` 建立頁面元件，再於對應 `router/modules/<domain>.routes.tsx` 註冊路由，不得將頁面直接塞進 `App.tsx`。

---

## 6. 變更完成後置檢查

每次依本規範新增或重構前端程式碼後，必須自動觸發 **`auto-verify-build`** Skill 執行：

```bash
(cd frontend && npm run format && npm test && npm run build)
```

確保格式化、Vitest 測試與 `tsc -b && vite build` 全部通過（`exit code 0`）後，才可結束任務。
