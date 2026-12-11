import {
  ArrowRight,
  BellRing,
  CheckCheck,
  ChevronDown,
  EyeOff,
  FileText,
  Forward,
  Globe,
  Lock,
  MessageCircle,
  Mic,
  MonitorSmartphone,
  Phone,
  Pin,
  Reply,
  Search,
  ShieldCheck,
  Smile,
  UserPlus,
  Users,
  Video,
  WifiOff,
  Zap,
} from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { ChatPreview } from "@/components/marketing/chat-preview";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const HIGHLIGHTS = [
  { icon: Zap, title: "Instant", body: "Messages arrive the moment they're sent" },
  { icon: Globe, title: "No download", body: "Runs right in your browser" },
  { icon: WifiOff, title: "Never miss a thing", body: "Catch up on everything after being offline" },
  { icon: Lock, title: "Private", body: "Only people in a chat can read it" },
] as const;

const PRIVACY = [
  { icon: EyeOff, text: "Choose who sees your last seen, profile photo and read receipts" },
  { icon: ShieldCheck, text: "Block and report anyone, in a couple of taps" },
  { icon: BellRing, text: "Mute noisy chats and control every notification" },
  { icon: MonitorSmartphone, text: "See every device you're signed in on and sign any of them out" },
] as const;

const STEPS = [
  { icon: UserPlus, title: "Create your account", body: "Sign up with your name and e-mail. It takes less than a minute." },
  { icon: Search, title: "Find your people", body: "Search friends by name or username and add them to your contacts." },
  { icon: MessageCircle, title: "Start talking", body: "Send a message, create a group or start a call. That's it." },
] as const;

const FAQ = [
  {
    q: "Is ConnectSphere free?",
    a: "Yes. Creating an account, chatting, joining groups and making calls are all free, with no ads.",
  },
  {
    q: "Do I need to install anything?",
    a: "No. ConnectSphere works in any modern browser on your phone, tablet or computer. Just sign in and start chatting.",
  },
  {
    q: "Can I use it on more than one device?",
    a: "Yes. Sign in on as many devices as you like and your chats stay in sync. You can see and sign out any device from Settings.",
  },
  {
    q: "What happens to messages sent while I'm offline?",
    a: "They wait for you. As soon as you're back online, everything you missed arrives in order, with read ticks updated for the sender.",
  },
  {
    q: "Can I take back a message?",
    a: "Yes. You can edit a message you sent or delete it, and reply to, forward, react to or pin any message in the chat.",
  },
  {
    q: "Who can see my profile and when I was last online?",
    a: "You decide. In Privacy settings you can limit your last seen, profile photo and read receipts, and block anyone at any time.",
  },
] as const;

function SectionIntro({ eyebrow, title, body, id }: { eyebrow: string; title: string; body?: string; id?: string }) {
  return (
    <div className="mx-auto max-w-2xl text-center">
      <p className="text-sm font-semibold uppercase tracking-wider text-primary">{eyebrow}</p>
      <h2 id={id} className="mt-2 text-balance text-3xl font-bold tracking-tight sm:text-4xl">
        {title}
      </h2>
      {body && <p className="mt-4 text-pretty text-muted-foreground">{body}</p>}
    </div>
  );
}

function FeatureCard({
  icon: Icon,
  title,
  body,
  className,
  children,
}: {
  icon: typeof MessageCircle;
  title: string;
  body: string;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <li
      className={cn(
        "group relative flex flex-col overflow-hidden rounded-3xl border bg-surface p-6 shadow-soft transition-all duration-300 hover:-translate-y-1 hover:shadow-raised",
        className,
      )}
    >
      <span className="grid size-11 place-items-center rounded-xl bg-gradient-to-br from-primary/15 to-highlight/15 text-primary transition-transform duration-300 group-hover:scale-110">
        <Icon className="size-5" />
      </span>
      <h3 className="mt-4 text-lg font-semibold">{title}</h3>
      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">{body}</p>
      {children && <div className="mt-6 flex flex-1 items-end">{children}</div>}
    </li>
  );
}

/* Small decorative illustrations for the feature cards (aria-hidden). */

function GroupVisual() {
  const members = [
    ["MA", "bg-violet-500"],
    ["JS", "bg-emerald-500"],
    ["PK", "bg-amber-500"],
    ["LR", "bg-sky-500"],
    ["TN", "bg-rose-500"],
  ] as const;
  return (
    <div aria-hidden="true" className="w-full rounded-2xl border bg-background/60 p-4">
      <div className="flex items-center justify-between">
        <div className="flex -space-x-2.5">
          {members.map(([initials, color]) => (
            <span
              key={initials}
              className={cn(
                "grid size-9 place-items-center rounded-full border-2 border-surface text-[11px] font-semibold text-white",
                color,
              )}
            >
              {initials}
            </span>
          ))}
          <span className="grid size-9 place-items-center rounded-full border-2 border-surface bg-muted text-[11px] font-semibold text-muted-foreground">
            +8
          </span>
        </div>
        <span className="rounded-full bg-primary/10 px-2.5 py-1 text-[11px] font-medium text-primary">Admin</span>
      </div>
      <div className="mt-4 space-y-2 text-[13px]">
        <p className="w-fit max-w-[85%] rounded-2xl rounded-bl-md bg-bubble-incoming px-3 py-2 text-bubble-incoming-foreground">
          <span className="block text-[11px] font-semibold text-violet-500">Maya</span>
          Saturday hike, who&apos;s in? 🥾
        </p>
        <div className="flex gap-1.5 pl-1">
          {["👍 6", "🔥 3", "🙋 4"].map((r) => (
            <span key={r} className="rounded-full border bg-surface px-2 py-0.5 text-[11px] shadow-soft">
              {r}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

function CallVisual() {
  return (
    <div
      aria-hidden="true"
      className="relative w-full overflow-hidden rounded-2xl bg-gradient-to-br from-slate-800 to-slate-950 p-5 text-white"
    >
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,rgba(56,189,248,0.25),transparent_60%)]" />
      <div className="relative flex flex-col items-center">
        <span className="relative grid size-16 place-items-center rounded-full bg-emerald-500 text-lg font-semibold">
          <span className="absolute inset-0 animate-ping rounded-full bg-emerald-400/40 motion-reduce:animate-none" />
          JS
        </span>
        <p className="mt-3 font-semibold">Jordan</p>
        <p className="text-xs text-white/60">04:12</p>
        <div className="mt-4 flex gap-3">
          <span className="grid size-10 place-items-center rounded-full bg-white/15">
            <Mic className="size-4" />
          </span>
          <span className="grid size-10 place-items-center rounded-full bg-white/15">
            <Video className="size-4" />
          </span>
          <span className="grid size-10 place-items-center rounded-full bg-red-500">
            <Phone className="size-4 rotate-[135deg]" />
          </span>
        </div>
      </div>
    </div>
  );
}

function VoiceNoteVisual() {
  const bars = [6, 12, 18, 10, 22, 14, 8, 20, 16, 9, 13, 21, 7, 15, 11, 18, 6, 12];
  return (
    <div aria-hidden="true" className="w-full space-y-2.5">
      <div className="ml-auto flex w-fit items-center gap-2.5 rounded-2xl rounded-br-md bg-bubble-outgoing px-3 py-2.5 text-bubble-outgoing-foreground shadow-soft">
        <span className="grid size-7 place-items-center rounded-full bg-white/20">
          <Mic className="size-3.5" />
        </span>
        <span className="flex h-6 items-center gap-[3px]">
          {bars.map((h, i) => (
            <span key={i} className="w-[3px] rounded-full bg-current opacity-80" style={{ height: h }} />
          ))}
        </span>
        <span className="text-[11px] opacity-80">0:14</span>
      </div>
      <div className="flex w-fit items-center gap-2.5 rounded-2xl rounded-bl-md bg-bubble-incoming px-3 py-2.5 text-[13px] text-bubble-incoming-foreground shadow-soft">
        <FileText className="size-5 text-primary" />
        <span>
          <span className="block font-medium">trip-plan.pdf</span>
          <span className="text-[11px] text-muted-foreground">2.4 MB</span>
        </span>
      </div>
    </div>
  );
}

function ReceiptsVisual() {
  return (
    <div aria-hidden="true" className="w-full space-y-2.5 text-[13px]">
      <div className="ml-auto w-fit rounded-2xl rounded-br-md bg-bubble-outgoing px-3 py-2 text-bubble-outgoing-foreground shadow-soft">
        See you at 7!
        <span className="ml-2 inline-flex items-center gap-0.5 text-[10px] opacity-80">
          19:02 <CheckCheck className="size-3.5 text-receipt-read" />
        </span>
      </div>
      <div className="flex w-fit items-center gap-1 rounded-2xl rounded-bl-md bg-bubble-incoming px-3.5 py-3 shadow-soft">
        {[0, 150, 300].map((d) => (
          <span
            key={d}
            className="size-1.5 animate-bounce rounded-full bg-muted-foreground motion-reduce:animate-none"
            style={{ animationDelay: `${d}ms` }}
          />
        ))}
      </div>
    </div>
  );
}

function ToolsVisual() {
  const tools = [
    { icon: Reply, label: "Reply" },
    { icon: Smile, label: "React" },
    { icon: Pin, label: "Pin" },
    { icon: Forward, label: "Forward" },
  ];
  return (
    <div aria-hidden="true" className="grid w-full grid-cols-4 gap-2">
      {tools.map(({ icon: Icon, label }) => (
        <span
          key={label}
          className="flex flex-col items-center gap-1.5 rounded-xl border bg-background/60 py-3 text-[11px] text-muted-foreground"
        >
          <Icon className="size-4 text-primary" />
          {label}
        </span>
      ))}
    </div>
  );
}

function SearchVisual() {
  return (
    <div aria-hidden="true" className="w-full rounded-2xl border bg-background/60 p-3 text-[13px]">
      <div className="flex items-center gap-2 rounded-xl border bg-surface px-3 py-2 text-muted-foreground">
        <Search className="size-4" />
        <span className="text-foreground">tickets</span>
      </div>
      <ul className="mt-2 space-y-1">
        {[
          ["Family", "I booked the tickets for Friday"],
          ["Weekend crew", "Who has the concert tickets?"],
        ].map(([chat, text]) => (
          <li key={chat} className="rounded-lg px-2 py-1.5">
            <span className="block text-[11px] font-semibold text-primary">{chat}</span>
            <span className="text-muted-foreground">{text}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function HomePage() {
  return (
    <div className="relative isolate flex min-h-dvh flex-col overflow-x-hidden">
      {/* Background decoration */}
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10">
        <div className="absolute -top-48 left-1/2 h-[36rem] w-[64rem] -translate-x-1/2 rounded-full bg-gradient-to-br from-primary/20 via-highlight/15 to-transparent blur-3xl" />
        <div className="absolute inset-x-0 top-0 h-[44rem] bg-[radial-gradient(var(--border)_1px,transparent_1px)] [background-size:22px_22px] [mask-image:linear-gradient(to_bottom,black,transparent)] opacity-60" />
      </div>

      <header className="sticky top-0 z-30 border-b border-transparent bg-background/70 backdrop-blur-lg supports-[backdrop-filter]:bg-background/60">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <Link href="/" aria-label="ConnectSphere home">
            <Logo />
          </Link>
          <nav aria-label="Main" className="hidden items-center gap-7 text-sm text-muted-foreground md:flex">
            <a href="#features" className="transition-colors hover:text-foreground">
              Features
            </a>
            <a href="#privacy" className="transition-colors hover:text-foreground">
              Privacy
            </a>
            <a href="#how-it-works" className="transition-colors hover:text-foreground">
              How it works
            </a>
            <a href="#faq" className="transition-colors hover:text-foreground">
              FAQ
            </a>
          </nav>
          <div className="flex items-center gap-1.5 sm:gap-2">
            <ThemeToggle />
            <Button asChild variant="ghost">
              <Link href="/login">Sign in</Link>
            </Button>
            <Button asChild className="hidden min-[400px]:inline-flex">
              <Link href="/register">Get started</Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto grid w-full max-w-6xl items-center gap-14 px-4 pb-16 pt-12 sm:px-6 lg:grid-cols-[1.1fr_1fr] lg:gap-10 lg:pb-20 lg:pt-20">
          <div className="space-y-8 text-center lg:text-left">
            <p className="mx-auto inline-flex items-center gap-2 rounded-full border bg-surface/80 px-3.5 py-1.5 text-xs font-medium text-muted-foreground shadow-soft backdrop-blur lg:mx-0">
              <span className="relative flex size-2">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-presence-online opacity-60" />
                <span className="relative inline-flex size-2 rounded-full bg-presence-online" />
              </span>
              Chats, groups and calls in one place
            </p>
            <h1 className="text-balance text-4xl font-bold tracking-tight sm:text-5xl lg:text-[3.6rem] lg:leading-[1.05]">
              Stay close to the people{" "}
              <span className="bg-gradient-to-r from-primary to-highlight bg-clip-text text-transparent">
                who matter most.
              </span>
            </h1>
            <p className="mx-auto max-w-xl text-pretty text-lg text-muted-foreground lg:mx-0">
              Message friends, plan with your groups and hop on a video call, all from one simple app that feels
              just as good on your phone as on your computer.
            </p>
            <div className="flex flex-col items-center justify-center gap-3 sm:flex-row lg:justify-start">
              <Button asChild size="lg" className="h-12 w-full px-6 text-base shadow-raised sm:w-auto">
                <Link href="/register">
                  Create your free account
                  <ArrowRight className="size-4" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="h-12 w-full px-6 text-base sm:w-auto">
                <Link href="/login">I already have an account</Link>
              </Button>
            </div>
            <ul className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground lg:justify-start">
              {["Free to use", "No ads", "Works in your browser"].map((t) => (
                <li key={t} className="inline-flex items-center gap-1.5">
                  <CheckCheck className="size-4 text-primary" />
                  {t}
                </li>
              ))}
            </ul>
          </div>

          <ChatPreview />
        </section>

        {/* Highlights strip */}
        <section aria-label="Highlights" className="mx-auto w-full max-w-6xl px-4 pb-20 sm:px-6 lg:pb-24">
          <ul className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl border bg-border shadow-soft lg:grid-cols-4">
            {HIGHLIGHTS.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex flex-col gap-2 bg-surface p-5 sm:flex-row sm:items-center sm:gap-4 sm:p-6">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                  <Icon className="size-5" />
                </span>
                <span>
                  <span className="block font-semibold">{title}</span>
                  <span className="block text-sm text-muted-foreground">{body}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        {/* Features */}
        <section id="features" className="scroll-mt-20 border-t bg-surface/50 py-20 lg:py-24">
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
            <SectionIntro
              eyebrow="Everything you need"
              title="All the ways you like to talk"
              body="From a quick “on my way” to a long catch-up call, ConnectSphere keeps every conversation easy."
            />
            <ul className="mt-12 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
              <FeatureCard
                icon={Users}
                title="Group chats"
                body="Plan trips, run clubs or keep the family in one place, with admins who decide who can post and invite links to bring people in."
                className="lg:col-span-2"
              >
                <GroupVisual />
              </FeatureCard>
              <FeatureCard
                icon={Video}
                title="Voice & video calls"
                body="Go from a chat to a crisp one-to-one call with a single tap."
              >
                <CallVisual />
              </FeatureCard>
              <FeatureCard
                icon={Mic}
                title="Photos, files & voice notes"
                body="Share pictures, videos, documents and quick voice messages without leaving the chat."
              >
                <VoiceNoteVisual />
              </FeatureCard>
              <FeatureCard
                icon={CheckCheck}
                title="Know when it's read"
                body="Ticks show when a message is delivered and read, and you'll see when someone is typing."
              >
                <ReceiptsVisual />
              </FeatureCard>
              <FeatureCard
                icon={Search}
                title="Find anything"
                body="Search across all your chats to find that address, link or plan in seconds."
              >
                <SearchVisual />
              </FeatureCard>
              <FeatureCard
                icon={Reply}
                title="Say it your way"
                body="Reply to a specific message, react with an emoji, forward it on, pin what matters, or edit and delete what you sent."
                className="lg:col-span-3"
              >
                <ToolsVisual />
              </FeatureCard>
            </ul>
          </div>
        </section>

        {/* Privacy */}
        <section id="privacy" className="scroll-mt-20 py-20 lg:py-24">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 sm:px-6 lg:grid-cols-2">
            <div>
              <p className="text-sm font-semibold uppercase tracking-wider text-primary">You&apos;re in control</p>
              <h2 className="mt-2 text-balance text-3xl font-bold tracking-tight sm:text-4xl">
                Your conversations, your rules
              </h2>
              <p className="mt-4 max-w-lg text-pretty text-muted-foreground">
                Only the people in a chat can open it. You decide what others can see about you, and you can step
                away from anyone at any time.
              </p>
            </div>
            <ul className="space-y-3">
              {PRIVACY.map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-4 rounded-2xl border bg-surface p-4 shadow-soft">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
                    <Icon className="size-5" />
                  </span>
                  <span className="text-sm font-medium sm:text-base">{text}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* How it works */}
        <section id="how-it-works" className="scroll-mt-20 border-t bg-surface/50 py-20 lg:py-24">
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
            <h2 className="text-center text-3xl font-bold tracking-tight sm:text-4xl">Up and running in a minute</h2>
            <ol className="mt-12 grid gap-8 md:grid-cols-3">
              {STEPS.map(({ icon: Icon, title, body }, i) => (
                <li key={title} className="relative text-center">
                  {i < STEPS.length - 1 && (
                    <span
                      aria-hidden="true"
                      className="absolute left-[calc(50%+2.5rem)] top-7 hidden h-px w-[calc(100%-5rem)] bg-gradient-to-r from-border via-primary/40 to-border md:block"
                    />
                  )}
                  <span className="relative mx-auto grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-primary to-highlight text-primary-foreground shadow-raised">
                    <Icon className="size-6" />
                    <span className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full border-2 border-background bg-foreground text-xs font-bold text-background">
                      {i + 1}
                    </span>
                  </span>
                  <h3 className="mt-5 text-lg font-semibold">{title}</h3>
                  <p className="mx-auto mt-1.5 max-w-xs text-sm text-muted-foreground">{body}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" aria-labelledby="faq-heading" className="scroll-mt-20 py-20 lg:py-24">
          <div className="mx-auto w-full max-w-3xl px-4 sm:px-6">
            <SectionIntro id="faq-heading" eyebrow="Questions" title="Good to know" />
            <div className="mt-10 divide-y rounded-3xl border bg-surface shadow-soft">
              {FAQ.map(({ q, a }) => (
                <details key={q} className="group px-5 sm:px-6 [&_summary::-webkit-details-marker]:hidden">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-4 py-5 font-medium outline-none focus-visible:text-primary">
                    {q}
                    <ChevronDown className="size-5 shrink-0 text-muted-foreground transition-transform duration-200 group-open:rotate-180" />
                  </summary>
                  <p className="-mt-1 pb-5 text-pretty text-sm leading-relaxed text-muted-foreground">{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        {/* Final call to action */}
        <section className="px-4 pb-20 sm:px-6 lg:pb-24">
          <div className="relative mx-auto max-w-5xl overflow-hidden rounded-3xl bg-gradient-to-br from-primary to-highlight px-6 py-14 text-center text-primary-foreground shadow-floating sm:px-12">
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-[radial-gradient(circle_at_20%_20%,rgba(255,255,255,0.25),transparent_40%),radial-gradient(circle_at_85%_80%,rgba(255,255,255,0.18),transparent_45%)]"
            />
            <div className="relative">
              <h2 className="text-balance text-3xl font-bold tracking-tight sm:text-4xl">Your people are waiting</h2>
              <p className="mx-auto mt-3 max-w-lg text-pretty text-primary-foreground/85">
                Create an account, invite a friend and send your first message today.
              </p>
              <div className="mt-8 flex flex-col items-center justify-center gap-3 sm:flex-row">
                <Button asChild size="lg" variant="secondary" className="h-12 px-7 text-base shadow-raised">
                  <Link href="/register">
                    Get started for free
                    <ArrowRight className="size-4" />
                  </Link>
                </Button>
                <Link
                  href="/login"
                  className="text-sm font-medium text-primary-foreground/90 underline-offset-4 hover:underline"
                >
                  Already a member? Sign in
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-sm text-muted-foreground sm:flex-row sm:px-6">
          <Logo className="[&_svg]:size-6 [&>span]:text-base" />
          <nav aria-label="Footer" className="flex flex-wrap justify-center gap-x-6 gap-y-2">
            <a href="#features" className="hover:text-foreground">
              Features
            </a>
            <a href="#faq" className="hover:text-foreground">
              FAQ
            </a>
            <Link href="/login" className="hover:text-foreground">
              Sign in
            </Link>
            <Link href="/register" className="hover:text-foreground">
              Create account
            </Link>
          </nav>
          <p>Made for staying in touch.</p>
        </div>
      </footer>
    </div>
  );
}
