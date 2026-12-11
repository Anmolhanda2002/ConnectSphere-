"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQuery } from "@tanstack/react-query";
import { formatDistanceToNowStrict } from "date-fns";
import { Laptop, Loader2, LogOut, Smartphone } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { FormField } from "@/components/common/form-field";
import { SignOutDialog } from "@/components/auth/sign-out-dialog";
import { PageShell } from "@/components/layout/page-shell";
import { Section } from "@/components/settings/settings-ui";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { api, ApiError, errorMessage } from "@/lib/api-client";
import { signOut } from "@/lib/auth/sign-out";
import { passwordSchema } from "@/lib/validators/auth";
import type { SessionDTO } from "@/types/chat";

const changeSchema = z
  .object({ currentPassword: z.string().min(1, "Enter your current password"), newPassword: passwordSchema, confirm: z.string() })
  .refine((v) => v.newPassword === v.confirm, { path: ["confirm"], message: "Passwords don't match" });

function describeDevice(ua: string | null): { label: string; mobile: boolean } {
  if (!ua) return { label: "Unknown device", mobile: false };
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
  return { label: `${browser}${os ? ` on ${os}` : ""}`, mobile: /Mobile|Android|iPhone/.test(ua) };
}

export default function SecuritySettingsPage() {
  const [signOutOpen, setSignOutOpen] = useState(false);
  const sessions = useQuery({
    queryKey: ["sessions"],
    queryFn: async () => (await api.get<{ sessions: SessionDTO[] }>("/api/auth/sessions")).sessions,
  });
  const form = useForm<z.infer<typeof changeSchema>>({
    resolver: zodResolver(changeSchema),
    defaultValues: { currentPassword: "", newPassword: "", confirm: "" },
  });
  const [danger, setDanger] = useState<null | "deactivate" | "delete">(null);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const change = form.handleSubmit(async (values) => {
    try {
      await api.post("/api/auth/change-password", { currentPassword: values.currentPassword, newPassword: values.newPassword });
      form.reset();
      toast.success("Password changed. Other devices were signed out.");
      void sessions.refetch();
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors?.currentPassword) {
        form.setError("currentPassword", { message: error.fieldErrors.currentPassword[0] });
      } else toast.error(errorMessage(error));
    }
  });

  const revoke = async (id: string) => {
    try {
      await api.delete(`/api/auth/sessions/${id}`);
      void sessions.refetch();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const revokeOthers = async () => {
    try {
      const { revoked } = await api.delete<{ revoked: number }>("/api/auth/sessions");
      toast.success(`Signed out ${revoked} other session${revoked === 1 ? "" : "s"}`);
      void sessions.refetch();
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const confirmDanger = async () => {
    setBusy(true);
    try {
      if (danger === "deactivate") await api.post("/api/me/deactivate", { password });
      else await api.delete("/api/me", { password });
      // The server already ended every session for this account.
      await signOut({ reason: danger === "deactivate" ? "deactivated" : "deleted", revoke: false });
    } catch (error) {
      toast.error(errorMessage(error));
      setBusy(false);
    }
  };

  return (
    <PageShell title="Security" description="Password, sessions and account">
      <form onSubmit={change} noValidate>
        <Section title="Change password" description="Other devices will be signed out.">
          <FormField label="Current password" type="password" autoComplete="current-password" error={form.formState.errors.currentPassword?.message} {...form.register("currentPassword")} />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="New password" type="password" autoComplete="new-password" error={form.formState.errors.newPassword?.message} {...form.register("newPassword")} />
            <FormField label="Confirm new password" type="password" autoComplete="new-password" error={form.formState.errors.confirm?.message} {...form.register("confirm")} />
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={form.formState.isSubmitting}>
              {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
              Update password
            </Button>
          </div>
        </Section>
      </form>

      <Section title="Where you're signed in" description="Sign out devices you don't recognise.">
        {sessions.isLoading && <Loader2 className="size-5 animate-spin text-muted-foreground" />}
        <ul className="divide-y">
          {sessions.data?.map((s) => {
            const device = describeDevice(s.userAgent);
            const Icon = device.mobile ? Smartphone : Laptop;
            return (
              <li key={s.id} className="flex items-center gap-3 py-3">
                <Icon className="size-5 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 text-sm font-medium">
                    {device.label}
                    {s.current && <Badge variant="secondary">This device</Badge>}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {s.ip ?? "Unknown IP"} · active {formatDistanceToNowStrict(new Date(s.lastUsedAt ?? s.createdAt), { addSuffix: true })}
                  </p>
                </div>
                {!s.current && (
                  <Button variant="ghost" size="sm" onClick={() => void revoke(s.id)}>
                    Sign out
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" onClick={() => void revokeOthers()} disabled={(sessions.data?.length ?? 0) < 2}>
            Sign out all other sessions
          </Button>
          <Button variant="ghost" onClick={() => setSignOutOpen(true)}>
            <LogOut /> Sign out here
          </Button>
        </div>
      </Section>

      <Section title="Account">
        <div className="flex flex-col gap-3 sm:flex-row">
          <Button variant="outline" onClick={() => setDanger("deactivate")}>
            Deactivate account
          </Button>
          <Button variant="destructive" onClick={() => setDanger("delete")}>
            Delete account permanently
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Deactivating hides you from search and signs you out everywhere; signing in again restores your account. Deleting
          erases your profile, contacts and settings. Messages you already sent stay in others&apos; chats as &ldquo;Deleted account&rdquo;.
        </p>
      </Section>

      <Dialog open={!!danger} onOpenChange={(o) => !o && (setDanger(null), setPassword(""))}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{danger === "delete" ? "Delete your account?" : "Deactivate your account?"}</DialogTitle>
            <DialogDescription>
              {danger === "delete" ? "This can't be undone." : "You can come back any time by signing in."} Enter your password to confirm.
            </DialogDescription>
          </DialogHeader>
          <FormField label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          <DialogFooter>
            <Button variant={danger === "delete" ? "destructive" : "default"} onClick={() => void confirmDanger()} disabled={!password || busy}>
              {busy && <Loader2 className="animate-spin" />}
              {danger === "delete" ? "Delete account" : "Deactivate"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <SignOutDialog open={signOutOpen} onOpenChange={setSignOutOpen} />
    </PageShell>
  );
}
