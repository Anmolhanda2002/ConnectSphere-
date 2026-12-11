import { AlertCircle, Check, CheckCheck, Clock } from "lucide-react";
import { cn } from "@/lib/utils";

export type DeliveryState = "sending" | "failed" | "sent" | "delivered" | "read";

/**
 * Status ticks shown only for the user's own messages. Each state reflects
 * a confirmation the server actually received: "sent" after the server
 * persisted the message, "delivered" after the recipient's device
 * acknowledged it, "read" after the recipient read it.
 */
export function deliveryState(seq: number, deliveredUpTo: number, readUpTo: number): DeliveryState {
  if (seq <= readUpTo) return "read";
  if (seq <= deliveredUpTo) return "delivered";
  return "sent";
}

const LABEL: Record<DeliveryState, string> = {
  sending: "Sending",
  failed: "Not sent",
  sent: "Sent",
  delivered: "Delivered",
  read: "Read",
};

export function MessageStatus({ state, className }: { state: DeliveryState; className?: string }) {
  const Icon = state === "sending" ? Clock : state === "failed" ? AlertCircle : state === "sent" ? Check : CheckCheck;
  return (
    <Icon
      aria-label={LABEL[state]}
      className={cn(
        "size-3.5 shrink-0",
        state === "read" && "text-receipt-read",
        state === "failed" && "text-destructive",
        className,
      )}
    />
  );
}
