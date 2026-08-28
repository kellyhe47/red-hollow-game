import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: Number(process.env.PORT ?? 5173), strictPort: false },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 6000,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        // standalone GLB inspection harness (art pipeline verification)
        'model-viewer': resolve(__dirname, 'model-viewer.html'),
        'crowd-spike': resolve(__dirname, 'crowd-spike.html'),
      },
    },
  },
});
