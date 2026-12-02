import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => ({
  server: {
    proxy: {
      '/api': 'http://localhost:' + (loadEnv(mode, process.cwd(), '').PORT || 3000),
    },
  },
}));

