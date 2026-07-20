import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { familiarApi } from './server/api.ts'

export default defineConfig({
  base: './', // relative assets — works at / (standalone) and /familiar/ (GitHub Pages)
  plugins: [react(), tailwindcss(), familiarApi()],
  server: { port: 5199, allowedHosts: true },
})
