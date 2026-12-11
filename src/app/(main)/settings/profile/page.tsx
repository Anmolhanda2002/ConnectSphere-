"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, Loader2, MailWarning, Trash2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import { FormField } from "@/components/common/form-field";
import { UserAvatar } from "@/components/common/user-avatar";
import { PageShell } from "@/components/layout/page-shell";
import { Section } from "@/components/settings/settings-ui";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { meQueryKey, useMe } from "@/hooks/use-me";
import { api, ApiError, errorMessage } from "@/lib/api-client";
import { uploadFile } from "@/lib/chat/upload";
import { nameSchema, usernameSchema } from "@/lib/validators/auth";
import type { MeDTO } from "@/types/chat";

const schema = z.object({
  name: nameSchema,
  username: usernameSchema,
  statusMessage: z.string().max(100, "At most 100 characters"),
  bio: z.string().max(200, "At most 200 characters"),
  phone: z.string().max(20).regex(/^[+0-9 ()-]*$/, "Use digits, spaces, +, - and parentheses"),
});
type Values = z.infer<typeof schema>;

export default function ProfileSettingsPage() {
  const { data: me } = useMe();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const form = useForm<Values>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (me) {
      form.reset({ name: me.name, username: me.username, statusMessage: me.statusMessage, bio: me.bio, phone: me.phone ?? "" });
    }
  }, [me, form]);

  const save = form.handleSubmit(async (values) => {
    try {
      const { user } = await api.patch<{ user: MeDTO }>("/api/me", { ...values, phone: values.phone || null });
      queryClient.setQueryData(meQueryKey, user);
      form.reset(values);
      toast.success("Profile saved");
    } catch (error) {
      if (error instanceof ApiError && error.fieldErrors) {
        for (const [field, msgs] of Object.entries(error.fieldErrors)) form.setError(field as keyof Values, { message: msgs[0] });
      }
      toast.error(errorMessage(error));
    }
  });

  const setAvatar = async (file: File | null) => {
    setUploading(true);
    try {
      const avatarAttachmentId = file ? (await uploadFile(file, { purpose: "avatar" })).id : null;
      const { user } = await api.patch<{ user: MeDTO }>("/api/me", { avatarAttachmentId });
      queryClient.setQueryData(meQueryKey, user);
      toast.success(file ? "Photo updated" : "Photo removed");
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setUploading(false);
    }
  };

  const resend = async () => {
    try {
      await api.post("/api/auth/resend-verification");
      toast.success("Verification e-mail sent");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  if (!me) return null;

  return (
    <PageShell title="Profile" description="How others see you on ConnectSphere">
      {!me.emailVerified && (
        <div className="mb-6 flex items-center gap-3 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm">
          <MailWarning className="size-5 shrink-0 text-warning" />
          <p className="flex-1">Verify {me.email} to secure your account and recover it if you forget your password.</p>
          <Button size="sm" variant="outline" onClick={() => void resend()}>
            Resend link
          </Button>
        </div>
      )}
      <Section title="Photo">
        <div className="flex items-center gap-5">
          <UserAvatar id={me.id} name={me.name} src={me.avatarUrl} size="xl" />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => fileRef.current?.click()} disabled={uploading}>
              {uploading ? <Loader2 className="animate-spin" /> : <Camera />}
              Upload photo
            </Button>
            {me.avatarUrl && (
              <Button variant="ghost" onClick={() => void setAvatar(null)} disabled={uploading}>
                <Trash2 /> Remove
              </Button>
            )}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void setAvatar(f);
            }}
          />
        </div>
      </Section>
      <form onSubmit={save} noValidate>
        <Section title="About you">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Name" error={form.formState.errors.name?.message} {...form.register("name")} />
            <FormField label="Username" error={form.formState.errors.username?.message} {...form.register("username")} />
          </div>
          <FormField label="Status" placeholder="e.g. At work, Available" error={form.formState.errors.statusMessage?.message} {...form.register("statusMessage")} />
          <div className="space-y-1.5">
            <Label htmlFor="bio">Bio</Label>
            <Textarea id="bio" rows={3} maxLength={200} {...form.register("bio")} />
            {form.formState.errors.bio && <p className="text-sm text-destructive">{form.formState.errors.bio.message}</p>}
          </div>
          <FormField label="Phone (optional)" type="tel" autoComplete="tel" error={form.formState.errors.phone?.message} {...form.register("phone")} />
          <p className="text-xs text-muted-foreground">E-mail: {me.email}</p>
          <div className="flex justify-end">
            <Button type="submit" disabled={!form.formState.isDirty || form.formState.isSubmitting}>
              {form.formState.isSubmitting && <Loader2 className="animate-spin" />}
              Save changes
            </Button>
          </div>
        </Section>
      </form>
    </PageShell>
  );
}
