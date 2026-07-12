/** @type {import('tailwindcss').Config} */
export default {
  // Include all TypeScript/TSX/HTML files in src and root
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  // Enable class-based dark mode switching
  darkMode: "class",
  theme: {
    extend: {
      // Custom color palette for the app
      colors: {
        surface: {
          50:  "#f8f8f8",
          100: "#ebebeb",
          200: "#dfdfdf",
          800: "#1e1e2e",
          900: "#181825",
          950: "#11111b",
        },
        accent: {
          400: "#89b4fa",
          500: "#74c7ec",
          600: "#89dceb",
        },
        danger: "#f38ba8",
        warn:   "#fab387",
        ok:     "#a6e3a1",
      },
      fontFamily: {
        sans: ["Inter", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "Fira Code", "monospace"],
      },
      animation: {
        "fade-in":    "fadeIn 0.3s ease-out",
        "slide-up":   "slideUp 0.25s ease-out",
        "pulse-soft": "pulseSoft 2s ease-in-out infinite",
      },
      keyframes: {
        fadeIn: {
          "0%":   { opacity: "0" },
          "100%": { opacity: "1" },
        },
        slideUp: {
          "0%":   { opacity: "0", transform: "translateY(8px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
        pulseSoft: {
          "0%, 100%": { opacity: "1" },
          "50%":      { opacity: "0.6" },
        },
      },
    },
  },
  plugins: [],
};
