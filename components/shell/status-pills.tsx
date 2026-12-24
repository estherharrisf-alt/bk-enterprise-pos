"use client";

import { useEffect, useState } from "react";
import { cx } from "@/components/ui";

/** Shows that selling does not depend on a connection; reflects the browser's real state. */
export function StatusPills() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return (
    <span
      role="status"
      className="hidden items-center gap-1.5 rounded-full border border-line px-3 py-1 text-xs text-muted sm:inline-flex"
    >
      <span
        aria-hidden
        className={cx("inline-block size-1.5 rounded-full", online ? "bg-ok" : "bg-warn")}
      />
      {online ? "Online · not needed to sell" : "Offline · selling still works"}
    </span>
  );
}
