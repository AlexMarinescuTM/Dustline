import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development the game server runs on port 3001 (npm run dev starts both).
// Vite forwards the /ws WebSocket to it, so the client always connects to
// "<same host>/ws" – which also makes LAN play work out of the box.
export default defineConfig({
  plugins: [react()],
  // 3D models (the BR-7's worn look, rifleLook.ts) are files the game fetches, like pictures
  assetsInclude: ['**/*.glb'],
  build: {
    // three.js on its own is about 700 kB minified (one library, it can't usefully be split); the
    // warning still catches any chunk that grows past that, the game's own code included
    chunkSizeWarningLimit: 750,
    rolldownOptions: {
      output: {
        // The libraries in chunks of their own, apart from the game's code: they change far less
        // often, so browsers keep them cached across releases, and no one chunk gets too big
        codeSplitting: {
          groups: [
            { name: 'compression', test: /[\\/](KTX2Loader|meshopt_simplifier\.module|ktx-parse\.module)\.js$/, priority: 10, includeDependenciesRecursively: false },
            { name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/ },
            { name: 'react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/ },
            // The soldiers' head (MakeHuman's mesh and shapes, data that hardly ever changes)
            { name: 'head', test: /[\\/]src[\\/]game[\\/]headMesh\.ts$/ },
          ],
        },
      },
    },
  },
  server: {
    host: true, // listen on your LAN IP too, so friends can join
    port: 5173,
    proxy: {
      '/ws': { target: 'ws://localhost:3001', ws: true },
    },
  },
});
