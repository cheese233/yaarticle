import { defineConfig } from "vite";
import { viteBeamAstPlugin } from "@beam-js/bundler";

export default defineConfig({
  plugins: [viteBeamAstPlugin()],
  server: {
    port: 5173,
    strictPort: true
  }
});
