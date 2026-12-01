import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // Windows removes empty environment variables; a legacy .env URL must not bypass the gateway proxy.
  define: process.env.EASP_BACKEND_PROXY ? { 'import.meta.env.VITE_BACKEND_URL': JSON.stringify('') } : {},
  server: {
    host: true,
    port: 3000,
    proxy: {
      '/api': { target: process.env.EASP_BACKEND_PROXY || 'http://127.0.0.1:5000', changeOrigin: true },
      '/health': { target: process.env.EASP_BACKEND_PROXY || 'http://127.0.0.1:5000', changeOrigin: true }
    }
  }
});
