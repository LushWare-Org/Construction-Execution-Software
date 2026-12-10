import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The browser uses owned auth and API cookies; no database credentials are exposed.
  envDir: "..",
  server: {
    port: 5173,
    strictPort: true,
    host: true,
    proxy: {
      "/api": "http://localhost:8080"
    }
  }
});
