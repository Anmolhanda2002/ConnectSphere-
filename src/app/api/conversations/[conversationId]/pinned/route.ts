import { objectId, parseWith, route } from "@/server/http/api";
import { messageService } from "@/server/services/message.service";

export const GET = route<{ conversationId: string }>({}, async ({ params, session }) => ({
  messages: await messageService.pinned(session!.userId, parseWith(objectId, params.conversationId)),
}));
