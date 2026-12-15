import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import maintenance from './maintenance-plugin.js'

// Site kökte (/) yeni ana sayfa var; hackathon /hackathon/ altında yayınlanır.
const base = '/hackathon/'

export default defineConfig({
  base,
  plugins: [react(), maintenance()],
  server: { port: 5173, strictPort: true },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
    globals: true,
    css: false,
    // Tests assume neither is set; a developer's real .env must not leak in.
    // BASE_URL is set by hand: Vitest does not take it from `base`.
    env: { VITE_API_URL: 'http://localhost:5000', VITE_GOOGLE_CLIENT_ID: '', BASE_URL: base },
  },
})
