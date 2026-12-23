import type { Config } from 'tailwindcss';
import tailwindcssAnimate from 'tailwindcss-animate';

const config: Config = {
  darkMode: ['class'],
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    container: {
      center: true,
      padding: '1.5rem',
      screens: {
        '2xl': '1440px',
      },
    },
    extend: {
      fontFamily: {
        sans: ['var(--font-inter)', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Monaco', 'Consolas', 'monospace'],
      },
      colors: {
        /* CityCyclist explicit surface & route palette */
        canvas: 'var(--cc-bg-canvas)',
        surface: 'var(--cc-bg-surface)',
        elevated: 'var(--cc-bg-elevated)',
        'cc-border': 'var(--cc-border)',
        'cc-border-strong': 'var(--cc-border-strong)',
        cyan: {
          electric: '#00E5FF',
          accent: '#22D3EE',
        },
        route: {
          fastest: '#F97316',
          cleanest: '#22C55E',
          flattest: '#A855F7',
          safest: '#3B82F6',
          balanced: '#06B6D4',
          coolest: '#14B8A6',
        },
        provenance: {
          measured: '#22C55E',
          modelled: '#38BDF8',
          estimated: '#F59E0B',
          cached: '#A78BFA',
          unknown: '#64748B',
        },
        /* shadcn/ui semantic bindings */
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: {
          DEFAULT: 'hsl(var(--primary))',
          foreground: 'hsl(var(--primary-foreground))',
        },
        secondary: {
          DEFAULT: 'hsl(var(--secondary))',
          foreground: 'hsl(var(--secondary-foreground))',
        },
        destructive: {
          DEFAULT: 'hsl(var(--destructive))',
          foreground: 'hsl(var(--destructive-foreground))',
        },
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        popover: {
          DEFAULT: 'hsl(var(--popover))',
          foreground: 'hsl(var(--popover-foreground))',
        },
        card: {
          DEFAULT: 'hsl(var(--card))',
          foreground: 'hsl(var(--card-foreground))',
        },
      },
      borderRadius: {
        xl: '1rem', // 16px
        lg: '0.875rem', // 14px
        md: '0.75rem', // 12px
        sm: '0.5rem', // 8px
      },
      boxShadow: {
        panel: '0 1px 2px rgba(0, 0, 0, 0.35), 0 8px 24px -12px rgba(0, 0, 0, 0.5)',
        control: '0 1px 2px rgba(0, 0, 0, 0.3)',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
