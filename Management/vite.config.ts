import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  // Read the single .env at the repo root. Only VITE_* variables reach the browser.
  envDir: "..",
  server: {
    port: 5173,
    // In development, /api calls go to the API gateway (no CORS needed).
    proxy: {
      "/api": "http://localhost:4000"
    }
  }
});
