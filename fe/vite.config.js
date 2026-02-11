import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    allowedHosts: ['unstraightforward-unsummarized-kaye.ngrok-free.dev', "160.25.81.185"],
    host: true, // để nhận truy cập từ bên ngoài
  },
  preview: {
    allowedHosts: ['unstraightforward-unsummarized-kaye.ngrok-free.dev', "160.25.81.185"],
    host: true,
  },
})
