import { parseArgs } from "node:util";
import { z } from "zod";
import { createDb, createEntity, entity, entitySchemas, ENTITY_KEYS, loadEnv, type EntityKey, type Prisma } from "@cems/shared";
import { seedProjects } from "./seed-data.js";

const env = loadEnv(z.object({ DATABASE_URL: z.string().min(1) }));

const { values } = parseArgs({ options: { email: { type: "string" } } });
const email = z.string().trim().toLowerCase().pipe(z.email()).safeParse(values.email);
if (!email.success) {
  console.error("Usage: pnpm projects:seed --email <email>");
  process.exit(1);
}

const db = createDb(env.DATABASE_URL);

async function clearProject(tx: Prisma.TransactionClient, projectId: string) {
  await tx.auditEvent.deleteMany({ where: { project_id: projectId } });
  for (const key of [...ENTITY_KEYS].reverse()) {
    await (tx as unknown as Record<string, { deleteMany(args: object): Promise<unknown> }>)[entity(key).model].deleteMany({ where: { project_id: projectId } });
  }
  await tx.workOrder.deleteMany({ where: { project_id: projectId } });
}

try {
  const user = await db.user.findUnique({ where: { email: email.data }, select: { id: true, email: true } });
  if (!user) throw new Error(`No user exists for ${email.data}. Create the user first with pnpm user:create.`);

  await db.$transaction(async (tx) => {
    for (const project of seedProjects) {
      await tx.project.upsert({
        where: { id: project.id },
        create: { id: project.id, name: project.name, status: project.status, created_by: user.id },
        update: { name: project.name, status: project.status }
      });
      await tx.projectMembership.upsert({
        where: { project_id_user_id: { project_id: project.id, user_id: user.id } },
        create: { project_id: project.id, user_id: user.id, role: "owner" },
        update: { role: "owner" }
      });
      const settings = { name: project.name, timezone: "UTC", currency: "USD", notes: project.notes, updated_by: user.id };
      await tx.projectSettings.upsert({ where: { project_id: project.id }, create: { project_id: project.id, ...settings }, update: settings });

      await clearProject(tx, project.id);

      const ids = new Map<EntityKey, Map<string, string>>();
      for (const key of ENTITY_KEYS) {
        const definition = entity(key);
        for (const seed of project.entities[key] ?? []) {
          const row: Record<string, unknown> = { ...seed };
          for (const field of definition.fields) {
            if (field.type !== "ref" || row[field.key] === undefined) continue;
            const id = ids.get(field.ref as EntityKey)?.get(String(row[field.key]));
            if (!id) throw new Error(`${project.name}: ${key} links to unknown ${field.ref} "${row[field.key]}"`);
            row[field.key] = id;
          }
          const parsed = entitySchemas[key].create.safeParse(row);
          if (!parsed.success) throw new Error(`${project.name}: invalid ${key} seed ${JSON.stringify(seed)}: ${z.prettifyError(parsed.error)}`);
          const created = await createEntity(tx, key, project.id, user.id, parsed.data);
          if (!ids.has(key)) ids.set(key, new Map());
          ids.get(key)!.set(String(seed[definition.labelKey]), created.id);
        }
      }

      for (const order of project.workOrders) {
        await tx.workOrder.create({ data: { ...order, project_id: project.id, created_by: user.id, updated_by: user.id } });
      }
    }
  }, { timeout: 300_000, maxWait: 20_000 });

  for (const project of seedProjects) {
    const count = Object.values(project.entities).reduce((sum, rows) => sum + rows.length, 0);
    console.log(`${project.name}: ${count} records, ${project.workOrders.length} work orders`);
  }
  console.log(`Seeded ${seedProjects.length} projects for ${user.email}`);
} finally {
  await db.$disconnect();
}
