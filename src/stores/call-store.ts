import { create } from "zustand";
import type { CallMedia, UserSummary } from "@/types/chat";

export type CallStatus = "outgoing" | "incoming" | "connecting" | "connected" | "reconnecting" | "ended";

export interface ActiveCall {
  callId: string | null;
  conversationId: string;
  peer: UserSummary;
  media: CallMedia;
  direction: "outgoing" | "incoming";
  status: CallStatus;
  answeredAt: number | null;
  endReason: string | null;
  muted: boolean;
  cameraOff: boolean;
  remoteMuted: boolean;
  remoteCameraOff: boolean;
  localStream: MediaStream | null;
  remoteStream: MediaStream | null;
  canSwitchCamera: boolean;
  error: string | null;
}

interface CallState {
  call: ActiveCall | null;
  set: (patch: Partial<ActiveCall>) => void;
  start: (call: ActiveCall) => void;
  clear: () => void;
}

export const useCallStore = create<CallState>()((set) => ({
  call: null,
  set: (patch) => set((s) => (s.call ? { call: { ...s.call, ...patch } } : {})),
  start: (call) => set({ call }),
  clear: () => set({ call: null }),
}));
