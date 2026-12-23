import type { AccountError } from "@tripot/shared";
import type { CookieJar } from "./cookies.js";
import type { Login } from "./logins.js";

/* Ce que se partagent les demandes de compte (api.ts) et celles des invités (guests.ts). */

export class Refusal extends Error {
  constructor(
    readonly code: AccountError,
    /** Millisecondes avant un nouvel essai. */
    readonly wait = 0,
    /** Pseudo libre à proposer. */
    readonly suggest?: string,
  ) {
    super(code);
  }
}

/** Une demande en cours : qui parle, d'où, et les cookies à poser dans la réponse. */
export interface Call {
  ip: string;
  host: string | undefined;
  secure: boolean;
  jar: CookieJar;
  login: Login | null;
  cookies: string[];
}
