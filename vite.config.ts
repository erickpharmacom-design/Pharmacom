import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Centralize brand tokens as CSS vars via defineConfig if needed later.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173
  },
  resolve: {
    alias: {
      '@': '/src'
    }
  }
});
