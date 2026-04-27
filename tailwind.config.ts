import type { Config } from 'tailwindcss';

const config: Config = {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: '#62B6F7',
        'primary-dark': '#2F7FBA',
        background: '#090F18',
        surface: '#111927',
        'text-primary': '#FFFFFF',
        'text-secondary': '#CFCFCF',
        'accent-metal': '#BFC3C7'
      },
      fontFamily: {
        sans: ['"Inter"', '"Manrope"', 'system-ui', 'sans-serif']
      },
      boxShadow: {
        'elevated': '0 10px 40px rgba(0,0,0,0.35)',
        'card': '0 12px 32px rgba(0,0,0,0.25)'
      },
      borderRadius: {
        xl: '1rem',
        '2xl': '1.25rem'
      }
    }
  },
  plugins: []
};

export default config;
