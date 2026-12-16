import type { Config } from "tailwindcss";

// Japanese palette mapped onto the existing class names, so every component re-themes at once.
// slate → sumi ink on washi · indigo → ai (藍) · rose → shu (朱) · emerald → matcha · amber → kincha (金茶)
const sumi = { 50: "#faf8f3", 100: "#f2eee5", 200: "#e4ded1", 300: "#cfc7b7", 400: "#a39b8c", 500: "#7a7366", 600: "#5c564c", 700: "#45403a", 800: "#2f2c28", 900: "#22201d", 950: "#161513" };
const ai = { 50: "#eef2f6", 100: "#dbe3ec", 200: "#b7c6d8", 300: "#8aa2bd", 400: "#5f7d9f", 500: "#3f5f84", 600: "#2e4a6c", 700: "#233b58", 800: "#1b2e45", 900: "#142335", 950: "#0d1724" };
const shu = { 50: "#fbf1ee", 100: "#f6e0d9", 200: "#ecbfb2", 300: "#df9682", 400: "#d06e55", 500: "#c0533a", 600: "#a8432d", 700: "#8c3726", 800: "#6f2d20", 900: "#55241a", 950: "#33150f" };
const matcha = { 50: "#f2f4ec", 100: "#e3e8d6", 200: "#c8d2ae", 300: "#a8b882", 400: "#8a9d5e", 500: "#6f8446", 600: "#576a37", 700: "#45542d", 800: "#374326", 900: "#2c361f", 950: "#181e10" };
const kincha = { 50: "#fbf5ea", 100: "#f4e7cc", 200: "#e8cf9c", 300: "#d9b26a", 400: "#c99848", 500: "#b07e33", 600: "#94672a", 700: "#775124", 800: "#5e4020", 900: "#4b341b", 950: "#2a1c0d" };

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: { slate: sumi, zinc: sumi, gray: sumi, indigo: ai, rose: shu, red: shu, emerald: matcha, green: matcha, amber: kincha },
      fontFamily: {
        sans: ["ui-sans-serif", "system-ui", "-apple-system", "Hiragino Sans", "Segoe UI", "sans-serif"],
        serif: ["Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", "Georgia", "serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
