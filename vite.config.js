import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  server: {
    watch: {
      // Prevent Windows EBUSY watcher crashes when copying large .glb/.gltf assets into public/
      ignored: ['**/public/**'],
    },
  },
});
