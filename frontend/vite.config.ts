import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 42044,
    proxy: {
      '/api': {
        target: 'http://localhost:42045',
        changeOrigin: true,
      },
    },
  },
});
