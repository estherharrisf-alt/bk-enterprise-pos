"use client";

import { useEffect, useState } from "react";
import { Pill } from "@/components/ui";

function Dot({ className }: { className: string }) {
  return <span aria-hidden className={`inline-block size-2 rounded-full ${className}`} />;
}

/**
 * Shows that selling does not depend on a connection: the demo keeps all data
 * on this device, and the internet indicator reflects the browser's real state.
 */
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
    <div className="flex flex-wrap items-center gap-2">
      <Pill tone="ok">
        <Dot className="bg-ok" />
        Data saved on this device
      </Pill>
      <span className="inline-flex items-center gap-1.5 rounded-full border border-line-strong px-3 py-1 text-xs text-muted">
        {online ? "Internet on · not needed to sell" : "Internet offline · selling still works"}
      </span>
    </div>
  );
}
