import { z } from "zod";
import { parseQuery, route } from "@/server/http/api";
import { callService } from "@/server/services/call.service";

export const GET = route({}, async ({ req, session }) => {
  const { cursor } = parseQuery(req, z.object({ cursor: z.iso.datetime().optional() }));
  return callService.history(session!.userId, cursor);
});
