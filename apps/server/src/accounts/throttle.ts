import { isIP } from "node:net";
import { KeyedBuckets, WindowCounter } from "../rateLimit.js";

/*
 * Essais de mot de passe. Le but est de ralentir, jamais de fermer un compte :
 *
 *  - un navigateur déjà connu du compte a sa propre file, que personne d'autre ne peut épuiser ;
 *  - sinon, cinq essais d'affilée par pseudo et par adresse, puis un toutes les dix secondes ;
 *  - par adresse, tous pseudos confondus : large, car plusieurs joueurs peuvent partager la même
 *    (VPN, proxy) ;
 *  - par pseudo, toutes adresses confondues : au-delà de vingt échecs en un quart d'heure, chaque essai
 *    attend un peu plus (trois secondes au plus) avant d'être vérifié. Il n'est jamais refusé.
 *
 * Tout est compté par pseudo tapé, que le compte existe ou non.
 */

const SLOW_AFTER = 20;
const SLOW_STEP_MS = 250;
const SLOW_MAX_MS = 3_000;

export interface Attempt {
  /** Millisecondes à attendre avant d'essayer ; 0 : essai accepté et compté. */
  wait: number;
  /** Ralentissement avant la vérification. */
  delay: number;
  good(): void;
  bad(): void;
}

/** Une adresse IPv6 en vaut des milliards : on compte par réseau /64. */
export function networkOf(ip: string): string {
  if (isIP(ip) !== 6) return ip;
  const [head = "", tail] = ip.split("%")[0]!.split("::");
  const left = head.split(":").filter(Boolean);
  const right = tail === undefined ? [] : tail.split(":").filter(Boolean);
  const full = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
  return `${full.slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(":")}::/64`;
}

export class LoginThrottle {
  private readonly pairs: KeyedBuckets;
  private readonly addresses: KeyedBuckets;
  private readonly known: KeyedBuckets;
  private readonly links: KeyedBuckets;
  private readonly failures: WindowCounter;

  constructor(clock?: () => number) {
    this.pairs = new KeyedBuckets(5, 1 / 10, clock);
    this.addresses = new KeyedBuckets(30, 1 / 2, clock);
    this.known = new KeyedBuckets(10, 1 / 10, clock);
    this.links = new KeyedBuckets(30, 1, clock);
    this.failures = new WindowCounter(15 * 60_000, clock);
  }

  /** `device` : clé d'un navigateur connu de ce compte, ou null. */
  attempt(ip: string, name: string, device: string | null): Attempt {
    const net = networkOf(ip);
    const buckets = device ? [this.known.of(device)] : [this.pairs.of(`${name}\n${net}`), this.addresses.of(net)];
    const wait = Math.max(...buckets.map((b) => b.wait()));
    if (!wait) for (const b of buckets) b.take();
    const over = device ? 0 : this.failures.count(name) - SLOW_AFTER;
    return {
      wait,
      delay: Math.min(SLOW_MAX_MS, Math.max(0, over) * SLOW_STEP_MS),
      good: () => buckets.forEach((b) => b.give()),
      bad: () => {
        // Inutile d'en retenir davantage : le ralentissement est déjà à son maximum.
        if (!device && over < SLOW_MAX_MS / SLOW_STEP_MS) this.failures.add(name);
      },
    };
  }

  /** Liens à usage unique : par adresse, à part des connexions. Un lien valable rend son essai. */
  link(ip: string): Pick<Attempt, "wait" | "good"> {
    const b = this.links.of(networkOf(ip));
    const wait = b.wait();
    if (!wait) b.take();
    return { wait, good: () => b.give() };
  }

  sweep(): void {
    this.pairs.sweep();
    this.addresses.sweep();
    this.known.sweep();
    this.links.sweep();
    this.failures.sweep();
  }
}
