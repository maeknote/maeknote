/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './src/renderer/**/*.{js,ts,jsx,tsx}',
    './src/renderer/index.html',
  ],
  theme: {
    extend: {
      colors: {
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
          DEFAULT: 'var(--color-swiss-red)',
          foreground: '#FFFFFF',
        },
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        'paper-white': 'var(--color-paper-white)',
        'fog-grey': 'var(--color-fog-grey)',
        'warm-concrete': 'var(--color-warm-concrete)',
        'neutral-ink': 'var(--color-neutral-ink)',
        'muted-text': 'var(--color-muted-text)',
        'structure-line': 'var(--color-structure-line)',
        'swiss-red': 'var(--color-swiss-red)',
        // Floating Islands Design Colors
        'warm-vellum': '#F8F7F2',
        'warm-stone': '#F2F1EE',
        'text-main': '#161312',
        'border-gray': '#E5E7EB',
      },
      boxShadow: {
        floating: '0 4px 24px -4px rgba(0, 0, 0, 0.08)',
      },
      fontFamily: {
        display: ['Inter', 'sans-serif'],
        mono: ['monospace'],
      },
    },
  },
  plugins: [],
}
