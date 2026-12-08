import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class", '[data-theme="john-wick-dark"]'],
  content: [
    "./pages/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./app/**/*.{ts,tsx}",
    "./src/**/*.{ts,tsx}",
    // Screens and components moved out of frontend/ into the platform packages
    "../platforms/**/*.{ts,tsx}",
    "../shared/**/*.{ts,tsx}",
    // The app shell (Global Search palette, cold-start banner) lives here; its
    // own classes were never generated (e.g. the search panel lost its top spacing).
    // Only the web shell supplies frontend classes; do not scan desktop dependencies.
    "../apps/web/**/*.{ts,tsx}",
  ],
  prefix: "",
  theme: {
    container: {
      center: true,
      padding: "2rem",
      screens: { "2xl": "1400px" },
    },
    extend: {
      fontFamily: {
        sans: ['Hyperlegible Sans', 'Arial', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'Cascadia Code', 'monospace'],
      },
      fontSize: {
        '2xs': ['0.625rem', { lineHeight: '1.4' }],
        xs: ['0.75rem', { lineHeight: '1.4' }],
        sm: ['0.8125rem', { lineHeight: '1.45' }],
        base: ['0.875rem', { lineHeight: '1.45' }],
        md: ['0.9375rem', { lineHeight: '1.4' }],
        lg: ['1rem', { lineHeight: '1.4' }],
        // 11px: the smallest text Apex allows (badges, hints).
        caption: ['0.6875rem', { lineHeight: '1.35' }],
        xl: ['1.25rem', { lineHeight: '1.3' }],
        '2xl': ['1.5rem', { lineHeight: '1.25' }],
        '3xl': ['1.875rem', { lineHeight: '1.15' }],
        '4xl': ['2.25rem', { lineHeight: '1.1' }],
        '5xl': ['3rem', { lineHeight: '1.05' }],
        '6xl': ['3.75rem', { lineHeight: '1' }],
      },
      colors: {
        border: "hsl(var(--border))",
        input: "hsl(var(--input))",
        ring: "hsl(var(--ring))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        primary: { DEFAULT: "hsl(var(--primary))", foreground: "hsl(var(--primary-foreground))" },
        secondary: { DEFAULT: "hsl(var(--secondary))", foreground: "hsl(var(--secondary-foreground))" },
        destructive: { DEFAULT: "hsl(var(--destructive))", foreground: "hsl(var(--destructive-foreground))" },
        muted: { DEFAULT: "hsl(var(--muted))", foreground: "hsl(var(--muted-foreground))" },
        accent: { DEFAULT: "hsl(var(--accent))", foreground: "hsl(var(--accent-foreground))" },
        popover: { DEFAULT: "hsl(var(--popover))", foreground: "hsl(var(--popover-foreground))" },
        card: { DEFAULT: "hsl(var(--card))", foreground: "hsl(var(--card-foreground))" },
        'apex-bg':     'var(--bg-primary)',
        'apex-card':   'var(--surface-card)',
        'apex-accent': 'var(--accent)',
        'apex-text':   'var(--text-primary)',
        'apex-muted':  'var(--text-secondary)',
        'apex-border': 'var(--border-primary)',
      },
      borderRadius: {
        DEFAULT: '16px',
        sm: '8px',
        lg: '24px',
        xl: '16px',
        '2xl': '24px',
        md: "calc(var(--radius) - 2px)",
        control: 'var(--radius-control)',
        card: 'var(--radius-card)',
        panel: 'var(--radius-panel)',
      },
      keyframes: {
        "accordion-down": { from: { height: "0" }, to: { height: "var(--radix-accordion-content-height)" } },
        "accordion-up": { from: { height: "var(--radix-accordion-content-height)" }, to: { height: "0" } },
      },
      animation: { "accordion-down": "accordion-down 0.2s ease-out", "accordion-up": "accordion-up 0.2s ease-out" },
    },
  },
  plugins: [],
};

export default config;
