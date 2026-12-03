/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        bloom: {
          50: '#fdf2f2',
          100: '#fbe3e4',
          200: '#f6c6c8',
          300: '#ec9a9d',
          400: '#dd6267',
          500: '#c83a3f',
          600: '#b22025',
          700: '#951b1f',
          800: '#7a181b',
          900: '#5c1214',
        },
      },
      fontFamily: {
        sans: ['Inter', '"IBM Plex Sans Arabic"', 'system-ui', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
