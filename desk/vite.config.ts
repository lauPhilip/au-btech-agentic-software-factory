// Vite build for the Factory Desk UI: React with SCSS, built into dist/desk-ui, which the Desk server serves on 127.0.0.1.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL("./ui", import.meta.url)),
  base: "./",
  plugins: [react()],
  build: {
    outDir: fileURLToPath(new URL("../dist/desk-ui", import.meta.url)),
    emptyOutDir: true,
    assetsInlineLimit: 0,
  },
});
