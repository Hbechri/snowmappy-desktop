import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `vite build --mode setup` builds the setup window (setup.html, app/setup) instead of the app
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // keep Rust errors on screen during `tauri dev`
  clearScreen: false,
  publicDir: mode === "setup" ? false : "public", // theme.js is the app's
  build: mode === "setup" ? { target: "es2022", outDir: "setup/dist", rollupOptions: { input: "setup.html" } } : { target: "es2022" },
  server: {
    // `tauri dev` expects this port and nothing else on it
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**", "**/app/setup/**"] },
  },
}));
