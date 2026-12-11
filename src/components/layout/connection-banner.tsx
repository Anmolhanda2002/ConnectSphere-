"use client";

import { AnimatePresence, motion } from "motion/react";
import { Loader2, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { useConnectionState } from "@/stores/connection-store";

/**
 * Shows connection problems without flashing on brief reconnects: the
 * banner appears only if the connection stays down for more than a second.
 */
export function ConnectionBanner() {
  const status = useConnectionState((s) => s.status);
  const problem = status === "reconnecting" || status === "offline" || status === "connecting";
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!problem) {
      const t = setTimeout(() => setVisible(false), 0);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setVisible(true), 1_200);
    return () => clearTimeout(t);
  }, [problem]);

  return (
    <AnimatePresence initial={false}>
      {visible && problem && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          className="overflow-hidden"
          role="status"
        >
          <div className="flex items-center justify-center gap-2 bg-warning/15 px-4 py-1.5 text-sm text-warning">
            {status === "offline" ? <WifiOff className="size-4" /> : <Loader2 className="size-4 animate-spin" />}
            {status === "offline" ? "You're offline. Messages will send when you reconnect." : "Reconnecting…"}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
