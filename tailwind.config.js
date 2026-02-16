/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './src/renderer/**/*.{js,ts,jsx,tsx}',
    './src/renderer/index.html',
    './design-dashboard/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        // Shadcn/UI compatible colors (HSL variables)
        border: 'hsl(var(--border))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        muted: {
          DEFAULT: 'hsl(var(--muted))',
          foreground: 'hsl(var(--muted-foreground))',
        },
        accent: {
          DEFAULT: 'hsl(var(--accent))',
          foreground: 'hsl(var(--accent-foreground))',
        },
        primary: {
          DEFAULT: 'var(--color-maek-red)',
          foreground: '#FFFFFF',
        },
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        // Design System Colors (from shared/design/css/variables.css)
        'paper-white': 'var(--color-paper-white)',
        'fog-grey': 'var(--color-fog-grey)',
        'warm-concrete': 'var(--color-warm-concrete)',
        'warm-vellum': 'var(--color-warm-vellum)',
        'warm-stone': 'var(--color-warm-stone)',
        'neutral-ink': 'var(--color-neutral-ink)',
        'muted-text': 'var(--color-muted-text)',
        'structure-line': 'var(--color-structure-line)',
        'maek-red': 'var(--color-maek-red)',
        'text-main': '#161312',
        'border-gray': 'var(--color-border-light)',
      },
      boxShadow: {
        floating: 'var(--shadow-floating)',
        panel: 'var(--shadow-panel)',
        glass: 'var(--glass-shadow)',
      },
      borderRadius: {
        '2xl': 'var(--radius-2xl)',
        '3xl': 'var(--radius-3xl)',
      },
      fontFamily: {
        sans: ['Inter', 'Pretendard', 'sans-serif'],
        display: ['Inter', 'sans-serif'],
        mono: ['JetBrains Mono', 'monospace'],
      },
      transitionDuration: {
        fast: '120ms',
        normal: '150ms',
      },
    },
  },
  plugins: [],
}
