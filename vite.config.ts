import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  publicDir: 'assets',
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    fs: {
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/data/**', '**/.work/**', '**/*.sqlite*'],
    },
  },
  build: { rollupOptions: { input: ['index.html', 'plate.html'] }, outDir: 'build/ui', target: 'es2022' },
})
