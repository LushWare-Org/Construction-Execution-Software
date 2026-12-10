import { parseArgs } from "node:util";
import { z } from "zod";
import { createDb, loadEnv } from "@cems/shared";

const env = loadEnv(z.object({ DATABASE_URL: z.string().min(1) }));

const { values } = parseArgs({
  options: {
    email: { type: "string" },
    first: { type: "string", default: "North District Utilities" },
    second: { type: "string", default: "East Transit Hub" }
  }
});

const input = z.object({
  email: z.string().trim().toLowerCase().pipe(z.email()),
  first: z.string().trim().min(1).max(200),
  second: z.string().trim().min(1).max(200)
}).safeParse(values);

if (!input.success) {
  console.error("Usage: pnpm projects:seed --email <email> [--first <name>] [--second <name>]" );
  console.error(input.error.issues.map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`).join("\n"));
  process.exit(1);
}

const db = createDb(env.DATABASE_URL);
const projectSeeds = [
  { id: "11111111-1111-4111-8111-111111111111", name: input.data.first, status: "active" },
  { id: "22222222-2222-4222-8222-222222222222", name: input.data.second, status: "planning" }
] as const;

try {
  const user = await db.user.findUnique({ where: { email: input.data.email }, select: { id: true, email: true } });
  if (!user) throw new Error(`No user exists for ${input.data.email}. Create the user first.`);

  await db.$transaction(async (transaction) => {
    for (const project of projectSeeds) {
      await transaction.project.upsert({
        where: { id: project.id },
        create: { ...project, created_by: user.id },
        update: { name: project.name, status: project.status, created_by: user.id }
      });
      await transaction.projectMembership.upsert({
        where: { project_id_user_id: { project_id: project.id, user_id: user.id } },
        create: { project_id: project.id, user_id: user.id, role: "owner" },
        update: { role: "owner" }
      });
    }
  });

  console.log(`Seeded ${projectSeeds.length} projects for ${user.email}`);
} finally {
  await db.$disconnect();
}
