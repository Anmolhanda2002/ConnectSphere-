"use client";

import { Pause, Play } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { formatDuration } from "@/lib/format";
import { cn } from "@/lib/utils";

const BARS = 40;

function resample(waveform: number[]): number[] {
  if (waveform.length === 0) return Array.from({ length: BARS }, (_, i) => 0.25 + 0.2 * Math.abs(Math.sin(i * 1.7)));
  return Array.from({ length: BARS }, (_, i) => waveform[Math.floor((i / BARS) * waveform.length)] ?? 0.2);
}

/** Voice-note / audio player with a seekable waveform. */
export function VoicePlayer({
  src,
  durationMs,
  waveform,
  outgoing,
}: {
  src: string;
  durationMs: number | null;
  waveform: number[];
  outgoing: boolean;
}) {
  const audio = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [duration, setDuration] = useState((durationMs ?? 0) / 1000);
  const [rate, setRate] = useState(1);
  const bars = resample(waveform);

  useEffect(() => {
    const el = audio.current;
    if (!el) return;
    const onTime = () => setProgress(el.duration ? el.currentTime / el.duration : 0);
    const onMeta = () => Number.isFinite(el.duration) && setDuration(el.duration);
    const onEnd = () => {
      setPlaying(false);
      setProgress(0);
    };
    el.addEventListener("timeupdate", onTime);
    el.addEventListener("loadedmetadata", onMeta);
    el.addEventListener("ended", onEnd);
    el.addEventListener("pause", () => setPlaying(false));
    el.addEventListener("play", () => setPlaying(true));
    return () => {
      el.removeEventListener("timeupdate", onTime);
      el.removeEventListener("loadedmetadata", onMeta);
      el.removeEventListener("ended", onEnd);
    };
  }, []);

  const toggle = () => {
    const el = audio.current;
    if (!el) return;
    if (el.paused) void el.play();
    else el.pause();
  };

  const seek = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = audio.current;
    if (!el || !el.duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    el.currentTime = ((e.clientX - rect.left) / rect.width) * el.duration;
  };

  const cycleRate = () => {
    const next = rate === 1 ? 1.5 : rate === 1.5 ? 2 : 1;
    setRate(next);
    if (audio.current) audio.current.playbackRate = next;
  };

  return (
    <div className="flex w-[min(260px,60vw)] items-center gap-2.5 py-1">
      <audio ref={audio} src={src} preload="metadata" />
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Pause" : "Play"}
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-full",
          outgoing ? "bg-primary-foreground/20 text-primary-foreground" : "bg-primary text-primary-foreground",
        )}
      >
        {playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
      </button>
      <div className="min-w-0 flex-1">
        <div className="flex h-7 cursor-pointer items-center gap-[2px]" onClick={seek} role="slider" aria-label="Seek" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100} tabIndex={0}>
          {bars.map((v, i) => (
            <span
              key={i}
              className={cn(
                "w-[3px] rounded-full transition-colors",
                i / BARS <= progress
                  ? outgoing
                    ? "bg-primary-foreground"
                    : "bg-primary"
                  : outgoing
                    ? "bg-primary-foreground/40"
                    : "bg-muted-foreground/40",
              )}
              style={{ height: `${Math.max(12, v * 100)}%` }}
            />
          ))}
        </div>
        <div className={cn("flex justify-between text-[11px]", outgoing ? "text-primary-foreground/80" : "text-muted-foreground")}>
          <span>{formatDuration(playing || progress > 0 ? progress * duration : duration)}</span>
          <button type="button" onClick={cycleRate} className="font-medium" aria-label="Playback speed">
            {rate}×
          </button>
        </div>
      </div>
    </div>
  );
}
