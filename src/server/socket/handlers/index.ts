import type { ClientEventName } from "@/types/socket";
import type { AppSocket } from "../socket-events";
import { callHandlers } from "./call.handler";
import { conversationHandlers } from "./conversation.handler";
import { bindHandler, type EventHandler, type HandlerContext } from "./define-handler";
import { groupHandlers } from "./group.handler";
import { messageHandlers } from "./message.handler";
import { notificationHandlers } from "./notification.handler";
import { presenceHandlers } from "./presence.handler";
import { reactionHandlers } from "./reaction.handler";
import { receiptHandlers } from "./receipt.handler";
import { systemPingHandler } from "./system.handler";
import { typingHandlers } from "./typing.handler";

export const ALL_HANDLERS: Array<EventHandler<ClientEventName>> = [
  systemPingHandler,
  ...conversationHandlers,
  ...messageHandlers,
  ...reactionHandlers,
  ...receiptHandlers,
  ...typingHandlers,
  ...presenceHandlers,
  ...groupHandlers,
  ...callHandlers,
  ...notificationHandlers,
] as Array<EventHandler<ClientEventName>>;

/** Registers every client event handler on a newly authenticated socket. */
export function registerHandlers(socket: AppSocket, ctx: Omit<HandlerContext, "socket" | "userId">): void {
  for (const handler of ALL_HANDLERS) bindHandler(socket, handler, ctx);
}
