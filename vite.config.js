import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const { PORT = '3000' } = loadEnv(mode, process.cwd(), '');
  const backend = 'http://127.0.0.1:' + PORT;
  return {
    plugins: [react()],
    build: { target: 'es2022' },
    server: { host: '127.0.0.1', proxy: { '/api': backend } },
  };
});
