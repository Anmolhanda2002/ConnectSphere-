/**
 * Domain types shared by the server (DTO builders) and the browser.
 * Dates are ISO strings on the wire.
 */

export const MESSAGE_TYPES = [
  "text",
  "image",
  "video",
  "audio",
  "voice",
  "document",
  "location",
  "contact",
  "system",
] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

/** Message types the client may send (system messages are server-generated). */
export const SENDABLE_MESSAGE_TYPES = MESSAGE_TYPES.filter((t) => t !== "system") as Exclude<MessageType, "system">[];

export const ATTACHMENT_KINDS = ["image", "video", "audio", "voice", "document"] as const;
export type AttachmentKind = (typeof ATTACHMENT_KINDS)[number];

export type SystemEvent =
  | "group_created"
  | "member_added"
  | "member_joined"
  | "member_removed"
  | "member_left"
  | "role_changed"
  | "ownership_transferred"
  | "group_renamed"
  | "group_description_changed"
  | "group_avatar_changed"
  | "group_settings_changed";

export const NOTIFICATION_TYPES = [
  "new_message",
  "group_invitation",
  "group_member_added",
  "message_reaction",
  "missed_call",
  "incoming_call",
  "group_announcement",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export const CALL_STATUSES = [
  "ringing",
  "ongoing",
  "completed",
  "missed",
  "rejected",
  "busy",
  "cancelled",
  "failed",
] as const;
export type CallStatus = (typeof CALL_STATUSES)[number];
export type CallMedia = "audio" | "video";

export type MemberRole = "owner" | "admin" | "member";
export type GroupPolicy = "all" | "admins";
export type Visibility = "everyone" | "contacts" | "nobody";

export interface UserSummary {
  id: string;
  name: string;
  username: string;
  avatarUrl: string | null;
  /** Deleted accounts keep their messages but show as "Deleted account". */
  deleted?: boolean;
}

export interface UserProfile extends UserSummary {
  bio: string;
  statusMessage: string;
  isContact: boolean;
  isBlocked: boolean;
  createdAt: string;
}

export interface MeDTO {
  id: string;
  name: string;
  username: string;
  email: string;
  emailVerified: boolean;
  avatarUrl: string | null;
  bio: string;
  phone: string | null;
  statusMessage: string;
  createdAt: string;
}

export interface UserSettingsDTO {
  appearance: { mode: "light" | "dark" | "system"; accent: "blue" | "violet" | "emerald" | "rose" | "amber" };
  privacy: { lastSeen: Visibility; online: Visibility };
  notifications: {
    messages: boolean;
    groups: boolean;
    calls: boolean;
    reactions: boolean;
    sounds: boolean;
    previews: boolean;
  };
}

export interface AttachmentDTO {
  id: string;
  kind: AttachmentKind;
  fileName: string;
  mimeType: string;
  size: number;
  width: number | null;
  height: number | null;
  durationMs: number | null;
  waveform: number[];
  /** Authorised URL; redirects to a short-lived signed storage URL. */
  url: string;
  thumbnailUrl: string | null;
}

export interface ReactionSummary {
  emoji: string;
  count: number;
}

export interface ReplyPreview {
  messageId: string;
  seq: number;
  senderId: string | null;
  type: MessageType;
  preview: string;
  deleted: boolean;
}

export interface MessageDTO {
  id: string;
  conversationId: string;
  seq: number;
  senderId: string | null;
  clientMessageId: string | null;
  type: MessageType;
  text: string;
  attachments: AttachmentDTO[];
  location: { latitude: number; longitude: number; name: string } | null;
  contact: { userId: string | null; name: string; phone: string | null } | null;
  system: { event: SystemEvent; actorId: string | null; targetIds: string[]; value: string } | null;
  replyTo: ReplyPreview | null;
  forwarded: boolean;
  reactions: ReactionSummary[];
  /** The viewer's own reaction (only in per-user responses, never in broadcasts). */
  myReaction?: string | null;
  starred?: boolean;
  announcement: boolean;
  editedAt: string | null;
  deletedAt: string | null;
  pinnedAt: string | null;
  createdAt: string;
}

export interface LastMessageDTO {
  messageId: string;
  seq: number;
  senderId: string | null;
  type: MessageType;
  preview: string;
  createdAt: string;
  deleted: boolean;
}

export interface GroupSettingsDTO {
  sendPolicy: GroupPolicy;
  editInfoPolicy: GroupPolicy;
  addMembersPolicy: GroupPolicy;
}

export interface GroupInfoDTO {
  id: string;
  name: string;
  description: string;
  avatarUrl: string | null;
  ownerId: string;
  memberCount: number;
  settings: GroupSettingsDTO;
  myRole: MemberRole;
  inviteCode: string | null;
}

export interface ConversationDTO {
  id: string;
  type: "private" | "group";
  title: string;
  avatarUrl: string | null;
  peer: UserSummary | null;
  group: GroupInfoDTO | null;
  lastMessage: LastMessageDTO | null;
  lastSeq: number;
  lastActivityAt: string;
  unreadCount: number;
  myLastReadSeq: number;
  myLastDeliveredSeq: number;
  /** Every active member has read / received messages up to this seq. */
  readUpTo: number;
  deliveredUpTo: number;
  historyFromSeq: number;
  membership: "active" | "left" | "removed";
  mutedUntil: string | null;
  /** Private chats: true when either side blocked the other. */
  blocked: boolean;
  createdAt: string;
}

export interface MemberDTO {
  user: UserSummary;
  role: MemberRole;
  status: "active" | "left" | "removed";
  joinedAt: string;
  lastReadSeq: number;
  lastDeliveredSeq: number;
}

export interface ConversationDetailDTO extends ConversationDTO {
  members: MemberDTO[];
}

export interface NotificationDTO {
  id: string;
  type: NotificationType;
  actor: UserSummary | null;
  conversationId: string | null;
  referenceId: string | null;
  text: string;
  readAt: string | null;
  createdAt: string;
}

export interface CallDTO {
  id: string;
  conversationId: string;
  media: CallMedia;
  status: CallStatus;
  direction: "incoming" | "outgoing";
  peer: UserSummary;
  startedAt: string;
  answeredAt: string | null;
  endedAt: string | null;
  durationSec: number;
}

export interface PresenceDTO {
  userId: string;
  /** null when the user hides their online status from the viewer. */
  online: boolean | null;
  lastSeenAt: string | null;
  inCall?: boolean;
}

export interface SessionDTO {
  id: string;
  current: boolean;
  userAgent: string | null;
  ip: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string;
}

export interface Paginated<T> {
  items: T[];
  nextCursor: string | null;
}

export interface ApiErrorBody {
  error: { code: string; message: string; fieldErrors?: Record<string, string[]>; retryAfterMs?: number };
}
