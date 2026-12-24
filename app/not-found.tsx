import Image from "next/image";
import { LinkButton } from "@/components/ui";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas p-6 text-center">
      <div className="flex max-w-md flex-col items-center gap-4">
        <Image
          src="/bk-logo-192.jpg"
          alt="BK's Perfect Fit Collections"
          width={88}
          height={88}
          className="rounded-full"
        />
        <h1 className="font-display text-3xl font-bold text-accent">Page not found</h1>
        <p className="text-muted">That address is not part of the shop system.</p>
        <LinkButton href="/" variant="gold">
          Back to the shop
        </LinkButton>
      </div>
    </main>
  );
}
