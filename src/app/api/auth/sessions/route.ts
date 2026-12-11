import { route } from "@/server/http/api";
import { audit } from "@/server/services/audit.service";
import { getSessionService } from "@/server/services/session.service";

export const GET = route({}, async ({ session }) => ({
  sessions: await getSessionService().listForUser(session!.userId, session!.sessionId),
}));

/** Signs out every other device. */
export const DELETE = route({}, async ({ session, ip, userAgent }) => {
  const revoked = await getSessionService().revokeAllForUser(session!.userId, session!.sessionId);
  await audit({ actorId: session!.userId, action: "auth.sessions_revoked", metadata: { count: revoked }, ip, userAgent });
  return { revoked };
});
