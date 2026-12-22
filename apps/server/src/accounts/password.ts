import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";
import { PASSWORD_MAX, PASSWORD_MIN, type AccountError } from "@tripot/shared";
import lists from "./common-passwords.json";

/*
 * Mots de passe : scrypt, sel unique de 16 octets, réglages recommandés par l'OWASP (N = 2^15, r = 8,
 * p = 3 : 32 Mo et environ un quart de seconde par calcul). Le calcul tourne dans un fil à part et un
 * seul à la fois : les parties en cours ne l'attendent pas et la mémoire reste bornée.
 */

interface Cost {
  logN: number;
  r: number;
  p: number;
}
const COST: Cost = { logN: 15, r: 8, p: 3 };
const SALT = 16;
const KEY = 32;
/** Au-delà, on refuse tout de suite plutôt que de faire attendre tout le monde. */
const MAX_WAITING = 40;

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

export class PasswordHasher {
  private readonly first: (() => void)[] = [];
  private readonly others: (() => void)[] = [];
  private busy = false;

  /** `known` : appareil déjà connu ou lien valide, servi avant les inconnus. */
  private async turn<T>(known: boolean, job: () => Promise<T>): Promise<T> {
    if (this.busy) {
      const lane = known ? this.first : this.others;
      if (lane.length >= MAX_WAITING) throw new Busy();
      await new Promise<void>((go) => lane.push(go));
    }
    this.busy = true;
    try {
      return await job();
    } finally {
      const next = this.first.shift() ?? this.others.shift();
      if (next) next();
      else this.busy = false;
    }
  }

  hash(password: string): Promise<string> {
    return this.turn(true, async () => {
      const salt = randomBytes(SALT);
      return encode(COST, salt, await derive(password, salt, COST));
    });
  }

  /** `stored` vaut null pour un pseudo inconnu : même travail, toujours faux. */
  verify(password: string, stored: string | null, known = false): Promise<boolean> {
    return this.turn(known, async () => {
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
