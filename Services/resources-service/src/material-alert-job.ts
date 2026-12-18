import { timingSafeEqual } from "node:crypto";
import { loadMaterialPlan, materialAlertMessage, notify, pickMaterialAlerts, Prisma, usersWithPermission, type Service } from "@cems/shared";

const SYSTEM_USER = "00000000-0000-0000-0000-000000000000";

function sameSecret(given: unknown, expected: string) {
  return typeof given === "string" && expected.length > 0 && given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

export async function runMaterialAlerts(service: Pick<Service, "db">) {
  const projects = await service.db.$queryRaw<Array<{ id: string; name: string }>>(Prisma.sql`
    select id, name from public.projects where status in ('planning', 'active') order by name`);
  const summary = { projects: projects.length, alerted_projects: 0, people_notified: 0 };
  for (const project of projects) {
    const plan = await loadMaterialPlan(service.db, project.id);
    const sent = await service.db.$queryRaw<Array<{ requirement_id: string; status: string }>>(Prisma.sql`
      select requirement_id, status from public.material_alert_log where project_id = ${project.id}::uuid`);
    const { alerting, fresh } = pickMaterialAlerts(plan.lines, new Map(sent.map((row) => [row.requirement_id, row.status])));
    if (fresh.length > 0) {
      const recipients = [...new Set(await usersWithPermission(service, project.id, "requisitions.create"))];
      if (recipients.length === 0) continue;
      const { title, message } = materialAlertMessage(project.name, fresh);
      await notify(service, SYSTEM_USER, recipients, "material_plan", project.id, title, message);
      summary.alerted_projects += 1;
      summary.people_notified += recipients.length;
    }
    const ids = alerting.map((line) => line.id);
    await service.db.$executeRaw(Prisma.sql`
      delete from public.material_alert_log where project_id = ${project.id}::uuid and requirement_id <> all(${ids}::uuid[])`);
    for (const line of alerting) {
      await service.db.$executeRaw(Prisma.sql`
        insert into public.material_alert_log (requirement_id, project_id, status) values (${line.id}::uuid, ${project.id}::uuid, ${line.status})
        on conflict (requirement_id) do update set status = excluded.status, notified_at = now()
        where public.material_alert_log.status <> excluded.status`);
    }
  }
  return summary;
}

export function registerMaterialAlertJob(service: Service) {
  service.app.post("/public/jobs/material-alerts", async (request, reply) => {
    if (!sameSecret(request.headers["x-job-token"], process.env.INTERNAL_SERVICE_TOKEN ?? "")) return reply.code(403).send({ error: "Not allowed" });
    return runMaterialAlerts(service);
  });
}
