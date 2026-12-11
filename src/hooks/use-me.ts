"use client";

import { useQuery } from "@tanstack/react-query";
import { api, ApiError } from "@/lib/api-client";
import type { MeDTO, UserSettingsDTO } from "@/types/chat";

export const meQueryKey = ["me"] as const;
export const settingsQueryKey = ["settings"] as const;

/** The signed-in user, or null when signed out. */
export function useMe() {
  return useQuery({
    queryKey: meQueryKey,
    queryFn: async () => {
      try {
        return (await api.get<{ user: MeDTO }>("/api/me")).user;
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
    staleTime: 60_000,
  });
}

export function useSettings(enabled = true) {
  return useQuery({
    queryKey: settingsQueryKey,
    queryFn: async () => (await api.get<{ settings: UserSettingsDTO }>("/api/me/settings")).settings,
    enabled,
    staleTime: 5 * 60_000,
  });
}
