"use client";

import { CheckCheck, Heart, Mic, Paperclip, Phone, Play, Smile, Video } from "lucide-react";
import { motion, useReducedMotion, type Variants } from "motion/react";
import { cn } from "@/lib/utils";

/**
 * Decorative product preview for the landing page: a sample conversation
 * drawn with the same design tokens as the real chat screen.
 */

const list: Variants = {
  hidden: {},
  show: { transition: { staggerChildren: 0.45, delayChildren: 0.4 } },
};

const item: Variants = {
  hidden: { opacity: 0, y: 12, scale: 0.97 },
  show: { opacity: 1, y: 0, scale: 1, transition: { type: "spring", stiffness: 320, damping: 26 } },
};

function Bubble({ out, children, time, className }: { out?: boolean; children: React.ReactNode; time: string; className?: string }) {
  return (
    <motion.div variants={item} className={cn("flex", out ? "justify-end" : "justify-start")}>
      <div
        className={cn(
          "max-w-[78%] rounded-bubble px-3.5 py-2 text-[13px] leading-snug shadow-soft",
          out
            ? "rounded-br-md bg-bubble-outgoing text-bubble-outgoing-foreground"
            : "rounded-bl-md bg-bubble-incoming text-bubble-incoming-foreground",
          className,
        )}
      >
        {children}
        <span className={cn("mt-0.5 flex items-center justify-end gap-1 text-[10px]", out ? "opacity-80" : "opacity-60")}>
          {time}
          {out && <CheckCheck className="size-3.5 text-receipt-read" />}
        </span>
      </div>
    </motion.div>
  );
}

function Avatar({ initials, className }: { initials: string; className?: string }) {
  return (
    <span
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-full text-xs font-semibold text-white",
        className,
      )}
    >
      {initials}
    </span>
  );
}

export function ChatPreview() {
  const reduce = useReducedMotion();

  return (
    <div className="relative mx-auto w-full max-w-[400px]" aria-hidden="true">
      {/* Glow behind the device */}
      <div className="absolute inset-6 -z-10 rounded-[3rem] bg-gradient-to-br from-primary/40 to-highlight/30 blur-3xl" />

      <motion.div
        initial={reduce ? false : { opacity: 0, y: 24, rotate: -1.5 }}
        animate={{ opacity: 1, y: 0, rotate: 0 }}
        transition={{ duration: 0.7, ease: [0.2, 0.8, 0.2, 1] }}
        className="overflow-hidden rounded-[2.25rem] border bg-surface shadow-floating ring-8 ring-foreground/5"
      >
        {/* Header */}
        <div className="flex items-center gap-3 border-b bg-surface px-4 py-3">
          <div className="relative">
            <Avatar initials="MR" className="bg-avatar-3" />
            <span className="absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-surface bg-presence-online" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">Maya Rivera</p>
            <p className="text-xs text-presence-online">online</p>
          </div>
          <Phone className="size-[18px] text-muted-foreground" />
          <Video className="size-5 text-muted-foreground" />
        </div>

        {/* Conversation */}
        <motion.div
          variants={list}
          initial={reduce ? "show" : "hidden"}
          animate="show"
          className="space-y-2.5 bg-chat-canvas px-3.5 py-4"
        >
          <motion.p variants={item} className="mx-auto w-fit rounded-full bg-surface/80 px-2.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            Today
          </motion.p>
          <Bubble time="9:41">Are we still on for the beach this weekend? 🌊</Bubble>
          <Bubble out time="9:42">
            Absolutely! Look what I found for Saturday
          </Bubble>
          <motion.div variants={item} className="flex justify-end">
            <div className="relative w-[62%] rounded-bubble rounded-br-md bg-bubble-outgoing p-1 shadow-soft">
              <div className="aspect-[4/3] rounded-[0.9rem] bg-[linear-gradient(160deg,#7dd3fc_0%,#38bdf8_38%,#fde68a_62%,#fbbf24_100%)]">
                <div className="flex h-full items-end p-2">
                  <span className="rounded-full bg-black/35 px-2 py-0.5 text-[10px] font-medium text-white backdrop-blur">
                    Sunset cove
                  </span>
                </div>
              </div>
              <span className="absolute -bottom-2.5 left-3 inline-flex items-center gap-0.5 rounded-full border bg-surface px-1.5 py-0.5 text-[11px] shadow-soft">
                <Heart className="size-3 fill-rose-500 text-rose-500" /> 2
              </span>
            </div>
          </motion.div>
          <motion.div variants={item} className="flex pt-2">
            <div className="flex w-[70%] items-center gap-2.5 rounded-bubble rounded-bl-md bg-bubble-incoming px-3 py-2.5 text-bubble-incoming-foreground shadow-soft">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground">
                <Play className="size-3.5 translate-x-px fill-current" />
              </span>
              <span className="flex h-6 flex-1 items-center gap-[3px]">
                {[40, 70, 55, 90, 35, 65, 80, 45, 60, 30, 75, 50, 40, 85, 55, 35].map((h, i) => (
                  <span key={i} className="w-[3px] rounded-full bg-current opacity-50" style={{ height: `${h}%` }} />
                ))}
              </span>
              <span className="text-[10px] opacity-60">0:14</span>
            </div>
          </motion.div>
          <Bubble out time="9:44">
            Perfect, I&apos;ll bring the snacks 😄
          </Bubble>

          {/* Typing indicator */}
          <motion.div variants={item} className="flex">
            <div className="flex items-center gap-1 rounded-bubble rounded-bl-md bg-bubble-incoming px-3.5 py-3 shadow-soft">
              {[0, 1, 2].map((i) => (
                <motion.span
                  key={i}
                  className="size-1.5 rounded-full bg-muted-foreground"
                  animate={reduce ? undefined : { y: [0, -3, 0], opacity: [0.4, 1, 0.4] }}
                  transition={{ duration: 1, repeat: Infinity, delay: i * 0.15 }}
                />
              ))}
            </div>
          </motion.div>
        </motion.div>

        {/* Composer */}
        <div className="flex items-center gap-2 border-t bg-composer px-3 py-2.5">
          <Smile className="size-5 text-muted-foreground" />
          <div className="flex-1 rounded-full bg-muted px-3.5 py-2 text-xs text-muted-foreground">Message</div>
          <Paperclip className="size-[18px] text-muted-foreground" />
          <span className="grid size-8 place-items-center rounded-full bg-primary text-primary-foreground">
            <Mic className="size-4" />
          </span>
        </div>
      </motion.div>

      {/* Floating cards */}
      <motion.div
        initial={reduce ? false : { opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: 1.6, duration: 0.5 }}
        className="absolute -left-12 top-[45%] hidden items-center gap-2.5 rounded-2xl border bg-surface/95 px-3 py-2.5 shadow-raised backdrop-blur sm:flex"
      >
        <span className="grid size-8 place-items-center rounded-full bg-success/15 text-success">
          <Video className="size-4" />
        </span>
        <div className="text-xs">
          <p className="font-semibold">Video call</p>
          <p className="text-muted-foreground">Family · 24:10</p>
        </div>
      </motion.div>

      <motion.div
        initial={reduce ? false : { opacity: 0, x: 20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: 2.1, duration: 0.5 }}
        className="absolute -right-16 top-[63%] hidden items-center gap-2 rounded-2xl border bg-surface/95 px-3 py-2.5 shadow-raised backdrop-blur sm:flex"
      >
        <div className="flex -space-x-2">
          <Avatar initials="JK" className="size-7 border-2 border-surface bg-avatar-1 text-[10px]" />
          <Avatar initials="AL" className="size-7 border-2 border-surface bg-avatar-5 text-[10px]" />
          <Avatar initials="SB" className="size-7 border-2 border-surface bg-avatar-7 text-[10px]" />
        </div>
        <div className="text-xs">
          <p className="font-semibold">Road trip 🚐</p>
          <p className="text-muted-foreground">3 new messages</p>
        </div>
      </motion.div>
    </div>
  );
}
