"use client";

import { AnimatePresence, motion } from "motion/react";
import { Mic, MicOff, Phone, PhoneOff, SwitchCamera, Video, VideoOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { UserAvatar } from "@/components/common/user-avatar";
import { acceptCall, declineCall, endCall, switchCamera, toggleCamera, toggleMute } from "@/lib/calls/call-manager";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useCallStore, type ActiveCall } from "@/stores/call-store";

function StreamVideo({ stream, muted, className, mirror }: { stream: MediaStream | null; muted?: boolean; className?: string; mirror?: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={cn(className, mirror && "-scale-x-100")} />;
}

function RemoteAudio({ stream }: { stream: MediaStream | null }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== stream) ref.current.srcObject = stream;
  }, [stream]);
  return <audio ref={ref} autoPlay />;
}

function useElapsed(since: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(t);
  }, [since]);
  return since ? (now - since) / 1000 : 0;
}

const END_REASONS: Record<string, string> = {
  hangup: "Call ended",
  declined: "Call declined",
  rejected: "Call declined",
  busy: "On another call",
  no_answer: "No answer",
  cancelled: "Call cancelled",
  connection_lost: "Connection lost",
  failed: "Call failed",
};

function statusText(call: ActiveCall, elapsed: number): string {
  switch (call.status) {
    case "outgoing":
      return call.callId ? "Ringing…" : "Calling…";
    case "incoming":
      return `Incoming ${call.media === "video" ? "video" : "voice"} call`;
    case "connecting":
      return "Connecting…";
    case "reconnecting":
      return "Reconnecting…";
    case "connected":
      return formatDuration(elapsed);
    case "ended":
      return call.error ?? END_REASONS[call.endReason ?? "hangup"] ?? "Call ended";
  }
}

function ControlButton({
  onClick,
  label,
  active,
  danger,
  success,
  children,
}: {
  onClick: () => void;
  label: string;
  active?: boolean;
  danger?: boolean;
  success?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      aria-pressed={active}
      className={cn(
        "flex size-14 items-center justify-center rounded-full transition-colors [&_svg]:size-6",
        danger
          ? "bg-destructive text-white hover:bg-destructive/90"
          : success
            ? "bg-success text-success-foreground hover:bg-success/90"
            : active
              ? "bg-white text-call-surface"
              : "bg-white/15 text-white hover:bg-white/25",
      )}
    >
      {children}
    </button>
  );
}

export function CallOverlay() {
  const call = useCallStore((s) => s.call);
  const elapsed = useElapsed(call?.status === "connected" ? call.answeredAt : null);

  useEffect(() => {
    if (!call || call.status === "ended") return;
    const onUnload = () => void endCall();
    window.addEventListener("beforeunload", onUnload);
    return () => window.removeEventListener("beforeunload", onUnload);
  }, [call]);

  return (
    <AnimatePresence>
      {call && call.status === "incoming" && (
        <motion.div
          key="incoming"
          initial={{ opacity: 0, y: -24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -24 }}
          className="fixed inset-x-3 top-3 z-50 mx-auto max-w-sm rounded-3xl bg-call-surface p-5 text-white shadow-floating sm:top-6"
          role="alertdialog"
          aria-label={`Incoming call from ${call.peer.name}`}
        >
          <div className="flex items-center gap-4">
            <span className="relative">
              <span className="absolute inset-0 animate-ping rounded-full bg-primary/40" />
              <UserAvatar id={call.peer.id} name={call.peer.name} src={call.peer.avatarUrl} size="lg" />
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-lg font-semibold">{call.peer.name}</p>
              <p className="flex items-center gap-1.5 text-sm text-white/70">
                {call.media === "video" ? <Video className="size-4" /> : <Phone className="size-4" />}
                {statusText(call, 0)}
              </p>
            </div>
          </div>
          <div className="mt-5 flex justify-around">
            <ControlButton danger onClick={() => void declineCall()} label="Decline">
              <PhoneOff />
            </ControlButton>
            <ControlButton success onClick={() => void acceptCall()} label="Accept">
              {call.media === "video" ? <Video /> : <Phone />}
            </ControlButton>
          </div>
        </motion.div>
      )}

      {call && call.status !== "incoming" && (
        <motion.div
          key="active"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex flex-col bg-call-surface text-white"
          role="dialog"
          aria-label={`Call with ${call.peer.name}`}
        >
          <RemoteAudio stream={call.media === "audio" ? call.remoteStream : null} />
          {call.media === "video" && call.remoteStream && !call.remoteCameraOff ? (
            <StreamVideo stream={call.remoteStream} className="absolute inset-0 size-full object-cover" />
          ) : (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
              <span className="relative">
                {(call.status === "outgoing" || call.status === "connecting") && (
                  <span className="absolute -inset-3 animate-ping rounded-full bg-primary/25" />
                )}
                <UserAvatar id={call.peer.id} name={call.peer.name} src={call.peer.avatarUrl} size="2xl" />
              </span>
              {call.media === "video" && call.remoteCameraOff && <p className="text-sm text-white/70">Camera is off</p>}
            </div>
          )}

          <div className="relative z-10 bg-gradient-to-b from-black/60 to-transparent px-6 pt-[max(1.5rem,env(safe-area-inset-top))] pb-10 text-center">
            <p className="text-xl font-semibold">{call.peer.name}</p>
            <p className={cn("mt-1 text-sm text-white/80 tabular-nums", call.status === "reconnecting" && "text-warning")}>
              {statusText(call, elapsed)}
              {call.remoteMuted && call.status === "connected" ? " · muted" : ""}
            </p>
          </div>

          {call.media === "video" && call.localStream && (
            <div className="absolute top-24 right-4 z-10 aspect-[3/4] w-28 overflow-hidden rounded-2xl bg-black shadow-floating ring-1 ring-white/20 sm:w-40">
              {call.cameraOff ? (
                <div className="flex size-full items-center justify-center">
                  <VideoOff className="size-6 text-white/60" />
                </div>
              ) : (
                <StreamVideo stream={call.localStream} muted mirror className="size-full object-cover" />
              )}
            </div>
          )}

          <div className="relative z-10 mt-auto flex items-center justify-center gap-4 bg-gradient-to-t from-black/60 to-transparent px-6 pt-12 pb-[max(2rem,env(safe-area-inset-bottom))]">
            {call.status !== "ended" && (
              <>
                <ControlButton onClick={toggleMute} label={call.muted ? "Unmute" : "Mute"} active={call.muted}>
                  {call.muted ? <MicOff /> : <Mic />}
                </ControlButton>
                {call.media === "video" && (
                  <ControlButton onClick={toggleCamera} label={call.cameraOff ? "Turn camera on" : "Turn camera off"} active={call.cameraOff}>
                    {call.cameraOff ? <VideoOff /> : <Video />}
                  </ControlButton>
                )}
                {call.canSwitchCamera && (
                  <ControlButton onClick={() => void switchCamera()} label="Switch camera">
                    <SwitchCamera />
                  </ControlButton>
                )}
              </>
            )}
            <ControlButton danger onClick={() => (call.status === "ended" ? useCallStore.getState().clear() : void endCall())} label="End call">
              <PhoneOff />
            </ControlButton>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
