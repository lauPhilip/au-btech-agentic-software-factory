// Vite build for the Factory Wizard UI: Lit components with SCSS, built into dist/wizard-ui, which the Wizard window loads over wizard://.
// The brand logos are copied in as static files, so the window icon ships inside the app.
// Monaco (about 2.8 MB) is its own chunk, loaded only when a diff opens; the app loads from disk, so the limit is set just above it.
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL("./ui", import.meta.url)),
  base: "./",
  publicDir: fileURLToPath(new URL("../brand/logo", import.meta.url)),
  build: {
    outDir: fileURLToPath(new URL("../dist/wizard-ui", import.meta.url)),
    emptyOutDir: true,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 3000,
  },
});
