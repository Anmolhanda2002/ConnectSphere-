import { Schema, type Types } from "mongoose";
import { defineModel } from "./model-utils";

/** Security and moderation trail. Retained for 180 days. */
export interface AuditLogDoc {
  _id: Types.ObjectId;
  actorId: Types.ObjectId | null;
  action: string;
  targetType: string | null;
  targetId: Types.ObjectId | null;
  ip: string | null;
  userAgent: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
}

const auditSchema = new Schema<AuditLogDoc>(
  {
    actorId: { type: Schema.Types.ObjectId, ref: "User", default: null },
    action: { type: String, required: true, maxlength: 64 },
    targetType: { type: String, default: null, maxlength: 32 },
    targetId: { type: Schema.Types.ObjectId, default: null },
    ip: { type: String, default: null, maxlength: 64 },
    userAgent: { type: String, default: null, maxlength: 512 },
    metadata: { type: Schema.Types.Mixed, default: {} },
  },
  { timestamps: { createdAt: true, updatedAt: false }, versionKey: false, minimize: false },
);

auditSchema.index({ actorId: 1, createdAt: -1 });
auditSchema.index({ action: 1, createdAt: -1 });
auditSchema.index({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 3600 });

export const AuditLogModel = defineModel<AuditLogDoc>("AuditLog", auditSchema);
