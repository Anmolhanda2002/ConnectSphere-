import { z } from "zod";
import { parseWith, route } from "@/server/http/api";
import { groupService } from "@/server/services/group.service";

/** Invite-link preview (joining happens over the socket: group_join). */
export const GET = route<{ code: string }>(
  { rateLimit: [{ prefix: "invite-preview", points: 30, windowMs: 60_000, key: (ctx) => ctx.session?.userId ?? ctx.ip }] },
  async ({ params }) => ({ group: await groupService.preview(parseWith(z.string().regex(/^[A-Za-z0-9_-]{8,32}$/), params.code)) }),
);
