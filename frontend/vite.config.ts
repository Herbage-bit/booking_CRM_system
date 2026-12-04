import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // 開發時前端與 API 同源（部署後由 CloudFront 把 /api 轉給後端），不需要 CORS
    proxy: {
      '/api': 'http://localhost:8000',
    },
  },
})
