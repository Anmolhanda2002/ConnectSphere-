/**
 * Synthesised ring tones (no audio assets). Browsers only allow audio after
 * a user gesture; if blocked, the call UI still shows visually.
 */
let context: AudioContext | null = null;
let timer: ReturnType<typeof setInterval> | null = null;

function beep(ctx: AudioContext, frequency: number, duration: number, delay = 0) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = "sine";
  osc.frequency.value = frequency;
  const start = ctx.currentTime + delay;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(0.12, start + 0.02);
  gain.gain.setValueAtTime(0.12, start + duration - 0.05);
  gain.gain.linearRampToValueAtTime(0, start + duration);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration);
}

export function startRingtone(kind: "incoming" | "outgoing"): void {
  stopRingtone();
  try {
    context ??= new AudioContext();
    void context.resume();
    const play = () => {
      if (!context) return;
      if (kind === "incoming") {
        beep(context, 880, 0.18);
        beep(context, 660, 0.18, 0.22);
        beep(context, 880, 0.18, 0.44);
      } else {
        beep(context, 440, 0.9);
      }
    };
    play();
    timer = setInterval(play, kind === "incoming" ? 1_800 : 3_000);
  } catch {
    // Audio unavailable.
  }
}

export function stopRingtone(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

/** Short notification chime for new messages. */
export function playMessageSound(): void {
  try {
    context ??= new AudioContext();
    if (context.state !== "running") return;
    beep(context, 740, 0.09);
    beep(context, 988, 0.12, 0.1);
  } catch {
    // Audio unavailable.
  }
}
