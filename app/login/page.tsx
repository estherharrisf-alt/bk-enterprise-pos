"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useApp } from "@/lib/state/app-state";
import { ROLE_LABEL } from "@/lib/domain/permissions";
import { HOME } from "@/components/shell/nav";
import { ThemeToggle } from "@/components/theme-toggle";
import { ResetDemoButton } from "@/components/shell/reset-demo";
import { Button, Field, TextInput, cx, errorMessage } from "@/components/ui";
import type { PublicUser } from "@/lib/data/views";
import type { Repository } from "@/lib/data";

function useDemoUsers(repo: Repository | null) {
  const [users, setUsers] = useState<(PublicUser & { demoPin: string })[]>([]);
  useEffect(() => {
    if (repo) repo.listDemoUsers().then(setUsers);
  }, [repo]);
  return users;
}

export default function LoginPage() {
  const { ready, repo, user, signIn, settings } = useApp();
  const router = useRouter();
  const users = useDemoUsers(repo);
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pinRef = useRef<HTMLInputElement>(null);
  const userId = useId();
  const pinId = useId();

  useEffect(() => {
    if (ready && user && !busy) router.replace(HOME[user.role]);
  }, [ready, user, busy, router]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !pin.trim()) {
      setError("Enter your username and PIN.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const u = await signIn(username, pin);
      router.replace(HOME[u.role]);
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  const name = settings?.name ?? "BK's Perfect Fit Collections";

  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <div className="flex flex-1 flex-wrap">
        <section
          data-theme="dark"
          className="flex flex-[1_1_520px] flex-col justify-between gap-10 border-line bg-ink p-8 text-fg sm:p-16 lg:border-r"
        >
          <Image
            src="/bk-logo.jpg"
            alt="BK's Perfect Fit Collections logo"
            width={240}
            height={240}
            priority
            className="size-40 rounded-full object-cover shadow-[0_0_0_3px_var(--color-gold)] sm:size-60"
          />
          <div className="flex flex-col gap-4">
            <h1 className="m-0 font-display text-[44px] leading-[1.05] font-bold text-accent sm:text-[64px]">
              {name}
            </h1>
            <p className="m-0 text-xl tracking-[0.04em]">
              {settings?.slogan ?? "Look Good. Feel Good. Be Perfect."}
            </p>
          </div>
          <p className="m-0 text-sm leading-relaxed text-muted">
            {settings?.address ?? "Mechlin Street, around Aminata Gas Station, Liberia"}
            <br />
            {(settings?.phones ?? ["0770764365", "0881131915"]).join(" · ")}
          </p>
        </section>

        <section className="flex flex-[1_1_420px] items-center justify-center bg-canvas p-8 sm:p-16">
          <div className="flex w-full max-w-[380px] flex-col gap-5">
            <ThemeToggle className="self-end" />
            <form onSubmit={onSubmit} className="flex flex-col gap-5" noValidate>
              <div className="flex flex-col gap-1.5">
                <h2 className="m-0 text-[28px] font-bold">Sign in</h2>
                <p className="m-0 text-sm text-muted">
                  {settings?.till ?? "Till 1"} · demo data stored in this browser
                </p>
              </div>
              <Field label="Username" htmlFor={userId}>
                <TextInput
                  id={userId}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="h-[52px]"
                  invalid={!!error}
                />
              </Field>
              <Field label="PIN" htmlFor={pinId} error={error}>
                <TextInput
                  ref={pinRef}
                  id={pinId}
                  type="password"
                  inputMode="numeric"
                  autoComplete="current-password"
                  value={pin}
                  onChange={(e) => setPin(e.target.value)}
                  className="h-[52px]"
                  invalid={!!error}
                />
              </Field>
              <Button
                type="submit"
                variant="gold"
                size="lg"
                className="h-14 text-base"
                busy={busy}
                disabled={!ready}
              >
                Sign in
              </Button>
              <p className="m-0 text-[13px] leading-normal text-muted">
                Forgot your PIN? Ask the owner or manager to reset it.
              </p>
            </form>

            <div className="flex items-center gap-2 rounded-[10px] border border-line p-3 text-xs text-muted">
              <span aria-hidden className="inline-block size-2 shrink-0 rounded-full bg-ok" />
              Works without internet. All data stays on this device.
            </div>

            <div className="flex flex-col gap-2 rounded-xl border border-accent/30 bg-gold-tint/60 p-4">
              <h3 className="m-0 text-sm font-semibold text-accent">Try a role</h3>
              <p className="m-0 text-xs text-muted">
                Pick a demo user, then enter the PIN shown. Demo PINs only — not real security.
              </p>
              <ul className="m-0 grid list-none grid-cols-2 gap-2 p-0">
                {users.map((u) => (
                  <li key={u.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setUsername(u.username);
                        setPin("");
                        setError(null);
                        pinRef.current?.focus();
                      }}
                      aria-pressed={username === u.username}
                      className={cx(
                        "flex min-h-14 w-full flex-col items-start justify-center rounded-lg border px-3 py-2 text-left transition-colors",
                        username === u.username
                          ? "border-accent bg-gold-tint"
                          : "border-line-strong hover:border-fg-2",
                      )}
                    >
                      <span className="text-sm font-semibold">{u.name}</span>
                      <span className="text-xs text-muted">
                        {ROLE_LABEL[u.role]} · {u.username} · PIN {u.demoPin}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <ResetDemoButton className="-mx-2 self-start" />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
