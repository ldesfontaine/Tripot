import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { PASSWORD_MAX, PASSWORD_MIN, type AccountError } from "@tripot/shared";
import lists from "./common-passwords.json";

/*
 * Mots de passe : scrypt, sel unique de 16 octets, réglages recommandés par l'OWASP (N = 2^15, r = 8,
 * p = 3 : 32 Mo et environ un quart de seconde par calcul). Le calcul tourne dans un fil à part et un
 * seul à la fois : les parties en cours ne l'attendent pas et la mémoire reste bornée. La file est partagée
 * équitablement : personne, même avec un vrai compte, ne peut l'occuper au point d'en priver les autres.
 */

interface Cost {
  logN: number;
  r: number;
  p: number;
}
const COST: Cost = { logN: 15, r: 8, p: 3 };
const SALT = 16;
const KEY = 32;
/** File pleine : la source qui l'encombre perd sa dernière demande. */
const MAX_WAITING = 40;
/** Demandes en attente pour un même compte : une page n'en envoie qu'une à la fois. */
const MAX_PER_ACCOUNT = 3;
/** Après deux joueurs connus, un inconnu passe s'il y en a un. */
const KNOWN_IN_A_ROW = 2;

export class Busy extends Error {}

const normal = (password: string): Buffer => Buffer.from(password.normalize("NFKC"), "utf8");

function derive(password: string, salt: Buffer, c: Cost): Promise<Buffer> {
  const o: ScryptOptions = { N: 2 ** c.logN, r: c.r, p: c.p, maxmem: 256 * 2 ** c.logN * c.r };
  return new Promise((ok, ko) => scrypt(normal(password), salt, KEY, o, (e, key) => (e ? ko(e) : ok(key))));
}

const encode = (c: Cost, salt: Buffer, key: Buffer): string => ["scrypt", c.logN, c.r, c.p, salt.toString("base64url"), key.toString("base64url")].join("$");

export const PASSWORD_HASH = /^scrypt\$(1[4-9]|2[0-2])\$(\d{1,2})\$(\d{1,2})\$([A-Za-z0-9_-]{22,})\$([A-Za-z0-9_-]{43})$/;

function decode(stored: string): { cost: Cost; salt: Buffer; key: Buffer } {
  const m = PASSWORD_HASH.exec(stored);
  if (!m) throw new Error("empreinte de mot de passe illisible");
  return { cost: { logN: Number(m[1]), r: Number(m[2]), p: Number(m[3]) }, salt: Buffer.from(m[4]!, "base64url"), key: Buffer.from(m[5]!, "base64url") };
}

/** Empreinte sans mot de passe connu : un pseudo inconnu coûte exactement le même calcul. */
const NOBODY = encode(COST, randomBytes(SALT), randomBytes(KEY));

/**
 * Pour qui se fait un calcul : un compte prouvé (session, navigateur connu, lien valable) ou un inconnu,
 * désigné par son adresse.
 */
export type For = { account: string } | { stranger: string };

interface Waiter {
  go: () => void;
  drop: () => void;
}

/** File où chaque source passe à son tour : en demander cent ne fait pas passer plus souvent. */
class FairLane {
  private readonly sources = new Map<string, Waiter[]>();
  size = 0;

  count(source: string): number {
    return this.sources.get(source)?.length ?? 0;
  }

  push(source: string, w: Waiter): void {
    const list = this.sources.get(source);
    if (list) list.push(w);
    else this.sources.set(source, [w]);
    this.size++;
  }

  next(): Waiter | undefined {
    const first = this.sources.entries().next().value;
    if (!first) return undefined;
    const [source, list] = first;
    const w = list.shift()!;
    this.sources.delete(source);
    if (list.length) this.sources.set(source, list);
    this.size--;
    return w;
  }

  /** Fait de la place aux dépens de la source la plus présente ; faux si c'est celle qui demande. */
  crowdOut(source: string): boolean {
    let most = source;
    for (const [k, list] of this.sources) if (list.length > this.count(most)) most = k;
    if (most === source) return false;
    const list = this.sources.get(most)!;
    list.pop()!.drop();
    if (!list.length) this.sources.delete(most);
    this.size--;
    return true;
  }
}

export class PasswordHasher {
  private readonly known = new FairLane();
  private readonly strangers = new FairLane();
  private inARow = 0;
  private busy = false;

  private async turn<T>(who: For, job: () => Promise<T>): Promise<T> {
    if (this.busy) {
      const [lane, source] = "account" in who ? [this.known, who.account] : [this.strangers, who.stranger];
      if (lane === this.known && lane.count(source) >= MAX_PER_ACCOUNT) throw new Busy();
      if (lane.size >= MAX_WAITING && !lane.crowdOut(source)) throw new Busy();
      await new Promise<void>((go, ko) => lane.push(source, { go, drop: () => ko(new Busy()) }));
    }
    this.busy = true;
    try {
      return await job();
    } finally {
      const next = this.pick();
      if (next) next.go();
      else this.busy = false;
    }
  }

  private pick(): Waiter | undefined {
    if (this.known.size && (this.inARow < KNOWN_IN_A_ROW || !this.strangers.size)) {
      this.inARow++;
      return this.known.next();
    }
    this.inARow = 0;
    return this.strangers.next();
  }

  hash(password: string, who: For): Promise<string> {
    return this.turn(who, async () => {
      const salt = randomBytes(SALT);
      return encode(COST, salt, await derive(password, salt, COST));
    });
  }

  /** `stored` vaut null pour un pseudo inconnu : même travail, toujours faux. */
  verify(password: string, stored: string | null, who: For): Promise<boolean> {
    return this.turn(who, async () => {
      const { cost, salt, key } = decode(stored ?? NOBODY);
      return timingSafeEqual(await derive(password, salt, cost), key) && stored !== null;
    });
  }
}

/** Vrai si l'empreinte date d'anciens réglages : on la refait à la prochaine connexion. */
export function outdated(stored: string): boolean {
  const { cost } = decode(stored);
  return cost.logN !== COST.logN || cost.r !== COST.r || cost.p !== COST.p;
}

const LONG = new Set(lists.longs.split(" "));
const WORDS = new Set(lists.mots.split(" "));
const ROWS = ["abcdefghijklmnopqrstuvwxyz", "01234567890", "azertyuiopqsdfghjklmwxcvbn", "qwertyuiopasdfghjklzxcvbnm"].flatMap((r) => [r, [...r].reverse().join("")]);

/** Refus d'un nouveau mot de passe : trop court, trop long, trop courant ou tiré du pseudo. null = accepté. */
export function passwordProblem(password: string, name: string): AccountError | null {
  const p = password.normalize("NFKC");
  const size = [...p].length;
  if (size < PASSWORD_MIN) return "password_short";
  if (size > PASSWORD_MAX) return "password_long";
  const low = p.toLowerCase();
  // « soleil2024!! » reste « soleil » : on juge aussi ce qui reste sans les chiffres et signes du bout.
  const core = low.replace(/^[^\p{L}]+|[^\p{L}]+$/gu, "");
  const half = low.slice(0, Math.ceil(low.length / 2));
  const common =
    LONG.has(low) || LONG.has(core) || WORDS.has(core) ||
    // Rien que des chiffres et des signes (dates, numéros), ou presque toujours les mêmes caractères.
    (core === "" && size < 16) || new Set(low).size < 5 ||
    // Un mot courant écrit deux fois.
    (low === half + half && (WORDS.has(half) || LONG.has(half))) ||
    // Une rangée du clavier ou l'alphabet.
    ROWS.some((r) => r.includes(low) || (core.length >= 5 && r.includes(core)));
  if (common) return "password_common";
  // Sans le pseudo ni le nom du site, il doit rester de quoi faire un mot de passe.
  const rest = [name.normalize("NFKC").toLowerCase(), "tripot"].reduce((left, word) => left.replaceAll(word, ""), low);
  if (rest.length < 6 && rest !== low) return "password_name";
  return null;
}
