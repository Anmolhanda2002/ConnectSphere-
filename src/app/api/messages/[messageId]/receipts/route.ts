import { objectId, parseWith, route } from "@/server/http/api";
import { messageService } from "@/server/services/message.service";

export const GET = route<{ messageId: string }>({}, async ({ params, session }) =>
  messageService.receipts(session!.userId, parseWith(objectId, params.messageId)),
);
