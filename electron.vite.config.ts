import { defineConfig } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwind from '@tailwindcss/vite';
import { resolve } from 'node:path';

const shared = resolve('src/shared');
export default defineConfig({
  main: {
    resolve: { alias: { '@shared': shared } },
    build: { rollupOptions: { external: ['better-sqlite3'], input: { index: resolve('src/main/index.ts') } } },
  },
  preload: {
    resolve: { alias: { '@shared': shared } },
    build: { rollupOptions: { input: { index: resolve('src/preload/index.ts') }, output: { format: 'cjs', entryFileNames: '[name].js' } } },
  },
  renderer: {
    root: 'src/renderer',
    resolve: { alias: { '@shared': shared, '@': resolve('src/renderer') } },
    define: { __BUILD_TIME__: JSON.stringify(new Date().toISOString()) }, // repère de version affiché dans l'interface
    plugins: [react(), tailwind()],
    build: { rollupOptions: { input: resolve('src/renderer/index.html') } },
  },
});
