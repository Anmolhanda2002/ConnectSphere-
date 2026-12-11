import { objectId, parseWith, route } from "@/server/http/api";
import { conversationService } from "@/server/services/conversation.service";

export const GET = route<{ conversationId: string }>({}, async ({ params, session }) => ({
  conversation: await conversationService.get(session!.userId, parseWith(objectId, params.conversationId)),
}));
