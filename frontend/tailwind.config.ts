import type { Config } from "tailwindcss";

// Editorial design system with explicit semantic tokens. `theme.colors` is replaced (not extended),
// so Tailwind's default palette is not available and no default colour name is redefined.
// paper = surfaces · ink = text & hairlines · indigo = interactive · vermilion = critical
// moss = verified / caught · ochre = caution / review cost
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    colors: {
      transparent: "transparent",
      current: "currentColor",
      white: "#FFFFFF",
      paper: { 50: "#FDFCF9", 100: "#F8F7F3", 200: "#F1EEE6" },
      ink: { 200: "#E4E0D5", 300: "#CFC9BA", 400: "#6F695D", 600: "#57534A", 800: "#2C2A26", 950: "#161513" },
      indigo: { 50: "#EDF2F6", 600: "#2B4C6B", 700: "#1F3952" },
      vermilion: { 50: "#FBF1EF", 600: "#B83B2A" },
      moss: { 50: "#EEF4F0", 700: "#2D5A43" },
      ochre: { 50: "#FAF4E8", 700: "#8F611E" },
    },
    extend: {
      fontFamily: {
        serif: ["var(--font-editorial-serif)", "Georgia", "serif"],
        sans: ["var(--font-ui-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-code-mono)", "ui-monospace", "monospace"],
      },
      maxWidth: { reading: "62ch" },
      borderRadius: { DEFAULT: "2px", sm: "2px", md: "2px", lg: "2px" },
    },
  },
  plugins: [],
};

export default config;
