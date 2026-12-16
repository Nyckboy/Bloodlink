import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// In dev, /api is proxied to the API gateway, so the browser sees a single origin.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: process.env.GATEWAY_URL ?? 'http://localhost:8000', changeOrigin: true },
      // Live notifications (Socket.IO, WebSocket upgrade included)
      '/socket.io': {
        target: process.env.GATEWAY_URL ?? 'http://localhost:8000',
        changeOrigin: true,
        ws: true
      }
    }
  }
});
