/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: { sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'sans-serif'] },
      colors: {
        brand: { 50: '#eef4ff', 100: '#dbe6ff', 500: '#4f6bed', 600: '#3b55d9', 700: '#2f44b0', 900: '#1c2766' },
      },
    },
  },
  plugins: [],
};
