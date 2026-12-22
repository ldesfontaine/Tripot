import { LagQueue, type LagConfig } from "../../lag.js";
import { CrabSt, crabRadius } from "./crab.js";
import { BernardsClient, BernardsHost, TICK_MS } from "./net.js";
import { PROPS } from "./props.js";
import { Robot } from "./robot.js";
import { Rng } from "./rng.js";
import { Phase, startNight, type BernardsSettings } from "./sim.js";

/*
 * Banc réseau à temps virtuel : un vrai hôte, de vrais clients, le modèle de latence de la plateforme
 * (aller, gigue, perte retransmise à la TCP) entre les deux. Des robots jouent en ne lisant que l'écran
 * de leur client. On mesure ce qu'un joueur ressent, et si les prises sont justes vues de chez lui.
 */

export interface Link {
  /** Aller-retour (ms), gigue de chaque trajet (±ms) et perte. */
  rtt: number;
  jitter: number;
  loss: number;
}

export interface Report {
  link: Link;
  /** Ticks entre l'appui et le mouvement de mon crabe à l'écran. */
  reaction: number;
  /** Corrections de prédiction (m) : médiane, 99e centile, et part au-dessus de 30 cm. */
  median: number;
  p99: number;
  jolts: number;
  /** Retard d'affichage des autres (ms), médiane et pire. */
  delay: number;
  delayMax: number;
  caught: number;
  /** Prises où, sur mon écran, la main était passée à côté. */
  unfair: number;
  families: number;
  /** Octets par seconde, vers le joueur et depuis lui. */
  down: number;
  up: number;
}

export function runBench(links: Link[], o: { seconds: number; night?: number; seed?: number; settings?: Partial<BernardsSettings>; bold?: number }): { reports: Report[]; host: BernardsHost } {
  const rng = new Rng(o.seed ?? 5);
  const ids = links.map((_, i) => `p${i}`);
  const host = new BernardsHost(ids.map((id) => ({ id, name: id, color: 0 })), { maxPlayers: 6, nights: 3, nightSec: 420, crowd: "normaux", ...o.settings }, 4242 + (o.seed ?? 0));
  if (o.night) {
    host.world.level = 1 + o.night * 2;
    startNight(host.world, o.night);
  }
  let now = 0;
  const timers: { at: number; k: number; fn: () => void }[] = [];
  let order = 0;
  const deps = { now: () => now, random: () => rng.next(), setTimer: (fn: () => void, ms: number) => timers.push({ at: now + ms, k: order++, fn }) };
  const players = links.map((link, i) => {
    const lag: LagConfig = { latencyMs: link.rtt / 2, jitterMs: link.jitter, loss: link.loss };
    return {
      i, link,
      net: new BernardsClient(i, host.world.seed, i + 1),
      robot: new Robot(new Rng(99 + i), { lag: 14, bold: o.bold ?? 0.65 }),
      up: new LagQueue(lag, deps),
      down: new LagQueue(lag, deps),
      bytesUp: 0, bytesDown: 0, delays: [] as number[],
      // Une horloge de joueur n'est jamais calée sur celle du serveur.
      phase: rng.range(0, TICK_MS), pressedAt: -1, reaction: -1, x: 0, y: 0, caught: 0, unfair: 0, nearest: 99,
      /** Distance minimale, sur cet écran, entre une main qui se ferme et moi (2 dernières secondes). */
      hands: [] as { at: number; d: number }[],
    };
  });
  const ticks = o.seconds * 60;
  for (let t = 0; t < ticks; t++) {
    now = t * TICK_MS;
    timers.sort((a, b) => a.at - b.at || a.k - b.k);
    while (timers.length && timers[0]!.at <= now) timers.shift()!.fn();
    for (const p of players) {
      const at = now + p.phase;
      const s = p.net.scene(at, 1);
      const me = p.net.local;
      let input = { b: 0, dir: 0, aim: 0, choice: 0 };
      if (s && me) {
        input = p.robot.think({ city: p.net.city, broken: s.broken, limit: s.limit, level: s.level, me, props: s.props, humans: s.humans, left: s.phaseEnd - s.tick, whim: s.whim, mates: s.crabs, offers: s.phase === Phase.Moult ? 3 : 0 });
        if (p.pressedAt < 0 && input.b & 1) (p.pressedAt = t), (p.x = me.x), (p.y = me.y);
        p.delays.push(p.net.serverTick(at) * TICK_MS - p.net.viewTick(at) * TICK_MS + p.link.rtt / 2);
        const r = me.shell >= 0 && s.props[me.shell] ? PROPS[s.props[me.shell]!.k]!.r * 0.7 : crabRadius(s.level);
        for (const h of s.humans) if (h.st === 6 && h.who === p.i) p.hands.push({ at: now, d: Math.hypot(h.x - me.x, h.y - me.y) - r });
        while (p.hands.length && p.hands[0]!.at < now - 2000) p.hands.shift();
      }
      const data = p.net.tickInput(input, at);
      if (p.pressedAt >= 0 && p.reaction < 0 && p.net.local && Math.hypot(p.net.local.x - p.x, p.net.local.y - p.y) > 0.0005) p.reaction = t - p.pressedAt;
      p.bytesUp += data.length;
      p.up.push(() => void host.input(ids[p.i]!, data));
      p.net.mine.length = 0;
      for (const e of p.net.takeEvents(at))
        if (e.e === "caught" && e.n === p.i) {
          p.caught++;
          // La main qui se ferme porte à 2,65 m du corps au plus (fente et bras) : au-delà, c'était raté à l'écran.
          if (Math.min(99, ...p.hands.map((x) => x.d)) > 2.65) p.unfair++;
        }
    }
    host.step();
    if (host.fresh)
      for (const p of players) {
        const data = host.snapshotFor(ids[p.i]!)!;
        p.bytesDown += data.length;
        p.down.push(() => void p.net.onSnapshot(data, now));
      }
  }
  const reports = players.map((p): Report => {
    const c = [...p.net.corrections].sort((a, b) => a - b);
    const d = p.delays.sort((a, b) => a - b);
    return {
      link: p.link, reaction: p.reaction,
      median: c[Math.floor(c.length / 2)] ?? 0, p99: c[Math.floor(c.length * 0.99)] ?? 0, jolts: c.filter((x) => x > 0.3).length / Math.max(1, c.length),
      delay: d[Math.floor(d.length / 2)] ?? 0, delayMax: d[Math.floor(d.length * 0.99)] ?? 0,
      caught: p.caught, unfair: p.unfair, families: host.world.crabs[p.i]!.tally.families,
      down: p.bytesDown / o.seconds, up: p.bytesUp / o.seconds,
    };
  });
  return { reports, host };
}
export { CrabSt };
