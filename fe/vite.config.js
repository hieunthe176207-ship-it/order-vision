import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    allowedHosts: ['unstraightforward-unsummarized-kaye.ngrok-free.dev'],
    host: true, // để nhận truy cập từ bên ngoài
  },
  preview: {
    allowedHosts: ['unstraightforward-unsummarized-kaye.ngrok-free.dev'],
    host: true,
  },
})
