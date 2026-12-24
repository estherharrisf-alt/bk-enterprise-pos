"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/lib/state/app-state";
import { HOME } from "@/components/shell/nav";
import { Loading } from "@/components/ui";

/** Sends each role to its start screen, or to sign in. */
export default function Home() {
  const { ready, user } = useApp();
  const router = useRouter();
  useEffect(() => {
    if (!ready) return;
    router.replace(user ? HOME[user.role] : "/login");
  }, [ready, user, router]);
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas">
      <Loading label="Opening the shop…" />
    </main>
  );
}
