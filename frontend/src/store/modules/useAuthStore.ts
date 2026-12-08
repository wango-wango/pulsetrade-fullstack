import { useStore } from "../useStore";

export const useAuthStore = () => ({
  authToken: useStore((s) => s.authToken),
  authRole: useStore((s) => s.authRole),
  authUsername: useStore((s) => s.authUsername),
  feedStatus: useStore((s) => s.feedStatus),
  setAuth: useStore((s) => s.setAuth),
  clearAuth: useStore((s) => s.clearAuth),
  setFeedStatus: useStore((s) => s.setFeedStatus),
});
