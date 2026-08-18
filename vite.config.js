import { defineConfig } from "vite";

export default defineConfig({
  base: "/3Dviewer/",
  server: {
    host: true,
    port: 5173,
    strictPort: false,
    headers: {
      "Content-Security-Policy": "frame-ancestors *", // dev – allow all
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          three: ["three"],
          spark: ["@sparkjsdev/spark"],
          loaders: ["three/examples/jsm/loaders/DRACOLoader.js", "three/examples/jsm/loaders/KTX2Loader.js"],
          services: ["./src/services/SelectionService.js", "./src/services/GuiService.js"],
        },
      },
    },
  },
  preview: {
    headers: {
      "Content-Security-Policy": "frame-ancestors *", // preview – allow all
    },
  },
});
