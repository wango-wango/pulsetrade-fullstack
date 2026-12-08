/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "rgb(var(--bg-app) / <alpha-value>)",
        sidebar: "rgb(var(--bg-sidebar) / <alpha-value>)",
        panel: "rgb(var(--bg-card) / <alpha-value>)",
        elevated: "rgb(var(--bg-elevated) / <alpha-value>)",
        line: "rgb(var(--border-line) / <alpha-value>)",
        accent: "rgb(var(--accent) / <alpha-value>)",
        accentSoft: "rgb(var(--accent-soft) / <alpha-value>)",
        ink: "rgb(var(--text-primary) / <alpha-value>)",
        muted: "rgb(var(--text-muted) / <alpha-value>)",
        up: "rgb(var(--color-up) / <alpha-value>)",
        down: "rgb(var(--color-down) / <alpha-value>)",
      },
      fontFamily: {
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
      boxShadow: {
        card: "0 8px 30px -12px rgba(4, 7, 22, 0.55), inset 0 1px 0 0 rgba(124, 140, 248, 0.08)",
        "card-light":
          "0 6px 24px -10px rgba(30, 41, 82, 0.12), inset 0 1px 0 0 rgba(255, 255, 255, 0.9)",
      },
    },
  },
  plugins: [],
};
