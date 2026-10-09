import type { Config } from 'tailwindcss';

// Paleta tirada do logo da Pharmacom (azul #1FA8FF e prata #E6ECF2 sobre fundo escuro).
// Os nomes antigos (primary, surface, text-primary...) continuam valendo para todas as telas.
const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: '#1FA8FF',
        'primary-dark': '#0B86D6',
        background: '#070B11',
        surface: '#0E1520',
        'surface-raised': '#131C29',
        line: '#1A2330',
        'text-primary': '#E6ECF2',
        'text-secondary': '#8A97A8',
        'text-muted': '#5D6878',
        'accent-metal': '#BFC3C7',
        ok: '#3DD68C',
        warn: '#F5B544',
        danger: '#F2545B'
      },
      fontFamily: {
        sans: ['"IBM Plex Sans"', 'system-ui', '-apple-system', 'sans-serif']
      },
      boxShadow: {
        elevated: '0 24px 64px rgba(0,0,0,0.5)',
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
