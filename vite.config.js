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
    outDir: "dist",
    minify: "esbuild",
    terserOptions: {
      compress: {
        drop_console: true,
        drop_debugger: true,
      },
    },
  },
  preview: {
    headers: {
      "Content-Security-Policy": "frame-ancestors *", // preview – allow all
    },
  },
});
