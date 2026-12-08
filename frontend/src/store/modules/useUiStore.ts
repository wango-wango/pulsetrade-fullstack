import { useStore } from "../useStore";

export const useUiStore = () => ({
  activeTab: useStore((s) => s.activeTab),
  returnTab: useStore((s) => s.returnTab),
  colorMode: useStore((s) => s.colorMode),
  theme: useStore((s) => s.theme),
  learnMode: useStore((s) => s.learnMode),
  setActiveTab: useStore((s) => s.setActiveTab),
  setColorMode: useStore((s) => s.setColorMode),
  toggleColorMode: useStore((s) => s.toggleColorMode),
  setTheme: useStore((s) => s.setTheme),
  toggleTheme: useStore((s) => s.toggleTheme),
  setLearnMode: useStore((s) => s.setLearnMode),
  toggleLearnMode: useStore((s) => s.toggleLearnMode),
});
