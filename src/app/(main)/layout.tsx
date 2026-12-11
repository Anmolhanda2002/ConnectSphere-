import type { ReactNode } from "react";
import { AuthenticatedApp } from "@/components/layout/authenticated-app";

/**
 * The signed-in app renders on the client once the session is confirmed
 * (AuthenticatedApp), so its navigations are intentionally not validated as
 * instant static shells. Public pages (landing, sign-in) keep validation.
 */
export const instant = false;

export default function MainLayout({ children }: { children: ReactNode }) {
  return <AuthenticatedApp>{children}</AuthenticatedApp>;
}
