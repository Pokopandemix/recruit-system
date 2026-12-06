import type { Config } from "tailwindcss";

// Appleのシステムカラーに合わせた色（ライト/ダークはCSS変数で切り替え）
const v = (name: string) => `rgb(var(--${name}) / <alpha-value>)`;

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.ts"],
  theme: {
    extend: {
      colors: {
        bg: v("bg"),
        surface: v("surface"),
        label: v("label"),
        label2: v("label2"),
        label3: v("label3"),
        sep: v("sep"),
        fill: v("fill"),
        accent: v("accent"),
        ios: {
          red: v("red"),
          green: v("green"),
          orange: v("orange"),
          purple: v("purple"),
          yellow: v("yellow"),
        },
      },
      borderRadius: { "2.5xl": "1.25rem" },
      transitionTimingFunction: { spring: "cubic-bezier(0.32, 0.72, 0, 1)" },
    },
  },
  plugins: [],
};
export default config;
