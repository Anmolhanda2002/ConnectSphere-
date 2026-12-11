import { CheckCheck, MessagesSquare, Phone, ShieldCheck } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { Logo } from "@/components/brand/logo";
import { ThemeToggle } from "@/components/layout/theme-toggle";

const HIGHLIGHTS = [
  { icon: MessagesSquare, text: "Private chats and groups that stay in sync on every device" },
  { icon: CheckCheck, text: "Delivery and read receipts you can trust" },
  { icon: Phone, text: "Voice and video calls, one tap away" },
  { icon: ShieldCheck, text: "Secure sessions you can review and sign out remotely" },
];

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
      <aside className="relative hidden overflow-hidden bg-secondary p-10 lg:flex lg:flex-col lg:justify-between">
        <div
          aria-hidden
          className="pointer-events-none absolute -top-32 -left-24 size-[32rem] rounded-full bg-gradient-to-br from-primary/30 via-highlight/20 to-transparent blur-3xl"
        />
        <Link href="/" className="relative">
          <Logo />
        </Link>
        <div className="relative space-y-8">
          <h2 className="max-w-md text-balance text-3xl font-semibold tracking-tight">
            Every conversation, right where you left it.
          </h2>
          <ul className="space-y-4">
            {HIGHLIGHTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3 text-muted-foreground">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface text-primary shadow-soft">
                  <Icon className="size-4" />
                </span>
                <span className="pt-1.5 text-sm">{text}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-muted-foreground">
          Messages are encrypted in transit with TLS. ConnectSphere does not offer end-to-end encryption.
        </p>
      </aside>

      <main className="flex flex-col">
        <header className="flex items-center justify-between px-4 py-4 sm:px-8">
          <Link href="/" className="lg:invisible">
            <Logo />
          </Link>
          <ThemeToggle />
        </header>
        <div className="flex flex-1 items-center justify-center px-4 pb-16 sm:px-8">
          <div className="w-full max-w-sm">{children}</div>
        </div>
      </main>
    </div>
  );
}
