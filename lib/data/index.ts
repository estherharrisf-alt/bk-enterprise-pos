/**
 * Picks the data implementation. The demo always uses the browser store; the
 * real build returns a Supabase-backed Repository here instead.
 */
import { LocalRepository } from "./local-repository";
import type { Repository } from "./repository";

let instance: Repository | null = null;

export function getRepository(): Repository {
  if (typeof window === "undefined") throw new Error("The demo store only runs in the browser.");
  instance ??= new LocalRepository({ storage: window.localStorage });
  return instance;
}

export type { Repository, Session, SaleOutcome } from "./repository";
export { DomainError } from "./ops";
