import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Read the single .env at the repo root. Only VITE_* variables reach the browser.
  envDir: "..",
  server: {
    port: 5173,
    strictPort: true,
    // Listen on all interfaces so nginx (in Docker) can reach the dev server.
    // Open the portal through nginx: http://localhost:8080
    host: true,
  }
});
