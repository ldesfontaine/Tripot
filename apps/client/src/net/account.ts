import { ACCOUNT_ERRORS, type AccountBody, type AccountFailure, type AccountRequest, type LinkInfo, type Me, type SessionInfo, type TableInfo } from "@tripot/shared";

/* Demandes de compte, en HTTP. Le serveur pose et retire lui-même le cookie de session. */

/** Refus du serveur, avec un message à montrer tel quel. `wait` : secondes avant un nouvel essai. */
export class AccountRefusal extends Error {
  constructor(
    readonly code: AccountFailure["error"],
    readonly wait = 0,
    /** Pseudo libre à la place de celui qui est pris. */
    readonly suggest?: string,
  ) {
    super(ACCOUNT_ERRORS[code] ?? ACCOUNT_ERRORS.internal);
  }
}

/** Serveur injoignable. */
export class Offline extends Error {
  constructor() {
    super("Le serveur ne répond pas. Vérifie ton VPN, puis réessaie.");
  }
}

async function read<T>(ask: Promise<Response>): Promise<T> {
  const res = await ask.catch(() => null);
  const body = (await res?.json().catch(() => undefined)) as T | AccountFailure | undefined;
  if (!res || body === undefined) throw new Offline();
  if (res.ok) return body as T;
  const { error, wait, suggest } = body as AccountFailure;
  throw new AccountRefusal(error, wait, suggest);
}

export const session = (): Promise<SessionInfo> => read(fetch("/api/session", { cache: "no-store" }));

export function ask(name: "link", body: AccountBody<"link">): Promise<LinkInfo>;
export function ask(name: "logout", body: AccountBody<"logout">): Promise<null>;
export function ask<K extends "table" | "guest" | "claim">(name: K, body: AccountBody<K>): Promise<TableInfo>;
export function ask<K extends Exclude<AccountRequest, "link" | "logout" | "table" | "guest" | "claim">>(name: K, body: AccountBody<K>): Promise<Me>;
export function ask(name: AccountRequest, body: unknown): Promise<unknown> {
  return read(fetch(`/api/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }));
}
