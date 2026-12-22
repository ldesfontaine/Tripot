import { BernardsClient, BernardsHost, Phase, PropSt, Robot, Rng, startNight, type BernardsSettings, type Scene } from "@tripot/shared/bernards";
import { Stage } from "./stage.js";

/*
 * Atelier hors ligne (art.html) : une partie entière dans la page, vrai moteur et vrai codec, à temps
 * virtuel. Sert à l'affiche, aux captures et au film. N'est pas chargé par le jeu.
 */

const COLORS = [0xd96542, 0xb999c7, 0xe8b04a, 0xe0607e, 0x8c9cff, 0xf2e6d8];
const TICK = 1000 / 60;

export interface Still {
  /** Avance le jeu, puis dessine. */
  step(ms: number, draw?: boolean): Scene;
  host: BernardsHost;
  stage: Stage;
  net: BernardsClient;
}

export function openStill(el: HTMLElement, o: { seed: number; night: number; players: number; level?: number; settings?: Partial<BernardsSettings> }): Still {
  const ids = Array.from({ length: o.players }, (_, i) => `p${i}`);
  const host = new BernardsHost(ids.map((id, i) => ({ id, name: ["Ana", "Bob", "Cleo", "Dan", "Eve", "Fred"][i]!, color: COLORS[i]! })), { maxPlayers: 6, nights: 3, nightSec: 300, crowd: "normaux", ...o.settings }, o.seed);
  const w = host.world;
  if (o.night) {
    w.level = o.level ?? 1 + o.night * 2;
    w.total = [0, 60, 210][o.night]!;
    startNight(w, o.night);
  }
  const nets = ids.map((_, i) => new BernardsClient(i, o.seed, i));
  const bots = ids.map((_, i) => new Robot(new Rng(o.seed + i * 7), { lag: 14, bold: 0.7 }));
  const stage = new Stage(el, nets[0]!.city, COLORS.slice(0, o.players), 0);
  let now = 1000;
  let drawn = now;
  let last: Scene | null = null;
  const step = (ms: number, draw = true): Scene => {
    for (const end = now + ms; now < end - 0.01; ) {
      now += TICK;
      nets.forEach((net, i) => {
        const s = i === 0 ? last : null;
        const me = net.local;
        const v = { city: net.city, broken: w.broken, limit: w.limit, level: w.level, me: me ?? w.crabs[i]!, props: w.props, humans: w.humans.map((h) => ({ x: h.x, y: h.y, dir: h.dir, st: h.st, gauge: Math.max(...h.gauge), who: h.target >= 0 ? h.target : h.gauge.indexOf(Math.max(...h.gauge)) })), left: w.phaseEnd - w.tick, whim: w.whim, mates: w.crabs, offers: w.phase === Phase.Moult ? 3 : 0 };
        void s;
        host.input(ids[i]!, net.tickInput(bots[i]!.think(v), now));
      });
      host.step();
      if (host.fresh) nets.forEach((net, i) => net.onSnapshot(host.snapshotFor(ids[i]!)!, now));
      nets.slice(1).forEach((n) => (n.mine.length = 0, n.takeEvents(now)));
      const s = nets[0]!.scene(now, 1);
      if (!s) continue;
      last = s;
      if (stage.crabs.at[0]) {
        for (const e of nets[0]!.mine.splice(0)) stage.play({ e: e.e, h: 0, n: e.n }, s, now);
        for (const e of nets[0]!.takeEvents(now)) stage.play(e, s, now);
      }
      if (draw && now - drawn >= 1000 / 25 - 1) {
        stage.setLoot(w.loot, now);
        stage.frame(s, now, now - drawn, nets[0]!.reachable(), w.tick);
        drawn = now;
      }
    }
    return last!;
  };
  return { step, host, stage, net: nets[0]! };
}

/** Page d'atelier : ?scene=bernards&seed=&night=&t=&players=. Laisse la main au script par `window.__still`. */
export async function openAtelier(el: HTMLElement, q: URLSearchParams): Promise<void> {
  const n = (k: string, d: number) => Number(q.get(k) ?? d);
  const s = openStill(el, { seed: n("seed", 7), night: n("night", 0), players: n("players", 3) });
  // Sans dessiner d'abord : le rendu logiciel est lent, la simulation non.
  s.step(n("t", 0) * 1000, false);
  const at = q.get("at")?.split("_").map(Number);
  if (at) {
    Object.assign(s.host.world.crabs[0]!, { x: at[0], y: at[1], shell: -1 });
    s.step(700, false);
  }
  const skip = q.get("until");
  if (skip === "porte") for (let k = 0; k < 400 && !(s.host.world.crabs[0]!.shell >= 0 && s.host.world.props[s.host.world.crabs[0]!.shell]!.st === PropSt.Worn); k++) s.step(100, false);
  for (let k = 0; k < 8; k++) s.step(40);
  (window as unknown as { __still: Still }).__still = s;
}
