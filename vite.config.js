import { defineConfig } from 'vite';

// base './' so the build works from any sub-path (GitHub Pages serves it at /<repo>/).
export default defineConfig({
  base: './',
  worker: { format: 'es' },
  build: { target: 'es2022' },
});
