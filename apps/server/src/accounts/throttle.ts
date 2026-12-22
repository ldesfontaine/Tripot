import { networkOf } from "../net.js";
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
 * Un essai réussi est rendu, mais pas sans fin : se reconnecter en boucle est freiné aussi.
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

export class LoginThrottle {
  private readonly pairs: KeyedBuckets;
  private readonly addresses: KeyedBuckets;
  private readonly known: KeyedBuckets;
  private readonly links: KeyedBuckets;
  /** Essais réussis rendus : cinq d'affilée, puis cinq par minute. */
  private readonly refunds: KeyedBuckets;
  private readonly failures: WindowCounter;

  constructor(clock?: () => number) {
    this.pairs = new KeyedBuckets(5, 1 / 10, clock);
    this.addresses = new KeyedBuckets(20, 1 / 2, clock);
    this.known = new KeyedBuckets(10, 1 / 10, clock);
    this.links = new KeyedBuckets(30, 1, clock);
    this.refunds = new KeyedBuckets(5, 1 / 12, clock);
    this.failures = new WindowCounter(15 * 60_000, clock);
  }

  /** `known` : compte prouvé par ce navigateur (session, ou appareil déjà connu), ou null. */
  attempt(ip: string, name: string, known: string | null): Attempt {
    const net = networkOf(ip);
    const key = known ?? `${name}\n${net}`;
    const own = known ? this.known.of(key) : this.pairs.of(key);
    // L'adresse est partagée avec d'autres : un essai réussi lui est toujours rendu.
    const shared = known ? null : this.addresses.of(net);
    const buckets = shared ? [own, shared] : [own];
    const wait = Math.max(...buckets.map((b) => b.wait()));
    if (!wait) for (const b of buckets) b.take();
    const over = known ? 0 : this.failures.count(name) - SLOW_AFTER;
    return {
      wait,
      delay: Math.min(SLOW_MAX_MS, Math.max(0, over) * SLOW_STEP_MS),
      good: () => {
        shared?.give();
        if (this.refunds.of(key).take()) own.give();
      },
      bad: () => {
        // Inutile d'en retenir davantage : le ralentissement est déjà à son maximum.
        if (!known && over < SLOW_MAX_MS / SLOW_STEP_MS) this.failures.add(name);
      },
    };
  }

  /**
   * Liens à usage unique, à part des connexions. `valid` : numéro du lien s'il est bon, compté pour lui-même ;
   * sinon l'essai compte pour l'adresse. Des liens inventés ne retardent donc jamais une vraie invitation.
   */
  link(ip: string, valid: string | null): Pick<Attempt, "wait" | "good"> {
    const b = this.links.of(valid ? `lien ${valid}` : networkOf(ip));
    const wait = b.wait();
    if (!wait) b.take();
    return { wait, good: () => b.give() };
  }

  sweep(): void {
    this.pairs.sweep();
    this.addresses.sweep();
    this.known.sweep();
    this.links.sweep();
    this.refunds.sweep();
    this.failures.sweep();
  }
}
