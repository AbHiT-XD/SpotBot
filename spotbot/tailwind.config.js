/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['Inter', 'Plus Jakarta Sans', 'system-ui', 'sans-serif'],
      },
      colors: {
        brand: {
          950: '#040914',
          900: '#071226',
          800: '#0b1c38',
          700: '#112a4f',
          500: '#3b82f6',
          400: '#60a5fa',
        },
        surface: {
          900: '#0a1326',
          800: '#111d34',
          700: '#16243d',
        },
        semantic: {
          success: '#22c55e',
          danger: '#ef4444',
          warning: '#f59e0b',
          info: '#38bdf8',
        },
      },
      boxShadow: {
        soft: '0 10px 40px rgba(4, 9, 20, 0.28)',
        glass: '0 8px 24px rgba(7, 18, 38, 0.35)',
      },
      borderRadius: {
        '2xl': '1rem',
      },
    },
  },
  plugins: [],
}
