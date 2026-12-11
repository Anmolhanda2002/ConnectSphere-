import { NextResponse } from "next/server";
import { clearSessionCookie, route } from "@/server/http/api";
import { audit } from "@/server/services/audit.service";
import { getSessionService } from "@/server/services/session.service";

export const POST = route({ auth: false }, async ({ session, ip, userAgent }) => {
  if (session) {
    await getSessionService().revokeSession(session.sessionId);
    await audit({ actorId: session.userId, action: "auth.logout", targetType: "session", targetId: session.sessionId, ip, userAgent });
  }
  const res = NextResponse.json({ ok: true });
  clearSessionCookie(res);
  return res;
});
