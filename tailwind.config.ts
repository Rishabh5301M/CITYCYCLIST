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
        /* Natural Teal surface, brand, and route palette */
        canvas: 'var(--bg-canvas)',
        surface: 'var(--bg-surface)',
        elevated: 'var(--bg-subtle)',
        subtle: 'var(--bg-subtle)',
        'cc-border': 'var(--border-default)',
        'cc-border-strong': 'var(--border-strong)',
        brand: {
          DEFAULT: 'var(--brand-primary)',
          hover: 'var(--brand-primary-hover)',
          fg: 'var(--brand-primary-fg)',
          soft: 'var(--brand-soft)',
        },
        cyan: {
          electric: 'var(--brand-primary)',
          accent: 'var(--brand-primary)',
        },
        route: {
          fastest: '#D18A38',
          cleanest: '#18866B',
          flattest: '#7967B8',
          safest: '#3979B8',
          balanced: '#596A63',
          coolest: '#0F766E',
        },
        provenance: {
          measured: '#18866B',
          modelled: '#3979B8',
          estimated: '#C38A35',
          cached: '#7967B8',
          unknown: '#5B6561',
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
        xl: 'var(--radius-sheet)', // 16px
        lg: 'var(--radius-card)', // 14px
        md: 'var(--radius-control)', // 10px
        sm: '0.5rem', // 8px
      },
      boxShadow: {
        panel: 'var(--shadow-none)',
        control: 'var(--shadow-none)',
        float: 'var(--shadow-float)',
      },
    },
  },
  plugins: [tailwindcssAnimate],
};

export default config;
