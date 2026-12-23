import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Relative base: the built site works from any GitHub Pages path, so the
// repository name (XU-Faculty-Substitution-App) and its capitals don't matter.
export default defineConfig({
  plugins: [react()],
  base: './',
})
