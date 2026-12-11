"use client";

import { Loader2, Send, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { emit } from "@/lib/chat/actions";
import { formatDuration } from "@/lib/format";

const MIME_CANDIDATES = ["audio/webm;codecs=opus", "audio/ogg;codecs=opus", "audio/mp4", "audio/webm"];

export interface Recording {
  blob: Blob;
  durationMs: number;
  waveform: number[];
}

/**
 * Records a voice note with MediaRecorder, sampling loudness to draw a
 * waveform. Signals "recording audio…" to the other participants.
 */
export function VoiceRecorder({
  conversationId,
  onCancel,
  onDone,
}: {
  conversationId: string;
  onCancel: () => void;
  onDone: (r: Recording) => Promise<void>;
}) {
  const [elapsed, setElapsed] = useState(0);
  const [levels, setLevels] = useState<number[]>([]);
  const [sending, setSending] = useState(false);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const samples = useRef<number[]>([]);
  const started = useRef(0);
  const cancelled = useRef(false);
  const cleanupRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let audioCtx: AudioContext | null = null;
    let raf = 0;
    let typingTimer: ReturnType<typeof setInterval> | null = null;

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      } catch {
        toast.error("Allow microphone access to record voice messages.");
        onCancel();
        return;
      }
      const mimeType = MIME_CANDIDATES.find((t) => MediaRecorder.isTypeSupported(t));
      const rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorder.current = rec;
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      rec.start(250);
      started.current = performance.now();

      audioCtx = new AudioContext();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 512;
      audioCtx.createMediaStreamSource(stream).connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      let lastSample = 0;
      const tick = (now: number) => {
        setElapsed((now - started.current) / 1000);
        if (now - lastSample > 100) {
          lastSample = now;
          analyser.getByteTimeDomainData(data);
          let sum = 0;
          for (const v of data) sum += ((v - 128) / 128) ** 2;
          const level = Math.min(1, Math.sqrt(sum / data.length) * 3);
          samples.current.push(level);
          setLevels((l) => [...l.slice(-47), level]);
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);

      void emit("typing_start", { conversationId, kind: "audio" });
      typingTimer = setInterval(() => void emit("typing_start", { conversationId, kind: "audio" }), 4_000);
    })();

    cleanupRef.current = () => {
      cancelAnimationFrame(raf);
      if (typingTimer) clearInterval(typingTimer);
      void emit("typing_stop", { conversationId });
      stream?.getTracks().forEach((t) => t.stop());
      void audioCtx?.close();
    };
    return () => {
      cancelled.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
      cleanupRef.current();
    };
  }, [conversationId, onCancel]);

  const finish = () => {
    const rec = recorder.current;
    if (!rec) return;
    setSending(true);
    rec.onstop = async () => {
      cleanupRef.current();
      if (cancelled.current) return;
      const blob = new Blob(chunks.current, { type: rec.mimeType || "audio/webm" });
      const durationMs = Math.round(performance.now() - started.current);
      if (durationMs < 700 || blob.size === 0) {
        toast.info("Hold on a little longer to record a voice message.");
        onCancel();
        return;
      }
      // Downsample to 64 bars for storage.
      const all = samples.current;
      const waveform = Array.from({ length: 64 }, (_, i) => {
        const slice = all.slice(Math.floor((i / 64) * all.length), Math.floor(((i + 1) / 64) * all.length));
        return slice.length ? Math.max(...slice) : 0;
      });
      await onDone({ blob, durationMs, waveform });
    };
    rec.stop();
  };

  return (
    <div className="flex flex-1 items-center gap-3">
      <Button
        variant="ghost"
        size="icon-lg"
        onClick={() => {
          cancelled.current = true;
          recorder.current?.stop();
          onCancel();
        }}
        aria-label="Discard recording"
        disabled={sending}
      >
        <Trash2 className="text-destructive" />
      </Button>
      <span className="flex items-center gap-2 font-mono text-sm tabular-nums">
        <span className="size-2.5 animate-pulse rounded-full bg-destructive" aria-hidden />
        {formatDuration(elapsed)}
      </span>
      <div className="flex h-8 flex-1 items-center gap-[2px] overflow-hidden" aria-hidden>
        {levels.map((l, i) => (
          <span key={i} className="w-[3px] shrink-0 rounded-full bg-primary/70" style={{ height: `${Math.max(10, l * 100)}%` }} />
        ))}
      </div>
      <Button size="icon-lg" className="rounded-full" onClick={finish} disabled={sending} aria-label="Send voice message">
        {sending ? <Loader2 className="animate-spin" /> : <Send />}
      </Button>
    </div>
  );
}
