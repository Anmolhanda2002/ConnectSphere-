import { Types } from "mongoose";
import { getLogger } from "@/lib/logger";
import { AuditLogModel } from "@/server/models/audit-log.model";

export interface AuditEntry {
  actorId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string | null;
  ip?: string | null;
  userAgent?: string | null;
  metadata?: Record<string, unknown>;
}

const toId = (id?: string | null) => (id && Types.ObjectId.isValid(id) ? new Types.ObjectId(id) : null);

/** Records a security/moderation event. Never throws: auditing must not break the action. */
export async function audit(entry: AuditEntry): Promise<void> {
  try {
    await AuditLogModel.create({
      actorId: toId(entry.actorId),
      action: entry.action,
      targetType: entry.targetType ?? null,
      targetId: toId(entry.targetId),
      ip: entry.ip ?? null,
      userAgent: entry.userAgent ?? null,
      metadata: entry.metadata ?? {},
    });
  } catch (err) {
    getLogger().error({ err, action: entry.action }, "Failed to write audit log");
  }
}
