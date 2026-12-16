import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The production build reads only src/. The dev harness (dev/) has its own config and is never bundled here.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'build', emptyOutDir: true },
});
