import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the game server runs on port 3001 (npm run dev starts both).
// Vite forwards the /ws WebSocket to it, so the client always connects to
// "<same host>/ws" – which also makes LAN play work out of the box.
export default defineConfig({
  plugins: [react()],
  build: { chunkSizeWarningLimit: 1200 }, // three.js is large; that's expected
  server: {
    host: true, // listen on your LAN IP too, so friends can join
    port: 5173,
    proxy: {
      '/ws': { target: 'ws://localhost:3001', ws: true },
    },
  },
});
