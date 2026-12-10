// Vite build for the Factory Wizard UI: Lit components with SCSS, built into dist/wizard-ui, which the Wizard window loads over wizard://.
import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

export default defineConfig({
  root: fileURLToPath(new URL("./ui", import.meta.url)),
  base: "./",
  build: {
    outDir: fileURLToPath(new URL("../dist/wizard-ui", import.meta.url)),
    emptyOutDir: true,
    assetsInlineLimit: 0,
  },
});
