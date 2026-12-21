"use client";

/**
 * App-wide state: the repository, the signed-in session and a change counter.
 * Components read data through `useQuery`, which re-runs whenever the store
 * changes (in this tab or another). Components never touch localStorage.
 */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { BusinessSettings } from "@/lib/types";
import { can, type Permission } from "@/lib/domain/permissions";
import { getRepository, type Repository, type Session } from "@/lib/data";
import type { PublicUser } from "@/lib/data/views";

const SESSION_KEY = "bk-perfect-fit/session";

interface AppState {
  ready: boolean;
  repo: Repository | null;
  session: Session | null;
  user: PublicUser | null;
  settings: BusinessSettings | null;
  /** Increments after every write to the store. */
  version: number;
  signIn(username: string, pin: string): Promise<PublicUser>;
  signOut(): void;
  resetDemo(): Promise<void>;
  can(permission: Permission): boolean;
}

const Ctx = createContext<AppState | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const [repo, setRepo] = useState<Repository | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<PublicUser | null>(null);
  const [settings, setSettings] = useState<BusinessSettings | null>(null);
  const [version, setVersion] = useState(0);
  const [ready, setReady] = useState(false);

  // Connect to the browser store once, after hydration.
  useEffect(() => {
    const r = getRepository();
    let cancelled = false;
    (async () => {
      const s = await r.getSettings();
      let restored: Session | null = null;
      let u: PublicUser | null = null;
      try {
        const raw = window.localStorage.getItem(SESSION_KEY);
        if (raw) {
          restored = JSON.parse(raw) as Session;
          u = await r.getUser(restored);
        }
      } catch {
        restored = null;
        u = null;
        window.localStorage.removeItem(SESSION_KEY);
      }
      if (cancelled) return;
      setRepo(r);
      setSettings(s);
      setSession(restored);
      setUser(u);
      setReady(true);
    })();
    const unsubscribe = r.subscribe(() => setVersion((v) => v + 1));
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, []);

  // Keep settings and the user record fresh after writes.
  useEffect(() => {
    if (!repo || version === 0) return;
    let cancelled = false;
    (async () => {
      const s = await repo.getSettings();
      let u: PublicUser | null = null;
      if (session) {
        try {
          u = await repo.getUser(session);
        } catch {
          u = null;
        }
      }
      if (cancelled) return;
      setSettings(s);
      if (session && !u) {
        window.localStorage.removeItem(SESSION_KEY);
        setSession(null);
      }
      setUser(u);
    })();
    return () => {
      cancelled = true;
    };
  }, [repo, session, version]);

  const signIn = useCallback(
    async (username: string, pin: string) => {
      if (!repo) throw new Error("Still loading.");
      const u = await repo.signIn(username, pin);
      const s = { userId: u.id };
      window.localStorage.setItem(SESSION_KEY, JSON.stringify(s));
      setSession(s);
      setUser(u);
      return u;
    },
    [repo],
  );

  const signOut = useCallback(() => {
    window.localStorage.removeItem(SESSION_KEY);
    setSession(null);
    setUser(null);
  }, []);

  const resetDemo = useCallback(async () => {
    if (!repo) return;
    await repo.resetDemo();
  }, [repo]);

  const value = useMemo<AppState>(
    () => ({
      ready,
      repo,
      session,
      user,
      settings,
      version,
      signIn,
      signOut,
      resetDemo,
      can: (p) => !!user && can(user.role, p),
    }),
    [ready, repo, session, user, settings, version, signIn, signOut, resetDemo],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useApp must be used inside AppStateProvider");
  return v;
}

/** Signed-in context for pages behind the guard. */
export function useAuthed() {
  const app = useApp();
  if (!app.repo || !app.session || !app.user || !app.settings) {
    throw new Error("useAuthed used outside the signed-in shell");
  }
  return { ...app, repo: app.repo, session: app.session, user: app.user, settings: app.settings };
}

export interface QueryState<T> {
  data: T | undefined;
  error: Error | undefined;
  loading: boolean;
  reload: () => void;
}

/**
 * Run a repository read and keep it fresh. `deps` should list everything the
 * query reads from props or state (like `useEffect`).
 */
export function useQuery<T>(
  fn: (repo: Repository, session: Session) => Promise<T>,
  deps: readonly unknown[],
): QueryState<T> {
  const { repo, session, version } = useApp();
  const [state, setState] = useState<{ data?: T; error?: Error; loading: boolean }>({
    loading: true,
  });
  const [nonce, setNonce] = useState(0);
  const fnRef = useRef(fn);
  useEffect(() => {
    fnRef.current = fn;
  });

  useEffect(() => {
    if (!repo || !session) return;
    let cancelled = false;
    // Stale data stays on screen while a refresh runs (no flicker after each write).
    fnRef
      .current(repo, session)
      .then((data) => !cancelled && setState({ data, loading: false }))
      .catch((error: Error) => !cancelled && setState({ error, loading: false }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repo, session, version, nonce, ...deps]);

  return { ...state, reload: () => setNonce((n) => n + 1) } as QueryState<T>;
}
