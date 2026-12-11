/** Append-only audit trail: who did what, to which object. */
import { db } from "@/lib/db";

export interface AuditInput {
  actorType?: "user" | "agent" | "anonymous";
  actorId?: string | null;
  action: string;
  target?: string | null;
  meta?: Record<string, unknown>;
}

export async function record(input: AuditInput) {
  try {
    await db.auditEvent.create({
      data: {
        actorType: input.actorType ?? "user",
        actorId: input.actorId ?? null,
        action: input.action,
        target: input.target ?? null,
        meta: input.meta ? JSON.stringify(input.meta).slice(0, 2000) : null,
      },
    });
  } catch (e) {
    console.error("[audit] write failed", e);
  }
}

export async function recentAudit(ownerId: string, limit = 100) {
  return db.auditEvent.findMany({ where: { actorType: "user", actorId: ownerId }, orderBy: { createdAt: "desc" }, take: limit });
}
