"use client";

import { PageShell } from "@/components/layout/page-shell";
import { Section, SettingRow, useUpdateSettings } from "@/components/settings/settings-ui";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useSettings } from "@/hooks/use-me";
import type { Visibility } from "@/types/chat";

const OPTIONS: Array<{ value: Visibility; label: string }> = [
  { value: "everyone", label: "Everyone" },
  { value: "contacts", label: "My contacts" },
  { value: "nobody", label: "Nobody" },
];

function VisibilitySelect({ value, onChange, label }: { value: Visibility; onChange: (v: Visibility) => void; label: string }) {
  return (
    <Select value={value} onValueChange={(v) => onChange(v as Visibility)}>
      <SelectTrigger className="w-40" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {OPTIONS.map((o) => (
          <SelectItem key={o.value} value={o.value}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export default function PrivacySettingsPage() {
  const { data: settings } = useSettings();
  const update = useUpdateSettings();
  if (!settings) return null;
  return (
    <PageShell title="Privacy" description="Control what other people can see about you">
      <Section title="Presence" description="Blocked people never see your status, regardless of these settings.">
        <SettingRow
          label="Online status"
          description="Who can see when you're online or in a call"
          control={
            <VisibilitySelect label="Online status visibility" value={settings.privacy.online} onChange={(v) => update.mutate({ privacy: { online: v } })} />
          }
        />
        <SettingRow
          label="Last seen"
          description="Who can see when you were last active"
          control={
            <VisibilitySelect label="Last seen visibility" value={settings.privacy.lastSeen} onChange={(v) => update.mutate({ privacy: { lastSeen: v } })} />
          }
        />
      </Section>
      <Section title="Encryption">
        <p className="text-sm text-muted-foreground">
          Your messages and calls are encrypted in transit with TLS and stored on our servers. ConnectSphere does not offer
          end-to-end encryption, so the service can technically access message content.
        </p>
      </Section>
    </PageShell>
  );
}
