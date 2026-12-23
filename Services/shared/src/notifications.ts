import { Prisma } from "./generated/prisma/client.js";
import type { Service } from "./service.js";

export async function usersWithPermission(service: Pick<Service, "db">, projectId: string, permission: string) {
  const rows = await service.db.$queryRaw<Array<{ user_id: string }>>(Prisma.sql`
    select membership.user_id from public.project_memberships membership
    left join public.role_permissions grant_row on grant_row.role_id = membership.role_id and grant_row.permission = ${permission}
    where membership.project_id = ${projectId}::uuid
      and ((membership.role_id is null and membership.role in ('owner', 'manager')) or grant_row.permission is not null)
  `);
  return rows.map((row) => row.user_id);
}

export type DeliveryResult = "sent" | "failed" | "off" | "error";

export async function deliver(userId: string, entityType: string, entityId: string | null, title: string, message: string, email?: { subject: string; text: string; html: string }): Promise<DeliveryResult> {
  const token = process.env.INTERNAL_SERVICE_TOKEN;
  if (!token) return "error";
  try {
    const response = await fetch(`http://127.0.0.1:${process.env.PLATFORM_PORT ?? 4006}/notifications/create`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-internal-token": token, "x-service-token": token, "x-user-id": "00000000-0000-0000-0000-000000000000", "x-user-role": "admin" },
      body: JSON.stringify({ user_id: userId, type: entityType, entity_type: entityType, entity_id: entityId, title: title.slice(0, 300), message: message.slice(0, 5000), send_email: true, email })
    });
    if (!response.ok) return "error";
    const body = await response.json() as { email?: DeliveryResult };
    return body.email ?? "off";
  } catch {
    return "error";
  }
}

export async function notify(_service: Pick<Service, "db">, actorId: string, recipients: string[], entityType: string, entityId: string, title: string, message: string) {
  const token = process.env.INTERNAL_SERVICE_TOKEN;
  if (!token) return;
  for (const userId of new Set(recipients)) {
    if (!userId || userId === actorId) continue;
    try {
      await fetch(`http://127.0.0.1:${process.env.PLATFORM_PORT ?? 4006}/notifications/create`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-internal-token": token, "x-service-token": token, "x-user-id": actorId, "x-user-role": "admin" },
        body: JSON.stringify({ user_id: userId, type: entityType, entity_type: entityType, entity_id: entityId, title, message, send_email: true })
      });
    } catch {
      // Notification delivery must not reverse a valid command.
    }
  }
}
