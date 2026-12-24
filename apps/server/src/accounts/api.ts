import type { IncomingMessage, ServerResponse } from "node:http";
import { ACCOUNT_REQUESTS, PLAYER_COLORS, sanitizeName, type AccountBody, type AccountError, type AccountRequest, type LinkInfo, type Me, type SessionInfo } from "@tripot/shared";
import type { InviteStore } from "../invites.js";
import { StorageError } from "../files.js";
import { quote, type Journal } from "../journal.js";
import { clientIp, networkOf, originAllowed, type TrustedProxies } from "../net.js";
import { nameKey, type Account, type AccountStore } from "./accounts.js";
import { Refusal, type Call } from "./call.js";
import { readCookies, setCookie } from "./cookies.js";
import type { createGuests } from "./guests.js";
import type { LoginStore } from "./logins.js";
import { Busy, outdated, passwordProblem, type PasswordHasher } from "./password.js";
import type { LoginThrottle } from "./throttle.js";

/*
 * Porte d'entrée en HTTP : /api/session (GET), puis /api/<demande> (POST, JSON). Toute demande qui change
 * quelque chose vient de notre page (Origin vérifié, JSON obligatoire, cookie SameSite=Strict).
 * Les jetons voyagent dans le corps ou dans un cookie HttpOnly, jamais dans une URL ni dans un journal.
 */

const MAX_BODY = 4 * 1024;
const YEAR = 365 * 24 * 3600_000;

const STATUS: Partial<Record<AccountError, number>> = { credentials: 401, signed_out: 401, disabled: 403, refused: 403, link: 410, name_taken: 409, slow_down: 429, busy: 503, internal: 500, storage: 507, room_closed: 410, door_closed: 403, kicked: 403, room_full: 409, seat_back: 409, crowd: 429 };

export interface ApiDeps {
  accounts: AccountStore;
  logins: LoginStore;
  invites: InviteStore;
  hasher: PasswordHasher;
  throttle: LoginThrottle;
  guests: ReturnType<typeof createGuests>;
  allowedOrigins: string[];
  proxies: TrustedProxies;
  /** Nom public du site, s'il est connu (voir originAllowed). */
  publicHost: string | null;
  /** Le site n'est servi qu'en HTTPS. */
  secureOnly: boolean;
  journal: Journal;
  /** Un compte vient d'être créé ; `seat` : sa place dans une partie d'avant les comptes. */
  created(a: Account, seat: string | undefined): void;
  recolored(a: Account): void;
  /** À inscrire au journal d'administration. */
  note(who: string, action: string, target: string): void;
}

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const me = (a: Account): Me => ({ name: a.name, admin: a.admin, color: a.color });

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((ok, ko) => {
    const parts: Buffer[] = [];
    let size = 0;
    req.on("data", (d: Buffer) => {
      size += d.length;
      if (size > MAX_BODY) {
        req.pause();
        ko(new Refusal("refused"));
      } else parts.push(d);
    });
    req.on("end", () => ok(Buffer.concat(parts).toString("utf8")));
    req.on("error", ko);
    req.on("close", () => ko(new Refusal("refused")));
  });
}

export function createApi(d: ApiDeps) {
  const { accounts, logins, invites, hasher, throttle } = d;

  /** Le compte connecté de cette demande, s'il est encore actif. */
  const current = (c: Call): Account | null => {
    const a = c.login ? accounts.get(c.login.account) : undefined;
    return a && !a.disabled ? a : null;
  };
  const signedIn = (c: Call): Account => {
    const a = current(c);
    if (!a) throw new Refusal("signed_out");
    return a;
  };

  /** Session neuve pour ce navigateur ; celle qu'il avait est fermée. */
  function open(c: Call, a: Account, keep: boolean): void {
    if (c.login) logins.end(c.login.id);
    const { login, token } = logins.open(a.id, keep);
    c.cookies.push(setCookie("session", token, c.host, c.secure, keep ? logins.left(login) : null));
    c.cookies.push(setCookie("device", logins.remember(a.id, c.jar.device), c.host, c.secure, YEAR));
  }

  function forget(c: Call): void {
    for (const secure of d.secureOnly ? [true] : [true, false]) c.cookies.push(setCookie("session", "", c.host, secure, 0));
  }

  /** Lien encore valable, ou refus. */
  function linkOf(token: string) {
    invites.tryReload((e) => d.journal.trouble("invites.json illisible, dernière liste valide conservée", e));
    const i = invites.verify(token);
    const target = i?.account ? accounts.get(i.account) : undefined;
    // Un lien d'hôte ne sert qu'au tout premier administrateur, d'où qu'il soit venu.
    if (i?.kind === "host" && accounts.owner()) throw new Refusal("link");
    if (!i || (i.account && (!target || (target.disabled && i.kind !== "rescue")))) throw new Refusal("link");
    return { invite: i, target };
  }

  /** Compte un essai de lien. `good()` le rend : à appeler quand la demande a abouti. */
  function tryLink(c: Call, token: string) {
    let found: ReturnType<typeof linkOf> | null = null;
    try {
      found = linkOf(token);
    } catch (e) {
      const { wait } = throttle.link(c.ip, null);
      throw wait ? new Refusal("slow_down", wait) : e;
    }
    const { wait, good } = throttle.link(c.ip, found.invite.id);
    if (wait) throw new Refusal("slow_down", wait);
    return { ...found, good };
  }

  /** À faire si possible : une panne est notée, elle n'annule pas ce qui vient d'être fait. */
  function tryTo(what: string, run: () => void): void {
    try {
      run();
    } catch (e) {
      d.journal.trouble(what, e);
    }
  }

  /** Consomme un lien ; s'il ne peut pas l'être, `undo` défait ce qu'il venait de permettre. */
  function spend(id: string, undo: () => void): boolean {
    let used = false;
    try {
      return (used = invites.use(id));
    } finally {
      if (!used) tryTo("retour en arrière", undo);
    }
  }

  /** Empreinte refaite avec les réglages actuels, sans faire attendre la connexion. */
  async function renewHash(a: Account, password: string): Promise<void> {
    const stored = a.password;
    try {
      const fresh = await hasher.hash(password, { account: a.id });
      if (a.password === stored && accounts.get(a.id) === a) accounts.update(a, { password: fresh });
    } catch (e) {
      if (!(e instanceof Busy)) d.journal.trouble("empreinte à refaire", e);
    }
  }

  function check(password: string, name: string): void {
    const problem = passwordProblem(password, name);
    if (problem) throw new Refusal(problem);
  }

  const handlers: { [K in AccountRequest]: (c: Call, b: AccountBody<K>) => Promise<unknown> } = {
    async link(c, b): Promise<LinkInfo> {
      const { invite, target, good } = tryLink(c, b.token);
      good();
      if (target) return { kind: "password", name: target.name, host: target.admin };
      // « invité » et « hôte » sont des libellés, pas des prénoms.
      const name = invite.kind === "host" || invite.label === "invité" ? null : sanitizeName(invite.label);
      return { kind: "account", name: name && !accounts.lookalike(name) ? name : "", host: invite.kind === "host" };
    },

    async login(c, b): Promise<Me> {
      const key = nameKey(b.name);
      const known = accounts.named(b.name);
      const proven = known && logins.knows(known.id, c.jar.device) ? known.id : null;
      const attempt = throttle.attempt(c.ip, key, proven);
      if (attempt.wait) throw new Refusal("slow_down", attempt.wait);
      if (attempt.delay) await pause(attempt.delay);
      const stored = known?.password ?? null;
      const right = await hasher.verify(b.password, stored, proven ? { account: proven } : { stranger: networkOf(c.ip) });
      // Le compte a pu changer pendant le calcul : on juge sur ce qu'il est maintenant.
      if (!right || !known || accounts.get(known.id) !== known || known.password !== stored) {
        attempt.bad();
        // Jamais le pseudo tapé : on y écrit parfois son mot de passe par mégarde.
        d.journal.noisy(networkOf(c.ip), `connexion refusée depuis ${c.ip}${known ? ` pour ${known.name}` : ""}`);
        throw new Refusal("credentials");
      }
      attempt.good();
      if (known.disabled) throw new Refusal("disabled");
      if (outdated(stored!)) void renewHash(known, b.password);
      open(c, known, b.keep);
      d.journal.noisy(known.id, `connexion de ${known.name} depuis ${c.ip}`);
      return me(known);
    },

    async signup(c, b): Promise<Me> {
      const link = tryLink(c, b.token);
      if (link.target) throw new Refusal("link");
      const name = sanitizeName(b.name);
      if (!name) throw new Refusal("name_invalid");
      if (accounts.lookalike(name)) throw new Refusal("name_taken");
      check(b.password, name);
      const password = await hasher.hash(b.password, { account: link.invite.id });
      // Tout ce qui suit se fait d'un trait : deux demandes simultanées ne créent pas deux comptes.
      const { invite } = linkOf(b.token);
      if (accounts.lookalike(name)) throw new Refusal("name_taken");
      const a = accounts.add({ name, password, admin: invite.kind === "host" || invite.kind === "admin" });
      // Le compte d'abord : si le lien ne peut pas être consommé (disque plein), rien ne s'est passé.
      if (!spend(invite.id, () => accounts.remove(a))) throw new Refusal("link");
      // Un administrateur existe : aucun lien d'hôte ne sert plus, anciens compris. linkOf les refuse déjà.
      if (a.admin) tryTo("annulation des liens d'hôte", () => invites.revokeAll((i) => i.kind === "host"));
      link.good();
      d.created(a, invite.seat);
      open(c, a, b.keep);
      d.journal.say(`compte créé : ${a.name}${a.admin ? ", administration" : ""}`);
      d.note(a.name, "compte créé", a.name);
      return me(a);
    },

    async reset(c, b): Promise<Me> {
      const { target, good } = tryLink(c, b.token);
      if (!target) throw new Refusal("link");
      check(b.password, target.name);
      const password = await hasher.hash(b.password, { account: target.id });
      const { invite } = linkOf(b.token);
      const before = { password: target.password, disabled: target.disabled };
      accounts.update(target, { password, ...(invite.kind === "rescue" ? { disabled: false } : {}) });
      if (!spend(invite.id, () => accounts.update(target, before, true))) throw new Refusal("link");
      good();
      logins.endAccount(target.id);
      open(c, target, b.keep);
      d.journal.say(`nouveau mot de passe pour ${target.name}, sessions coupées`);
      d.note(target.name, "mot de passe réinitialisé", target.name);
      return me(target);
    },

    async password(c, b): Promise<Me> {
      const a = signedIn(c);
      // Ce qui ne demande aucun calcul d'abord : un nouveau mot de passe refusé ne coûte rien au serveur.
      check(b.next, a.name);
      const attempt = throttle.attempt(c.ip, nameKey(a.name), `mdp:${a.id}`);
      if (attempt.wait) throw new Refusal("slow_down", attempt.wait);
      const stored = a.password;
      if (!(await hasher.verify(b.current, stored, { account: a.id }))) {
        attempt.bad();
        d.journal.noisy(a.id, `changement de mot de passe refusé pour ${a.name} depuis ${c.ip}`);
        throw new Refusal("password_wrong");
      }
      attempt.good();
      const password = await hasher.hash(b.next, { account: a.id });
      // La session a pu être coupée pendant le calcul, par l'hôte par exemple.
      if (signedIn({ ...c, login: logins.get(c.login!.id) ?? null }).password !== stored) throw new Refusal("signed_out");
      // Un lien de mot de passe envoyé avant ne doit pas permettre de reprendre le compte après.
      invites.revokeAll((i) => i.account === a.id);
      accounts.update(a, { password });
      logins.endAccount(a.id, c.login!.id);
      const token = logins.renew(c.login!);
      c.cookies.push(setCookie("session", token, c.host, c.secure, c.login!.kept ? logins.left(c.login!) : null));
      c.cookies.push(setCookie("device", logins.remember(a.id, c.jar.device), c.host, c.secure, YEAR));
      d.journal.noisy(a.id, `mot de passe changé par ${a.name}, ses autres sessions sont coupées`);
      return me(a);
    },

    async color(c, b): Promise<Me> {
      const a = signedIn(c);
      if (b.color !== null && !(PLAYER_COLORS as readonly number[]).includes(b.color)) throw new Refusal("refused");
      if (a.color !== b.color) {
        accounts.update(a, { color: b.color });
        d.recolored(a);
      }
      return me(a);
    },

    async logout(c, b): Promise<null> {
      if (c.login) {
        if (b.everywhere) {
          const { account } = c.login;
          logins.endAccount(account);
          tryTo("annulation des liens de mot de passe", () => invites.revokeAll((i) => i.account === account));
        } else logins.end(c.login.id);
      }
      forget(c);
      return null;
    },

    table: d.guests.table,
    guest: d.guests.guest,
    claim: d.guests.claim,
  };

  function session(c: Call): SessionInfo {
    const a = current(c);
    if (a) {
      const token = logins.rotate(c.login!, c.jar.session!);
      if (token) c.cookies.push(setCookie("session", token, c.host, c.secure, c.login!.kept ? logins.left(c.login!) : null));
    } else if (c.jar.session) forget(c);
    return { me: a ? me(a) : null, empty: !accounts.owner(), guest: a ? null : d.guests.known(c) };
  }

  /** Traite une demande /api/… ; faux si l'adresse n'en est pas une. */
  return (req: IncomingMessage, res: ServerResponse): boolean => {
    const path = (req.url ?? "").split("?")[0]!;
    if (!path.startsWith("/api/")) return false;
    const { host, origin } = req.headers;
    const jar = readCookies(req.headers.cookie, host, d.secureOnly);
    const c: Call = { ip: clientIp(req.socket.remoteAddress, req.headers["x-forwarded-for"], d.proxies), host, secure: d.secureOnly || (origin ?? "").startsWith("https:"), jar, login: null, cookies: [] };

    const reply = (status: number, body: unknown, extra: Record<string, string> = {}): void => {
      if (res.destroyed || res.headersSent) return;
      if (c.cookies.length) res.setHeader("Set-Cookie", c.cookies);
      const data = Buffer.from(JSON.stringify(body));
      res.writeHead(status, { "Content-Type": "application/json", "Content-Length": data.length, "Cache-Control": "no-store", ...extra }).end(data);
    };
    const fail = (e: unknown): void => {
      const r = e instanceof Refusal ? e : new Refusal(e instanceof Busy ? "busy" : e instanceof StorageError ? "storage" : "internal");
      // Le message d'erreur seulement : une demande peut contenir un mot de passe.
      if (r.code === "internal" || r.code === "storage") d.journal.trouble(path, e);
      const wait = r.wait ? Math.ceil(r.wait / 1000) : 0;
      // Le reste d'une demande refusée n'est pas lu : on ferme la connexion.
      const extra: Record<string, string> = { ...(wait ? { "Retry-After": String(wait) } : {}), ...(req.complete ? {} : { Connection: "close" }) };
      reply(STATUS[r.code] ?? 400, { error: r.code, ...(wait ? { wait } : {}), ...(r.suggest ? { suggest: r.suggest } : {}) }, extra);
    };

    const name = path.slice(5);
    if (name === "session") {
      if (req.method !== "GET") return reply(405, { error: "refused" }, { Allow: "GET" }), true;
      try {
        // Lié au schéma de la page : sans Origin sur un GET, le cookie reçu dit s'il était « Secure ».
        c.secure ||= /(^|;\s*)__Host-tripot/.test(req.headers.cookie ?? "");
        c.login = logins.find(jar.session);
        reply(200, session(c));
      } catch (e) {
        fail(e);
      }
      return true;
    }
    if (!Object.hasOwn(handlers, name)) return reply(404, { error: "refused" }), true;
    if (req.method !== "POST") return reply(405, { error: "refused" }, { Allow: "POST" }), true;
    const site = req.headers["sec-fetch-site"];
    const type = req.headers["content-type"]?.split(";")[0]?.trim();
    if (!originAllowed(origin, host, d.allowedOrigins, d.publicHost) || (site !== undefined && site !== "same-origin") || type !== "application/json") {
      d.journal.noisy(networkOf(c.ip), `demande refusée (origine ${quote(origin)}) depuis ${c.ip}`);
      return fail(new Refusal("refused")), true;
    }
    void (async () => {
      const key = name as AccountRequest;
      let data: unknown;
      try {
        data = JSON.parse(await readBody(req));
      } catch (e) {
        throw e instanceof Refusal ? e : new Refusal("refused");
      }
      const body = ACCOUNT_REQUESTS[key].safeParse(data);
      if (!body.success) throw new Refusal("refused");
      c.login = logins.find(jar.session);
      const run = handlers[key] as (c: Call, b: unknown) => Promise<unknown>;
      reply(200, await run(c, body.data));
    })().catch(fail);
    return true;
  };
}
