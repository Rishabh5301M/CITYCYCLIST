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
        display: ['var(--font-display)', 'var(--font-sans)', 'system-ui', 'sans-serif'],
        sans: ['var(--font-sans)', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'SFMono-Regular', 'monospace'],
      },
      colors: {
        /* Dual-theme surface, Geoaether sky, Roam neutral/amber/brown, and route palette */
        canvas: 'var(--bg-canvas)',
        surface: 'var(--bg-surface)',
        'surface-solid': 'var(--bg-surface-solid)',
        'surface-popover': 'var(--bg-surface-popover)',
        elevated: 'var(--bg-subtle)',
        subtle: 'var(--bg-subtle)',
        stone: 'var(--bg-stone)',
        'cc-border': 'var(--border-default)',
        'cc-border-strong': 'var(--border-strong)',
        brand: {
          DEFAULT: 'var(--brand-primary)',
          hover: 'var(--brand-primary-hover)',
          fg: 'var(--brand-primary-fg)',
          soft: 'var(--brand-soft)',
          sky: 'var(--brand-sky)',
        },
        sky: {
          accent: 'var(--accent-link)',
        },
        amber: {
          roam: 'var(--accent-amber)',
        },
        brown: {
          roam: 'var(--accent-brown)',
        },
        cyan: {
          electric: 'var(--accent-link)',
          accent: 'var(--accent-link)',
        },
        route: {
          fastest: '#E08B17',
          cleanest: '#128760',
          flattest: '#6B55CC',
          safest: '#1D6FD6',
          balanced: '#475569',
          coolest: '#0284C7',
        },
        provenance: {
          measured: '#128760',
          modelled: '#1D6FD6',
          estimated: '#B87A14',
          cached: '#6B55CC',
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
        xl: 'var(--radius-sheet)', // 22px
        lg: 'var(--radius-card)', // 16px
        md: 'var(--radius-control)', // 12px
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
