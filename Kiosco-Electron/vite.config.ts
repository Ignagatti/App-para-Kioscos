/// <reference types="vitest" />
import { defineConfig } from 'vite'
// @ts-ignore -- @vitejs/plugin-react v6 ships without TS declarations for TS6 bundler resolution
import react from '@vitejs/plugin-react'

export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    environment: 'jsdom' as any,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/test/**/*.test.{ts,tsx}'],
    globals: true,
  },
} as any)
