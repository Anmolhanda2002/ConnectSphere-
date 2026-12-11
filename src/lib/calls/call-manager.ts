import { emit } from "@/lib/chat/actions";
import { useCallStore } from "@/stores/call-store";
import type { CallMedia, UserSummary } from "@/types/chat";
import type { IceCandidateLike, RTCIceServerLike } from "@/types/socket";
import { startRingtone, stopRingtone } from "./ringtone";

/**
 * One-to-one WebRTC call controller.
 *
 * Roles: the caller creates the SDP offer once the callee accepts; the
 * callee answers. Socket.IO only relays signalling (offer/answer/ICE);
 * audio and video go peer-to-peer, through TURN when a direct path fails.
 *
 * Reconnection: when ICE fails or the network changes, the caller performs an
 * ICE restart (a fresh offer with iceRestart) without ending the call.
 */

const store = () => useCallStore.getState();

let pc: RTCPeerConnection | null = null;
let iceServers: RTCIceServerLike[] = [];
let pendingCandidates: RTCIceCandidateInit[] = [];
let failTimer: ReturnType<typeof setTimeout> | null = null;
let facingMode: "user" | "environment" = "user";

const MEDIA_ERRORS: Record<string, string> = {
  NotAllowedError: "Allow microphone and camera access to make calls.",
  NotFoundError: "No microphone or camera was found.",
  NotReadableError: "Your microphone or camera is in use by another app.",
};

async function getMedia(media: CallMedia): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("Calls need a secure (HTTPS) connection and a supported browser.");
  }
  try {
    return await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: media === "video" ? { facingMode, width: { ideal: 1280 }, height: { ideal: 720 } } : false,
    });
  } catch (error) {
    const name = (error as DOMException).name;
    throw new Error(MEDIA_ERRORS[name] ?? "Couldn't access your microphone or camera.");
  }
}

async function detectCameraSwitch(): Promise<boolean> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter((d) => d.kind === "videoinput").length > 1;
  } catch {
    return false;
  }
}

function createPeerConnection(callId: string): RTCPeerConnection {
  const connection = new RTCPeerConnection({ iceServers: iceServers as RTCIceServer[] });
  const local = store().call?.localStream;
  local?.getTracks().forEach((track) => connection.addTrack(track, local));

  connection.onicecandidate = (event) => {
    if (!event.candidate) return;
    const c = event.candidate.toJSON();
    void emit("call_ice_candidate", {
      callId,
      candidate: {
        candidate: c.candidate ?? "",
        sdpMid: c.sdpMid ?? null,
        sdpMLineIndex: c.sdpMLineIndex ?? null,
        usernameFragment: c.usernameFragment ?? null,
      },
    });
  };
  connection.ontrack = (event) => {
    const stream = event.streams[0] ?? new MediaStream([event.track]);
    store().set({ remoteStream: stream });
  };
  connection.onconnectionstatechange = () => {
    const state = connection.connectionState;
    if (state === "connected") {
      if (failTimer) clearTimeout(failTimer);
      failTimer = null;
      const call = store().call;
      store().set({ status: "connected", answeredAt: call?.answeredAt ?? Date.now() });
    } else if (state === "disconnected" || state === "failed") {
      store().set({ status: "reconnecting" });
      if (state === "failed") void restartIce();
      failTimer ??= setTimeout(() => void endCall("connection_lost"), 30_000);
    }
  };
  return connection;
}

async function restartIce(): Promise<void> {
  const call = store().call;
  if (!pc || !call?.callId || call.direction !== "outgoing") return;
  try {
    const offer = await pc.createOffer({ iceRestart: true });
    await pc.setLocalDescription(offer);
    await emit("call_offer", { callId: call.callId, sdp: offer.sdp ?? "", iceRestart: true });
  } catch {
    // The failure timer ends the call if recovery doesn't succeed.
  }
}

async function flushCandidates(): Promise<void> {
  if (!pc?.remoteDescription) return;
  for (const c of pendingCandidates.splice(0)) await pc.addIceCandidate(c).catch(() => undefined);
}

function cleanup(): void {
  stopRingtone();
  if (failTimer) clearTimeout(failTimer);
  failTimer = null;
  pc?.close();
  pc = null;
  pendingCandidates = [];
  const call = store().call;
  call?.localStream?.getTracks().forEach((t) => t.stop());
}

/** Shows the "call ended" state briefly, then clears it. */
function finish(reason: string): void {
  cleanup();
  store().set({ status: "ended", endReason: reason, localStream: null, remoteStream: null });
  setTimeout(() => {
    if (store().call?.status === "ended") store().clear();
  }, 2_000);
}

// ---------------------------------------------------------------------------
// User actions
// ---------------------------------------------------------------------------

export async function startCall(conversationId: string, peer: UserSummary, media: CallMedia): Promise<void> {
  if (store().call && store().call!.status !== "ended") throw new Error("You're already in a call");
  const localStream = await getMedia(media);
  store().start({
    callId: null,
    conversationId,
    peer,
    media,
    direction: "outgoing",
    status: "outgoing",
    answeredAt: null,
    endReason: null,
    muted: false,
    cameraOff: false,
    remoteMuted: false,
    remoteCameraOff: false,
    localStream,
    remoteStream: null,
    canSwitchCamera: media === "video" && (await detectCameraSwitch()),
    error: null,
  });
  const res = await emit("call_initiate", { conversationId, media });
  if (!res.ok) {
    finish(res.error.code === "CONFLICT" ? "busy" : "failed");
    store().set({ error: res.error.message });
    return;
  }
  iceServers = res.data.iceServers;
  store().set({ callId: res.data.callId });
  startRingtone("outgoing");
}

export async function acceptCall(): Promise<void> {
  const call = store().call;
  if (!call?.callId || call.direction !== "incoming") return;
  stopRingtone();
  let localStream: MediaStream;
  try {
    localStream = await getMedia(call.media);
  } catch (error) {
    store().set({ error: (error as Error).message });
    void declineCall();
    return;
  }
  store().set({
    localStream,
    status: "connecting",
    canSwitchCamera: call.media === "video" && (await detectCameraSwitch()),
  });
  const res = await emit("call_accept", { callId: call.callId });
  if (!res.ok) {
    finish("failed");
    return;
  }
  iceServers = res.data.iceServers;
  pc = createPeerConnection(call.callId);
}

export async function declineCall(): Promise<void> {
  const call = store().call;
  if (!call?.callId) return;
  await emit("call_reject", { callId: call.callId });
  finish("declined");
}

export async function endCall(reason = "hangup"): Promise<void> {
  const call = store().call;
  if (!call) return;
  if (call.callId) await emit("call_end", { callId: call.callId });
  finish(reason);
}

export function toggleMute(): void {
  const call = store().call;
  if (!call?.localStream) return;
  const muted = !call.muted;
  call.localStream.getAudioTracks().forEach((t) => (t.enabled = !muted));
  store().set({ muted });
  if (call.callId) void emit("call_state", { callId: call.callId, muted });
}

export function toggleCamera(): void {
  const call = store().call;
  if (!call?.localStream || call.media !== "video") return;
  const cameraOff = !call.cameraOff;
  call.localStream.getVideoTracks().forEach((t) => (t.enabled = !cameraOff));
  store().set({ cameraOff });
  if (call.callId) void emit("call_state", { callId: call.callId, cameraOff });
}

export async function switchCamera(): Promise<void> {
  const call = store().call;
  if (!call?.localStream || call.media !== "video") return;
  facingMode = facingMode === "user" ? "environment" : "user";
  try {
    const fresh = await navigator.mediaDevices.getUserMedia({ video: { facingMode } });
    const [newTrack] = fresh.getVideoTracks();
    if (!newTrack) return;
    newTrack.enabled = !call.cameraOff;
    const sender = pc?.getSenders().find((s) => s.track?.kind === "video");
    await sender?.replaceTrack(newTrack);
    const old = call.localStream.getVideoTracks()[0];
    if (old) {
      call.localStream.removeTrack(old);
      old.stop();
    }
    call.localStream.addTrack(newTrack);
    store().set({ localStream: new MediaStream(call.localStream.getTracks()) });
  } catch {
    facingMode = facingMode === "user" ? "environment" : "user";
  }
}

// ---------------------------------------------------------------------------
// Signalling events (wired up by the realtime bridge)
// ---------------------------------------------------------------------------

export const callEvents = {
  incoming(payload: { callId: string; conversationId: string; media: CallMedia; caller: UserSummary }): void {
    const current = store().call;
    if (current && current.status !== "ended") return; // server rejects with busy for real conflicts
    store().start({
      callId: payload.callId,
      conversationId: payload.conversationId,
      peer: payload.caller,
      media: payload.media,
      direction: "incoming",
      status: "incoming",
      answeredAt: null,
      endReason: null,
      muted: false,
      cameraOff: false,
      remoteMuted: false,
      remoteCameraOff: false,
      localStream: null,
      remoteStream: null,
      canSwitchCamera: false,
      error: null,
    });
    startRingtone("incoming");
  },

  async accepted({ callId }: { callId: string }): Promise<void> {
    const call = store().call;
    if (call?.callId !== callId || call.direction !== "outgoing") return;
    stopRingtone();
    store().set({ status: "connecting" });
    pc = createPeerConnection(callId);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    await emit("call_offer", { callId, sdp: offer.sdp ?? "" });
  },

  async offer({ callId, sdp }: { callId: string; sdp: string }): Promise<void> {
    const call = store().call;
    if (call?.callId !== callId) return;
    pc ??= createPeerConnection(callId);
    await pc.setRemoteDescription({ type: "offer", sdp });
    await flushCandidates();
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    await emit("call_answer", { callId, sdp: answer.sdp ?? "" });
  },

  async answer({ callId, sdp }: { callId: string; sdp: string }): Promise<void> {
    if (store().call?.callId !== callId || !pc) return;
    await pc.setRemoteDescription({ type: "answer", sdp });
    await flushCandidates();
  },

  async candidate({ callId, candidate }: { callId: string; candidate: IceCandidateLike }): Promise<void> {
    if (store().call?.callId !== callId) return;
    const init: RTCIceCandidateInit = {
      candidate: candidate.candidate,
      sdpMid: candidate.sdpMid,
      sdpMLineIndex: candidate.sdpMLineIndex,
      usernameFragment: candidate.usernameFragment ?? undefined,
    };
    if (pc?.remoteDescription) await pc.addIceCandidate(init).catch(() => undefined);
    else pendingCandidates.push(init);
  },

  state({ callId, muted, cameraOff }: { callId: string; muted?: boolean; cameraOff?: boolean }): void {
    if (store().call?.callId !== callId) return;
    store().set({
      ...(muted !== undefined ? { remoteMuted: muted } : {}),
      ...(cameraOff !== undefined ? { remoteCameraOff: cameraOff } : {}),
    });
  },

  ended({ callId, reason }: { callId: string; reason: string }): void {
    if (store().call?.callId === callId) finish(reason);
  },

  rejected({ callId }: { callId: string }): void {
    if (store().call?.callId === callId) finish("declined");
  },

  busy({ callId }: { callId: string }): void {
    if (store().call?.callId === callId) finish("busy");
  },

  answeredElsewhere({ callId }: { callId: string }): void {
    if (store().call?.callId !== callId) return;
    cleanup();
    store().clear();
  },
};
