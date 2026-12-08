# PulseTrade Python Quote Collector（富邦新一代 Fubon Neo API Sidecar）

本目錄為 **Sidecar（邊車）報價採集服務**，使用官方 `fubon-neo` Python SDK 訂閱台股逐筆成交（`trades`）與五檔委託簿（`books`），轉換為標準化 JSON 後寫入 Redis（`quote:vip:{symbol}`、`channel:quotes:vip`），並每 2 秒刷新心跳鍵 `heartbeat:fubon_neo`（TTL 5 秒）供 Java 後端判斷連線狀態。

## 安裝與執行

1. 建立虛擬環境並安裝依賴：
   ```bash
   cd collector
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```
2. 在專案根目錄 `.env` 填入富邦帳號與憑證設定（`.env` 與 `*.pfx` 皆已加入 `.gitignore`，不會被提交）：
   ```env
   FUBON_ID=你的身分證字號
   FUBON_PASSWORD=你的富邦登入密碼
   FUBON_CERT_PATH=/絕對路徑/你的憑證.pfx
   FUBON_CERT_PASSWORD=你的憑證密碼
   FUBON_SYMBOLS=2330.TW,0050.TW,2317.TW,2454.TW,6488.TWO
   ```
3. 先用 `--dry-run` 驗證 Redis 與 Java 5 秒降級管線（不需憑證）：
   ```bash
   python fubon_bridge.py --dry-run
   ```
4. 正式連線富邦即時行情：
   ```bash
   python fubon_bridge.py
   ```
