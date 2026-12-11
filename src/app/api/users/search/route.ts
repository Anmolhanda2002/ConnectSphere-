import { z } from "zod";
import { parseQuery, route } from "@/server/http/api";
import { userService } from "@/server/services/user.service";

export const GET = route(
  { rateLimit: [{ prefix: "user-search", points: 60, windowMs: 60_000, key: (ctx) => ctx.session?.userId ?? ctx.ip }] },
  async ({ req, session }) => {
    const { q } = parseQuery(req, z.object({ q: z.string().max(60).default("") }));
    return { users: await userService.search(session!.userId, q) };
  },
);
