import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

// Local harness: the same interface with @forge/bridge replaced by an in-browser stand-in. Not used by the Forge build.
export default defineConfig({
  root: __dirname,
  plugins: [react()],
  resolve: { alias: { '@forge/bridge': path.resolve(__dirname, 'mock-bridge.ts') } },
  server: { port: 5199, host: '127.0.0.1', fs: { allow: [path.resolve(__dirname, '..')] } },
});
