import { objectId, parseWith, route } from "@/server/http/api";
import { messageService } from "@/server/services/message.service";

export const GET = route<{ messageId: string }>({}, async ({ params, session }) => ({
  reactions: await messageService.reactionsFor(session!.userId, parseWith(objectId, params.messageId)),
}));
