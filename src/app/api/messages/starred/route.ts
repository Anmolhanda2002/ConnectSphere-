import { route } from "@/server/http/api";
import { messageService } from "@/server/services/message.service";

export const GET = route({}, async ({ session }) => ({ messages: await messageService.starredList(session!.userId) }));
