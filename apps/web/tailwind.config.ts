import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        obsidian: {
          950: "#090B0E",
          900: "#0E1116",
          850: "#141922",
          800: "#1B212D",
          700: "#262E3D",
        },
        mint: {
          400: "#4ADEA8",
          500: "#2BC48A",
          600: "#1E9E6E",
        },
        amber: {
          400: "#F5B841",
        },
        crimson: {
          400: "#F06A6A",
        },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        mono: ["var(--font-ibm-plex-mono)", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
