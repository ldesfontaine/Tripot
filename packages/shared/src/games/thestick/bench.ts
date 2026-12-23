import { BrClient, BrHost, TICK_MS } from "./net.js";
import { robotKeys, type RobotMind } from "./robot.js";
import { Act, type BrSettings } from "./sim.js";

/*
 * Banc réseau : un vrai serveur de match et deux vrais clients, reliés par des liens simulés (latence,
 * gigue, pertes). Une perte se voit comme sur TCP : le paquet est renvoyé, et tout ce qui le suit
 * attend. Sert aux tests et à `pnpm netcode:stick`. Pas exporté par le paquet.
 */

export interface Link {
  /** Aller-retour (ms). */
  rtt: number;
  jitter: number;
  /** Part de paquets perdus puis renvoyés (0 à 1). */
  loss: number;
}

export interface Quality {
  /** Corrections de prédiction hors projections (px). */
  median: number;
  p95: number;
  worst: number;
  /** Images où mon bonhomme recule à l'écran de plus de 10 px alors que je le pousse vers l'avant, par minute. */
  snaps: number;
  /** Images où l'adversaire saute de plus de 24 px (trois fois la course) sans avoir été projeté, par minute. */
  jumps: number;
  hits: number;
  /** Coups que l'écran de l'attaquant a montrés, et ceux que le serveur a comptés. */
  seen: number;
  counted: number;
  /** Images où mon bonhomme bondit de plus de 90 px, projections comprises, par minute. */
  leaps: number;
  /** Coups portés par chacun, et vainqueur (-1 : pas fini). */
  landed: [number, number];
  winner: number;
}

/** `link` : la même connexion pour les deux, ou une chacun. */
export function measure(link: Link | readonly [Link, Link], arena: string, seconds: number, seed = 1, over: Partial<BrSettings> = {}): Quality {
  let rnd = seed * 48271 + 11;
  const random = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647);
  const players = ["a", "b"].map((id, k) => ({ id, name: id, color: k }));
  const host = new BrHost(players, { mode: "ffa", lives: 9, roundSec: 600, items: true, events: "normal", arena, ...over }, seed);
  const clients = [new BrClient(0, arena), new BrClient(1, arena)];
  const queues: { list: { at: number; run: () => void }[]; last: number }[] = Array.from({ length: 4 }, () => ({ list: [], last: 0 }));
  let now = 0;
  const links = "rtt" in link ? [link, link] : link;
  const post = (k: number, run: () => void) => {
    const q = queues[k]!;
    const link = links[k % 2]!;
    let at = now + link.rtt / 2 + (random() * 2 - 1) * link.jitter;
    if (random() < link.loss) at += Math.max(60, link.rtt) + 40;
    at = Math.max(at, q.last);
    q.last = at;
    q.list.push({ at, run });
  };
  const minds: RobotMind[] = [0, 1].map(() => ({ random, greed: 0.5, caution: 0.7 }));
  const keys = [0, 0];
  const errors: number[] = [];
  const shown = [null, null] as ({ x: number; stun: number } | null)[];
  const seen = [null, null] as ({ x: number; y: number } | null)[];
  let snaps = 0;
  let jumps = 0;
  let hits = 0;
  const claims: number[][] = [[], []];
  let [seenHits, counted, leaps] = [0, 0, 0];
  /** Dernier échange de places au chapeau : ce bond-là est voulu. */
  let swap = -99;
  const drawn = [null, null] as ({ x: number; y: number } | null)[];
  const landed: [number, number] = [0, 0];
  for (let k = 0; k < seconds * 60 && !host.world.ended; k++) {
    now += TICK_MS;
    for (const q of queues) while (q.list[0] && q.list[0].at <= now) q.list.shift()!.run();
    clients.forEach((c, i) => {
      const rs = c.render(now);
      const me = c.local;
      if (rs && me) {
        const stage = Math.round(c.stageTick(now));
        const view = { arena, tick: stage, solids: c.env(stage).solids, hazard: rs.hazard, cracks: c.cracks, fighters: rs.fighters, items: rs.items.filter((it) => it.kind < 100), friends: () => false };
        keys[i] = robotKeys(view, i, keys[i]!, minds[i]!);
        const mine = rs.fighters[i]!;
        const before = shown[i];
        const from = drawn[i];
        const far = from ? Math.hypot(mine.x - from.x, mine.y - from.y) : 0;
        if (far > 90 && far < 900 && mine.act !== Act.Dead && k > swap + 60) leaps++;
        drawn[i] = mine.act === Act.Dead ? null : { x: mine.x, y: mine.y };
        const calm = me.act !== Act.Stun && me.act !== Act.Dead && me.stop === 0 && me.inv === 0 && host.world.fighters[i]!.act !== Act.Stun;
        // Il pousse, il avance, et pourtant l'image recule de plus d'un pas de course : c'est le défaut qu'on traque.
        if (before && calm && before.stun === 0) {
          const push = (keys[i]! & 2 ? 1 : 0) - (keys[i]! & 1 ? 1 : 0);
          if (push && Math.sign(me.vx) === push && (mine.x - before.x) * push < -10) snaps++;
        }
        const other = rs.fighters[1 - i]!;
        const still = other.act === Act.Stun || other.act === Act.Dead || other.inv > 0;
        // Franchir une porte de l'hôtel n'est pas un défaut du réseau.
        const hop = seen[i] ? Math.abs(other.x - seen[i]!.x) : 0;
        // Un parapluie dans la tempête dépasse pour de bon trois fois la course : on compare à sa vitesse.
        if (!still && hop > 24 && hop > Math.abs(other.vx) / 40 && hop < 900) jumps++;
        seen[i] = still ? null : { x: other.x, y: other.y };
        shown[i] = { x: mine.x, stun: calm ? 0 : 20 };
        if (calm && before) shown[i]!.stun = Math.max(0, before.stun - 1);
      }
      const packet = c.tickInput(keys[i]!, now);
      post(i, () => host.input(players[i]!.id, packet));
      // Toujours une touche par paquet : son numéro est celui de la dernière commande.
      for (const _ of c.touches.splice(0)) claims[i]!.push((k + 1) & 0xffff), seenHits++;
    });
    const events = host.step();
    if (events.some((e) => e.e === "swap")) swap = k;
    claims.forEach((list, i) => {
      const done = host.world.fighters[i]!.lastSeq;
      if (list.length && list[0]! <= done && events.some((e) => e.e === "hit" && e.a === i && e.v !== i)) list.shift(), counted++;
      while (list.length && list[0]! < done - 3) list.shift();
    });
    for (const e of events)
      if (e.e === "hit") {
        hits++;
        if (e.a !== e.v) landed[e.a as 0 | 1]++;
      }
    if (host.hasFreshSnapshot)
      clients.forEach((c, i) => {
        const bytes = host.snapshotFor(players[i]!.id)!;
        post(2 + i, () => {
          const n = c.corrections.length;
          const stunned = c.local?.act === Act.Stun;
          c.onSnapshot(bytes, now);
          // Un coup reçu déplace forcément : on ne juge que les moments sans projection.
          if (c.corrections.length > n || n >= 200) if (!stunned && c.local?.act !== Act.Stun && c.local?.act !== Act.Dead && k > 90 && c.corrections.at(-1)! < 400) errors.push(c.corrections.at(-1)!);
        });
      });
    clients.forEach((c) => c.decay(TICK_MS));
  }
  errors.sort((a, b) => a - b);
  const at = (p: number) => errors[Math.min(errors.length - 1, Math.floor(errors.length * p))] ?? 0;
  return { median: at(0.5), p95: at(0.95), worst: at(0.999), snaps: snaps / 2 / (seconds / 60), jumps: jumps / 2 / (seconds / 60), hits, seen: seenHits, counted, leaps: leaps / 2 / (seconds / 60), landed, winner: host.world.ended?.winner ?? -1 };
}
