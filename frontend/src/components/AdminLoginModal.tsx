import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { ApiError, api } from "../lib/api";
import { fmtTime } from "../lib/format";
import { quoteBuffer } from "../lib/quoteBuffer";
import { useStore } from "../store/useStore";

export interface AdminLoginModalProps {
  open: boolean;
  onClose: () => void;
}

export function AdminLoginModal({ open, onClose }: AdminLoginModalProps) {
  const authRole = useStore((s) => s.authRole);
  const authUsername = useStore((s) => s.authUsername);
  const feedStatus = useStore((s) => s.feedStatus);
  const selected = useStore((s) => s.selected);
  const setAuth = useStore((s) => s.setAuth);
  const clearAuth = useStore((s) => s.clearAuth);
  const setFeedStatus = useStore((s) => s.setFeedStatus);

  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const isAdmin = authRole === "ROLE_ADMIN";

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    const user = username.trim();
    if (!user || !password) {
      setError("請輸入帳號與密碼");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await api.login(user, password);
      setAuth(res.token, res.username, res.role);
      setPassword("");
      // Immediately refresh feed status & current selected quote with VIP token
      api
        .feedStatus()
        .then(setFeedStatus)
        .catch(() => undefined);
      if (selected) {
        api
          .quote(selected)
          .then((q) => quoteBuffer.push(q, { resetSeq: true }))
          .catch(() => undefined);
      }
      onClose();
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        setError("帳號或密碼錯誤，請重新確認");
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("登入失敗，請稍後再試");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = () => {
    clearAuth();
    api
      .feedStatus()
      .then(setFeedStatus)
      .catch(() => undefined);
    if (selected) {
      api
        .quote(selected)
        .then((q) => quoteBuffer.push(q, { resetSeq: true }))
        .catch(() => undefined);
    }
    onClose();
  };

  const activeSourceLabel =
    feedStatus?.activeSource === "FUBON_NEO"
      ? "富邦新一代 VIP 即時串流"
      : feedStatus?.activeSource === "FALLBACK_PUBLIC"
        ? "公開行情（Sidecar 離線降級中）"
        : "TWSE / TPEx 公開行情";

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-login-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="card-surface w-full max-w-md overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div>
            <h2
              id="admin-login-modal-title"
              className="text-base font-extrabold tracking-tight text-ink"
            >
              {isAdmin ? "VIP 即時行情狀態" : "VIP 管理員登入"}
            </h2>
            <p className="mt-0.5 text-[11px] text-muted">
              {isAdmin
                ? "已啟用 RBAC 專屬行情頻道與自動降級保護"
                : "登入 ROLE_ADMIN 以啟用富邦新一代（Fubon Neo）即時報價與五檔"}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="關閉視窗"
            className="rounded-lg p-1.5 text-muted transition hover:bg-elevated hover:text-ink"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="space-y-4 px-5 py-4">
          {isAdmin ? (
            <>
              <div className="space-y-2.5 rounded-xl border border-line bg-elevated/70 p-3.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-muted">目前身分</span>
                  <span className="inline-flex items-center gap-1.5 font-semibold text-ink">
                    <span>{authUsername ?? "admin"}</span>
                    <span className="rounded-md bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                      ROLE_ADMIN
                    </span>
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-muted">目前行情來源</span>
                  <span
                    className={`font-semibold ${
                      feedStatus?.activeSource === "FUBON_NEO"
                        ? "text-emerald-300"
                        : "text-amber-300"
                    }`}
                  >
                    {activeSourceLabel}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-muted">富邦 Sidecar 狀態</span>
                  <span className="inline-flex items-center gap-1.5 font-medium text-ink">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        feedStatus?.fubonAlive
                          ? "bg-emerald-400"
                          : "bg-amber-400"
                      }`}
                    />
                    {feedStatus?.fubonAlive ? "連線正常" : "離線（待機中）"}
                  </span>
                </div>

                <div className="flex items-center justify-between">
                  <span className="text-muted">最後心跳時間</span>
                  <span className="tabular font-mono text-ink">
                    {feedStatus?.lastHeartbeat
                      ? fmtTime(feedStatus.lastHeartbeat)
                      : "尚無心跳紀錄"}
                  </span>
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-muted">
                系統每 5 秒自動偵測本地 Python Sidecar 心跳：Sidecar
                上線時自動推送富邦新一代（Fubon Neo）
                即時報價與五檔，離線時無縫降級為公開行情。
              </p>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-line bg-elevated px-3.5 py-2 text-xs font-medium text-ink transition hover:border-accent/60"
                >
                  關閉
                </button>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3.5 py-2 text-xs font-semibold text-rose-300 transition hover:bg-rose-500/25"
                >
                  登出切回訪客模式
                </button>
              </div>
            </>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="rounded-xl border border-accent/25 bg-accent/10 px-3.5 py-2.5 text-[11px] leading-relaxed text-muted">
                <span className="font-semibold text-ink">
                  RBAC 權限路由說明：
                </span>
                登入管理員後，WebSocket 將切換至專屬 VIP 頻道（
                <code className="font-mono text-accent">
                  /topic/quotes/vip/*
                </code>
                ），優先接收富邦新一代（Fubon Neo）即時報價；若 Sidecar
                離線，系統將於 5 秒內自動降級回公開行情，確保看盤不中斷。
              </div>

              <div className="space-y-3">
                <div>
                  <label
                    htmlFor="admin-username"
                    className="mb-1 block text-xs font-medium text-ink"
                  >
                    管理員帳號
                  </label>
                  <input
                    id="admin-username"
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="admin"
                    autoComplete="username"
                    autoFocus
                    className="w-full rounded-xl border border-line bg-elevated px-3 py-2 text-xs text-ink outline-none placeholder:text-muted focus:border-accent"
                  />
                </div>

                <div>
                  <label
                    htmlFor="admin-password"
                    className="mb-1 block text-xs font-medium text-ink"
                  >
                    密碼
                  </label>
                  <input
                    id="admin-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="請輸入管理員密碼"
                    autoComplete="current-password"
                    className="w-full rounded-xl border border-line bg-elevated px-3 py-2 text-xs text-ink outline-none placeholder:text-muted focus:border-accent"
                  />
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-xs text-rose-300"
                >
                  {error}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-line bg-elevated px-3.5 py-2 text-xs font-medium text-ink transition hover:border-accent/60"
                >
                  取消
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-accentSoft disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {submitting ? "驗證中…" : "登入 VIP 模式"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}
