/**
 * ConnectSphere Socket.IO event contract.
 *
 * This file is the single source of truth for event names and payload types
 * shared by the server and the browser. The compile-time checks at the
 * bottom keep the runtime allowlist in sync.
 *
 * Conventions
 *  - Event names are snake_case.
 *  - Client → server events always take `(payload, ack)` and the ack always
 *    receives an {@link AckResponse} envelope.
 *  - The server never trusts identity fields in payloads; the acting user is
 *    taken from the authenticated handshake.
 */
import type {
  CallMedia,
  ConversationDTO,
  GroupSettingsDTO,
  MemberRole,
  MessageDTO,
  NotificationDTO,
  PresenceDTO,
  ReactionSummary,
  UserSummary,
} from "./chat";

/** Socket.IO HTTP path. Must match the server and any reverse-proxy rules. */
export const SOCKET_PATH = "/socket.io";

export type SocketErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "UNKNOWN_EVENT"
  | "INTERNAL_ERROR"
  // Client-side only: produced locally when the server does not answer.
  | "TIMEOUT";

export interface SocketError {
  code: SocketErrorCode;
  message: string;
  /** Field-level validation messages, keyed by payload path. */
  fieldErrors?: Record<string, string[]>;
  retryAfterMs?: number;
}

export type AckResponse<T> = { ok: true; data: T } | { ok: false; error: SocketError };

export type Ack<T> = (response: AckResponse<T>) => void;

/** Error payload attached to `connect_error` when the handshake is refused. */
export interface HandshakeErrorData {
  code: Extract<SocketErrorCode, "UNAUTHORIZED" | "FORBIDDEN" | "INTERNAL_ERROR">;
}

type Empty = Record<string, never>;

// ---------------------------------------------------------------------------
// Client → server
// ---------------------------------------------------------------------------

export interface SystemPingPayload {
  /** Client clock (ms since epoch) when the ping was sent; echoed back for RTT. */
  sentAt: number;
}

export interface SystemPingResponse {
  sentAt: number;
  serverTime: number;
  instanceId: string;
}

export interface MessageSendPayload {
  /** Client-generated idempotency key (UUID). Re-sending the same key never duplicates. */
  clientMessageId: string;
  conversationId: string;
  type: Exclude<MessageDTO["type"], "system">;
  text?: string;
  attachmentIds?: string[];
  replyToId?: string;
  location?: { latitude: number; longitude: number; name?: string };
  contact?: { userId?: string; name: string; phone?: string };
  announcement?: boolean;
}

export interface CallSignalPayload {
  callId: string;
}

/** Payload and acknowledgement types for every client → server event. */
export interface ClientEventMap {
  system_ping: { payload: SystemPingPayload; response: SystemPingResponse };

  conversation_create: { payload: { userId: string }; response: { conversation: ConversationDTO } };
  conversation_mute: { payload: { conversationId: string; until: string | null }; response: Empty };

  message_send: { payload: MessageSendPayload; response: { message: MessageDTO; duplicate: boolean } };
  message_edit: { payload: { messageId: string; text: string }; response: { message: MessageDTO } };
  message_delete: { payload: { messageId: string; scope: "me" | "everyone" }; response: Empty };
  message_forward: {
    payload: { messageId: string; conversationIds: string[] };
    response: { messages: MessageDTO[] };
  };
  message_reaction: {
    payload: { messageId: string; emoji: string | null };
    response: { reactions: ReactionSummary[]; myReaction: string | null };
  };
  message_pin: { payload: { messageId: string; pinned: boolean }; response: Empty };
  message_star: { payload: { messageId: string; starred: boolean }; response: Empty };

  /** Batched delivery acknowledgements: "I have received everything up to seq". */
  message_delivered: { payload: { items: Array<{ conversationId: string; seq: number }> }; response: Empty };
  /** "I have read everything up to seq in this conversation". */
  message_read: { payload: { conversationId: string; seq: number }; response: Empty };

  typing_start: { payload: { conversationId: string; kind?: "text" | "audio" }; response: Empty };
  typing_stop: { payload: { conversationId: string }; response: Empty };

  presence_subscribe: { payload: { userIds: string[] }; response: { presences: PresenceDTO[] } };
  presence_unsubscribe: { payload: { userIds: string[] }; response: Empty };

  group_create: {
    payload: { name: string; description?: string; memberIds: string[]; avatarAttachmentId?: string };
    response: { conversation: ConversationDTO };
  };
  group_update: {
    payload: {
      conversationId: string;
      name?: string;
      description?: string;
      avatarAttachmentId?: string | null;
      settings?: Partial<GroupSettingsDTO>;
    };
    response: Empty;
  };
  group_add_members: { payload: { conversationId: string; userIds: string[] }; response: { added: string[] } };
  group_remove_member: { payload: { conversationId: string; userId: string }; response: Empty };
  group_leave: { payload: { conversationId: string }; response: Empty };
  group_set_role: {
    payload: { conversationId: string; userId: string; role: Exclude<MemberRole, "owner"> };
    response: Empty;
  };
  group_transfer_ownership: { payload: { conversationId: string; userId: string }; response: Empty };
  group_invite_link: {
    payload: { conversationId: string; action: "create" | "revoke" };
    response: { inviteCode: string | null };
  };
  group_join: { payload: { inviteCode: string }; response: { conversation: ConversationDTO } };

  call_initiate: {
    payload: { conversationId: string; media: CallMedia };
    response: { callId: string; iceServers: RTCIceServerLike[] };
  };
  call_accept: { payload: CallSignalPayload; response: { iceServers: RTCIceServerLike[] } };
  call_reject: { payload: CallSignalPayload; response: Empty };
  call_end: { payload: CallSignalPayload; response: Empty };
  call_offer: { payload: CallSignalPayload & { sdp: string; iceRestart?: boolean }; response: Empty };
  call_answer: { payload: CallSignalPayload & { sdp: string }; response: Empty };
  call_ice_candidate: { payload: CallSignalPayload & { candidate: IceCandidateLike }; response: Empty };
  call_state: { payload: CallSignalPayload & { muted?: boolean; cameraOff?: boolean }; response: Empty };

  notification_read: { payload: { ids?: string[]; all?: boolean }; response: { unreadCount: number } };
}

export interface RTCIceServerLike {
  urls: string | string[];
  username?: string;
  credential?: string;
}

export interface IceCandidateLike {
  candidate: string;
  sdpMid: string | null;
  sdpMLineIndex: number | null;
  usernameFragment?: string | null;
}

export type ClientEventName = keyof ClientEventMap;
export type ClientEventPayload<E extends ClientEventName> = ClientEventMap[E]["payload"];
export type ClientEventResponse<E extends ClientEventName> = ClientEventMap[E]["response"];

export type ClientToServerEvents = {
  [E in ClientEventName]: (payload: ClientEventPayload<E>, ack: Ack<ClientEventResponse<E>>) => void;
};

/** Runtime allowlist. Any event not listed here is rejected by the server. */
export const CLIENT_EVENTS = [
  "system_ping",
  "conversation_create",
  "conversation_mute",
  "message_send",
  "message_edit",
  "message_delete",
  "message_forward",
  "message_reaction",
  "message_pin",
  "message_star",
  "message_delivered",
  "message_read",
  "typing_start",
  "typing_stop",
  "presence_subscribe",
  "presence_unsubscribe",
  "group_create",
  "group_update",
  "group_add_members",
  "group_remove_member",
  "group_leave",
  "group_set_role",
  "group_transfer_ownership",
  "group_invite_link",
  "group_join",
  "call_initiate",
  "call_accept",
  "call_reject",
  "call_end",
  "call_offer",
  "call_answer",
  "call_ice_candidate",
  "call_state",
  "notification_read",
] as const satisfies readonly ClientEventName[];

/** Events whose cost against the rate limit is higher than 1. */
export const EVENT_COSTS: Partial<Record<ClientEventName, number>> = {
  message_forward: 5,
  group_create: 5,
  group_add_members: 3,
  group_join: 3,
  call_initiate: 3,
};

/** High-frequency signalling events that bypass the general rate limit. */
export const UNMETERED_EVENTS: ReadonlySet<ClientEventName> = new Set(["call_ice_candidate", "typing_stop"]);

// ---------------------------------------------------------------------------
// Server → client
// ---------------------------------------------------------------------------

export interface SessionExpiredPayload {
  reason: "expired" | "revoked";
}

export interface ReceiptPayload {
  conversationId: string;
  userId: string;
  lastDeliveredSeq: number;
  lastReadSeq: number;
  /** Minimum over all active members — messages up to here are delivered / read by everyone. */
  deliveredUpTo: number;
  readUpTo: number;
}

export interface ServerToClientEvents {
  /** The session behind this connection ended; the client must re-authenticate. */
  session_expired: (payload: SessionExpiredPayload) => void;

  message_new: (payload: { message: MessageDTO }) => void;
  message_edited: (payload: { message: MessageDTO }) => void;
  message_deleted: (payload: { conversationId: string; messageId: string; scope: "me" | "everyone" }) => void;
  message_reaction_updated: (payload: {
    conversationId: string;
    messageId: string;
    reactions: ReactionSummary[];
    userId: string;
    emoji: string | null;
  }) => void;
  message_pinned: (payload: { conversationId: string; messageId: string; pinned: boolean; by: string }) => void;
  message_starred: (payload: { conversationId: string; messageId: string; starred: boolean }) => void;
  message_delivered: (payload: ReceiptPayload) => void;
  conversation_read: (payload: ReceiptPayload) => void;

  user_typing: (payload: { conversationId: string; userId: string; isTyping: boolean; kind: "text" | "audio" }) => void;

  presence_update: (payload: PresenceDTO) => void;
  /** Privacy settings changed — re-subscribe to refresh what you may see. */
  presence_invalidate: (payload: { userId: string }) => void;

  conversation_created: (payload: { conversation: ConversationDTO }) => void;
  conversation_updated: (payload: { conversationId: string }) => void;
  conversation_deleted: (payload: { conversationId: string; reason: "removed" | "left" }) => void;

  group_updated: (payload: { conversationId: string }) => void;
  group_member_added: (payload: { conversationId: string; users: UserSummary[]; by: string }) => void;
  group_member_removed: (payload: { conversationId: string; userId: string; by: string }) => void;
  group_member_left: (payload: { conversationId: string; userId: string }) => void;
  group_role_updated: (payload: { conversationId: string; userId: string; role: MemberRole }) => void;

  call_incoming: (payload: { callId: string; conversationId: string; media: CallMedia; caller: UserSummary }) => void;
  call_accepted: (payload: { callId: string }) => void;
  call_rejected: (payload: { callId: string }) => void;
  call_busy: (payload: { callId: string }) => void;
  call_ended: (payload: { callId: string; reason: string; durationSec: number }) => void;
  /** Another device of the callee answered or declined. */
  call_answered_elsewhere: (payload: { callId: string }) => void;
  call_offer: (payload: { callId: string; sdp: string; iceRestart?: boolean }) => void;
  call_answer: (payload: { callId: string; sdp: string }) => void;
  call_ice_candidate: (payload: { callId: string; candidate: IceCandidateLike }) => void;
  call_state: (payload: { callId: string; muted?: boolean; cameraOff?: boolean }) => void;

  notification_new: (payload: { notification: NotificationDTO }) => void;
  notification_count_update: (payload: { unreadCount: number }) => void;
}

// ---------------------------------------------------------------------------
// Compile-time guards
// ---------------------------------------------------------------------------

type MissingFromAllowlist = Exclude<ClientEventName, (typeof CLIENT_EVENTS)[number]>;
// If this line fails to compile, add the missing event name to CLIENT_EVENTS.
export const allowlistIsComplete: [MissingFromAllowlist] extends [never] ? true : MissingFromAllowlist = true;
