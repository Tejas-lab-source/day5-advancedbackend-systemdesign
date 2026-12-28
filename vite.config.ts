import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const httpPort = process.env.HTTP_PORT ?? '8080'

export default defineConfig({
  root: 'web',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  // Only used by "npm run dev": the page comes from Vite, the API from our server.
  server: { proxy: { '/api': `http://127.0.0.1:${httpPort}`, '/health': `http://127.0.0.1:${httpPort}` } },
  test: { root: '.', include: ['tests/**/*.test.ts'], testTimeout: 60_000 },
})
