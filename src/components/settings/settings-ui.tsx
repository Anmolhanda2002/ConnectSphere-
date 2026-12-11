"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { toast } from "sonner";
import { settingsQueryKey } from "@/hooks/use-me";
import { api, errorMessage } from "@/lib/api-client";
import type { SettingsInput } from "@/lib/validators/auth";
import type { UserSettingsDTO } from "@/types/chat";

export function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <section className="mb-6 rounded-2xl border bg-surface p-5 shadow-soft">
      <h2 className="font-semibold">{title}</h2>
      {description && <p className="mt-0.5 text-sm text-muted-foreground">{description}</p>}
      <div className="mt-4 space-y-4">{children}</div>
    </section>
  );
}

export function SettingRow({ label, description, control }: { label: string; description?: string; control: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="text-sm font-medium">{label}</p>
        {description && <p className="text-xs text-muted-foreground">{description}</p>}
      </div>
      {control}
    </div>
  );
}

/** Optimistically updates account settings. */
export function useUpdateSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (patch: SettingsInput) => api.patch<{ settings: UserSettingsDTO }>("/api/me/settings", patch),
    onMutate: async (patch) => {
      await queryClient.cancelQueries({ queryKey: settingsQueryKey });
      const previous = queryClient.getQueryData<UserSettingsDTO>(settingsQueryKey);
      if (previous) {
        queryClient.setQueryData<UserSettingsDTO>(settingsQueryKey, {
          appearance: { ...previous.appearance, ...patch.appearance },
          privacy: { ...previous.privacy, ...patch.privacy },
          notifications: { ...previous.notifications, ...patch.notifications },
        });
      }
      return { previous };
    },
    onError: (error, _patch, context) => {
      if (context?.previous) queryClient.setQueryData(settingsQueryKey, context.previous);
      toast.error(errorMessage(error));
    },
    onSuccess: ({ settings }) => queryClient.setQueryData(settingsQueryKey, settings),
  });
}
