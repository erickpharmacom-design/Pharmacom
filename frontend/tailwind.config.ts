import type { Config } from 'tailwindcss';

// Paleta tirada do logo da Pharmacom (azul #1FA8FF e prata #E6ECF2). Cada cor é uma variável
// CSS por tema (ver :root e :root[data-theme='light'] em src/styles/global.css), então as
// mesmas classes (bg-background, text-primary...) servem para o tema claro e o escuro.
const token = (name: string) => `rgb(var(--c-${name}) / <alpha-value>)`;

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: ['selector', ':root:not([data-theme="light"])'],
  theme: {
    extend: {
      colors: {
        primary: token('primary'),
        'primary-hover': token('primary-hover'),
        'primary-dark': token('primary-dark'),
        'on-primary': token('on-primary'),
        background: token('background'),
        surface: token('surface'),
        'surface-raised': token('surface-raised'),
        line: token('line'),
        'text-primary': token('text-primary'),
        'text-secondary': token('text-secondary'),
        'text-muted': token('text-muted'),
        'accent-metal': '#BFC3C7',
        ok: token('ok'),
        warn: token('warn'),
        danger: token('danger'),
        // Sobreposições translúcidas (bg-white/[0.045], hover...) usam a cor de contraste do tema:
        // branco no escuro, tinta escura no claro. Branco literal: bg-[#fff].
        white: token('contrast')
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'sans-serif']
      },
      boxShadow: {
        elevated: 'var(--shadow-elevated)',
        card: 'none'
      },
      borderRadius: {
        xl: '0.875rem',
        '2xl': '1.125rem'
      }
    }
  },
  plugins: []
};

export default config;
