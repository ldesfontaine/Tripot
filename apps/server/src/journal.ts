import { KeyedBuckets, TokenBucket } from "./rateLimit.js";

/*
 * Journal du serveur. Certaines lignes sont provoquées par des inconnus : sans borne, ils rempliraient le
 * disque. Chaque ligne est donc courte, et les lignes qu'un visiteur peut provoquer sont comptées, par
 * source et au total. Ce qui a été tu est résumé plus tard, en une ligne.
 */

export type Logger = (msg: string) => void;

const MAX_LINE = 500;
const MAX_ERROR = 2_000;

/** Texte venu d'un visiteur (en-tête, adresse) : court, sans caractère de contrôle. */
export function quote(raw: unknown, max = 100): string {
  const t = String(raw).replace(/[\p{C}]/gu, "·");
  return t.length > max ? `${t.slice(0, max)}…` : t;
}

export interface Journal {
  /** Ligne voulue par le serveur lui-même (démarrage, compte créé…). */
  say: Logger;
  /** Ligne qu'un visiteur peut provoquer. `source` : son adresse ou son compte. */
  noisy(source: string, msg: string): void;
  /** Panne interne : une par minute et par cause, avec le détail. */
  trouble(cause: string, e: unknown): void;
  sweep(): void;
}

export function createJournal(out: Logger, clock?: () => number): Journal {
  const perSource = new KeyedBuckets(10, 10 / 60, clock);
  const total = new TokenBucket(60, 1, clock);
  const troubles = new KeyedBuckets(1, 1 / 60, clock);
  let hushed = 0;
  const say = (msg: string, max = MAX_LINE) => out(msg.length > max ? `${msg.slice(0, max)}…` : msg);
  return {
    say,
    noisy(source, msg) {
      if (!perSource.of(source).take() || !total.take()) hushed++;
      else say(msg);
    },
    trouble(cause, e) {
      if (troubles.of(cause).take()) say(`ERREUR ${cause} : ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`, MAX_ERROR);
      else hushed++;
    },
    sweep() {
      perSource.sweep();
      troubles.sweep();
      // Le résumé suit la même règle que le reste : une ligne par minute au plus.
      if (hushed && troubles.of("\nrésumé").take()) {
        say(`${hushed} ligne(s) de journal tue(s), trop répétées`);
        hushed = 0;
      }
    },
  };
}
