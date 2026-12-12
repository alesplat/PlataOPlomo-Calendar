import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import pkg from './package.json';
import desktopConfig from './src-tauri/tauri.conf.json';

export default defineConfig({
  base: './',
  plugins: [react()],
  define: {
    __DESKTOP_APP_VERSION__: JSON.stringify(desktopConfig.version),
    __APP_VERSION__: JSON.stringify(pkg.version || '1.2.1'),
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: {
      ignored: ['**/src-tauri/**'],
    },
  },
});
