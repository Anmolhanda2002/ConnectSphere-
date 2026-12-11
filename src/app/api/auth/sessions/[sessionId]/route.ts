import { oid } from "@/server/dto";
import { notFound } from "@/server/errors";
import { objectId, parseWith, route } from "@/server/http/api";
import { SessionModel } from "@/server/models/session.model";
import { audit } from "@/server/services/audit.service";
import { getSessionService } from "@/server/services/session.service";

export const DELETE = route<{ sessionId: string }>({}, async ({ params, session, ip, userAgent }) => {
  const sessionId = parseWith(objectId, params.sessionId);
  const owned = await SessionModel.exists({ _id: oid(sessionId), userId: oid(session!.userId) });
  if (!owned) throw notFound("Session");
  await getSessionService().revokeSession(sessionId);
  await audit({ actorId: session!.userId, action: "auth.session_revoked", targetType: "session", targetId: sessionId, ip, userAgent });
  return { ok: true };
});
