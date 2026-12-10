import { defineConfig } from "prisma/config";

// Only `prisma generate` is used: the schema is owned by supabase/migrations.
export default defineConfig({
  schema: "prisma/schema.prisma"
});
