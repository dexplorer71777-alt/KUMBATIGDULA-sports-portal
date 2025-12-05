/** @type {import('tailwindcss').Config} */
export default {
  content: [
    // This tells Tailwind to scan all React component files in the src folder for utility classes
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {},
  },
  plugins: [],
}