"use client";

import { createContext, useContext } from "react";
import type { ConversationDTO, MessageDTO, UserSummary } from "@/types/chat";

export interface ChatContextValue {
  conversation: ConversationDTO;
  meId: string;
  isAdmin: boolean;
  canSend: boolean;
  /** Resolves a sender for group messages (falls back to the peer in private chats). */
  userById: (id: string | null) => UserSummary | undefined;
  jumpTo: (seq: number) => void;
  openForward: (m: MessageDTO) => void;
  openInfo: (m: MessageDTO) => void;
  openDelete: (m: MessageDTO) => void;
}

const ChatContext = createContext<ChatContextValue | null>(null);

export const ChatContextProvider = ChatContext.Provider;

export function useChat(): ChatContextValue {
  const ctx = useContext(ChatContext);
  if (!ctx) throw new Error("useChat must be used inside a conversation");
  return ctx;
}
