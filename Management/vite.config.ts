import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@cems/entities": fileURLToPath(new URL("../Services/shared/src/entities/index.ts", import.meta.url)) }
  },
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
