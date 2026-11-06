/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/**/*.{js,jsx,ts,tsx}'],
  presets: [require('nativewind/preset')],
  theme: {
    extend: {
      colors: {
        bg: '#09090B',
        surface: '#121216',
        card: '#18181D',
        elevated: '#202027',
        line: '#2A2A32',
        ink: '#F4F4F6',
        muted: '#8C8C99',
        faint: '#5A5A66',
        accent: '#C8F560', // strength / primary
        run: '#FF7A45', // running
        recover: '#7DD3FC', // rest / recovery
        warn: '#FBBF24',
        danger: '#F87171',
        ok: '#4ADE80',
      },
      borderRadius: {
        xl2: '20px',
      },
    },
  },
  plugins: [],
};
