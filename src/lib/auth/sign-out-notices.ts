/** Why the user ended up signed out; shown as a notice on the sign-in page. */
export type SignOutReason = "signed_out" | "expired" | "deactivated" | "deleted";

export const SIGN_OUT_NOTICES: Record<SignOutReason, string> = {
  signed_out: "You've been signed out. See you soon!",
  expired: "Your session has ended. Please sign in again.",
  deactivated: "Your account is deactivated. Sign in any time to reactivate it.",
  deleted: "Your account has been deleted.",
};
