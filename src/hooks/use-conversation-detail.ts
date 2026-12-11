"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api-client";
import type { ConversationDetailDTO } from "@/types/chat";

export function useConversationDetail(conversationId: string | undefined) {
  return useQuery({
    queryKey: ["conversation-detail", conversationId],
    queryFn: async () =>
      (await api.get<{ conversation: ConversationDetailDTO }>(`/api/conversations/${conversationId}`)).conversation,
    enabled: !!conversationId,
    staleTime: 30_000,
  });
}
