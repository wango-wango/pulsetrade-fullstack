import { useStore } from "../useStore";

export const useAuthStore = () => ({
  authToken: useStore((s) => s.authToken),
  authRole: useStore((s) => s.authRole),
  authUsername: useStore((s) => s.authUsername),
  authReady: useStore((s) => s.authReady),
  feedStatus: useStore((s) => s.feedStatus),
  setAuth: useStore((s) => s.setAuth),
  clearAuth: useStore((s) => s.clearAuth),
  setAuthReady: useStore((s) => s.setAuthReady),
  setFeedStatus: useStore((s) => s.setFeedStatus),
});
