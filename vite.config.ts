import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';

// The country test switch (src/lib/market.ts) is built only into the test
// copy: Vercel preview builds and local dev. Production builds (the live app)
// leave it out. If Vercel ever stops telling the build which kind it is, the
// switch stays OFF, never on.
const VERCEL_ENV = (globalThis as unknown as { process?: { env?: Record<string, string | undefined> } })
  .process?.env?.VERCEL_ENV;

export default defineConfig(({ command }) => ({
  plugins: [react()],
  define: {
    __MARKET_SWITCH__: JSON.stringify(command === 'serve' || VERCEL_ENV === 'preview'),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    port: 5173,
    host: true,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
}));
