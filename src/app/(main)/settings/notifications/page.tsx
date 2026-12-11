"use client";

import { BellRing } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { PageShell } from "@/components/layout/page-shell";
import { Section, SettingRow, useUpdateSettings } from "@/components/settings/settings-ui";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useSettings } from "@/hooks/use-me";
import type { UserSettingsDTO } from "@/types/chat";

const ROWS: Array<{ key: keyof UserSettingsDTO["notifications"]; label: string; description: string }> = [
  { key: "messages", label: "Private messages", description: "New messages in one-to-one chats" },
  { key: "groups", label: "Groups", description: "Group messages, invitations and announcements" },
  { key: "reactions", label: "Reactions", description: "When someone reacts to your message" },
  { key: "calls", label: "Calls", description: "Missed-call notifications" },
  { key: "sounds", label: "Sounds", description: "Play a sound for new messages" },
  { key: "previews", label: "Message previews", description: "Show message text in notifications" },
];

export default function NotificationSettingsPage() {
  const { data: settings } = useSettings();
  const update = useUpdateSettings();
  // Rendered client-side only (inside the authenticated app), so window is available.
  const [permission, setPermission] = useState<NotificationPermission | "unsupported">(() =>
    typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported",
  );

  const requestPermission = async () => {
    const result = await Notification.requestPermission();
    setPermission(result);
    if (result === "granted") toast.success("Desktop notifications enabled");
  };

  if (!settings) return null;
  return (
    <PageShell title="Notifications" description="Choose what you're alerted about">
      <Section title="Desktop notifications" description="Shown when ConnectSphere is open in a background tab.">
        {permission === "granted" ? (
          <p className="flex items-center gap-2 text-sm text-success">
            <BellRing className="size-4" /> Enabled for this browser
          </p>
        ) : permission === "denied" ? (
          <p className="text-sm text-muted-foreground">Blocked in your browser settings. Allow notifications for this site to turn them on.</p>
        ) : permission === "unsupported" ? (
          <p className="text-sm text-muted-foreground">This browser doesn&apos;t support notifications.</p>
        ) : (
          <Button variant="outline" onClick={() => void requestPermission()}>
            <BellRing /> Enable desktop notifications
          </Button>
        )}
      </Section>
      <Section title="Alerts">
        {ROWS.map((row) => (
          <SettingRow
            key={row.key}
            label={row.label}
            description={row.description}
            control={
              <Switch
                checked={settings.notifications[row.key]}
                onCheckedChange={(v) => update.mutate({ notifications: { [row.key]: v } })}
                aria-label={row.label}
              />
            }
          />
        ))}
      </Section>
    </PageShell>
  );
}
