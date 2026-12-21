import { timingSafeEqual } from "node:crypto";
import { APPROVAL_OVERDUE, approvalAlertMessages, loadMaterialPlan, materialAlertMessage, notify, pickApprovalAlerts, pickMaterialAlerts, pickReorderAlerts, Prisma, usersWithPermission, type OpenDocument, type Service } from "@cems/shared";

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
    const sentStatus = new Map(sent.map((row) => [row.requirement_id, row.status]));
    const { alerting, fresh } = pickMaterialAlerts(plan.lines, sentStatus);
    const reorders = pickReorderAlerts(plan.reorders);
    if (reorders.cleared.length > 0) {
      await service.db.$executeRaw(Prisma.sql`
        update public.stock_reorder_levels set alerted_at = null
        where project_id = ${project.id}::uuid and material_id = any(${reorders.cleared.map((line) => line.material_id)}::uuid[])`);
    }
    let alerted = false;
    let orderAlertDelivered = true;
    if (fresh.length > 0 || reorders.fresh.length > 0) {
      const recipients = [...new Set(await usersWithPermission(service, project.id, "requisitions.create"))];
      orderAlertDelivered = recipients.length > 0;
      if (orderAlertDelivered) {
        const { title, message } = materialAlertMessage(project.name, fresh, reorders.fresh);
        if (reorders.fresh.length > 0) {
          await service.db.$executeRaw(Prisma.sql`
            update public.stock_reorder_levels set alerted_at = now()
            where project_id = ${project.id}::uuid and material_id = any(${reorders.fresh.map((line) => line.material_id)}::uuid[])`);
        }
        await notify(service, SYSTEM_USER, recipients, "material_plan", project.id, title, message);
        summary.people_notified += recipients.length;
        alerted = true;
      }
    }
    const approvals = pickApprovalAlerts(plan.lines, plan.today, sentStatus);
    if (approvals.fresh.length > 0) {
      const materialIds = [...new Set(approvals.fresh.map((line) => line.material_id))];
      const documents = await service.db.$queryRaw<OpenDocument[]>(Prisma.sql`
        select case when requisition.status = 'Submitted' then 'requisition_submitted' else 'requisition_approved' end as stage,
          coalesce(requisition.number, 'Request') as number, line.material_id
        from public.requisition_lines line
        join public.requisitions requisition on requisition.id = line.requisition_id
        where line.project_id = ${project.id}::uuid and requisition.status in ('Submitted', 'Approved') and line.material_id = any(${materialIds}::uuid[])
        union all
        select 'purchase_order_requested', coalesce(po.po_number, 'Purchase order'), line.material_id
        from public.purchase_order_lines line
        join public.purchase_orders po on po.id = line.purchase_order_id
        where line.project_id = ${project.id}::uuid and po.status = 'Requested' and line.material_id = any(${materialIds}::uuid[])`);
      for (const alert of approvalAlertMessages(project.name, approvals.fresh, documents)) {
        const recipients = [...new Set(await usersWithPermission(service, project.id, alert.permission))];
        if (recipients.length === 0) continue;
        await notify(service, SYSTEM_USER, recipients, "material_plan", project.id, alert.title, alert.message);
        summary.people_notified += recipients.length;
        alerted = true;
      }
    }
    if (alerted) summary.alerted_projects += 1;
    const keptOrderLines = orderAlertDelivered ? alerting : alerting.filter((line) => !fresh.includes(line));
    const logged = [...keptOrderLines.map((line) => ({ id: line.id, status: String(line.status) })), ...approvals.stuck.map((line) => ({ id: line.id, status: APPROVAL_OVERDUE }))];
    const ids = logged.map((line) => line.id);
    await service.db.$executeRaw(Prisma.sql`
      delete from public.material_alert_log where project_id = ${project.id}::uuid and requirement_id <> all(${ids}::uuid[])`);
    for (const line of logged) {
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
