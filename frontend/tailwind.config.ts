import type { Config } from "tailwindcss";

// Japanese editorial design system. Explicit semantic tokens only; default Tailwind palettes are not used.
// washi = paper surfaces · sumi = ink & hairlines · ai = aizome indigo (interactive) · shu = vermilion (critical)
// matcha = verified / caught · kincha = caution / review cost
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        washi: { 50: "#FDFCF9", 100: "#F8F7F3", 200: "#F1EEE6" },
        sumi: { 200: "#E4E0D5", 300: "#CFC9BA", 400: "#6F695D", 600: "#57534A", 800: "#2C2A26", 950: "#161513" },
        ai: { 50: "#EDF2F6", 600: "#2B4C6B", 700: "#1F3952" },
        shu: { 50: "#FBF1EF", 600: "#B83B2A" },
        matcha: { 50: "#EEF4F0", 700: "#2D5A43" },
        kincha: { 50: "#FAF4E8", 700: "#8F611E" },
      },
      fontFamily: {
        serif: ["var(--font-mincho)", "Georgia", "serif"],
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        mono: ["var(--font-mono)", "ui-monospace", "monospace"],
      },
      maxWidth: { reading: "62ch" },
      borderRadius: { DEFAULT: "2px", sm: "2px", md: "2px", lg: "2px" },
    },
  },
  plugins: [],
};

export default config;
