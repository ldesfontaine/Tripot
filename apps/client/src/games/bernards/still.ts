import { BernardsClient, BernardsHost, Hk, Hs, Phase, PropSt, Robot, Rng, propIndex, startNight, type BernardsSettings, type Scene } from "@tripot/shared/bernards";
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
  /** Plus personne ne joue : la pose tient. */
  still: { on: boolean };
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
  const still = { on: false };
  const step = (ms: number, draw = true): Scene => {
    for (const end = now + ms; now < end - 0.01; ) {
      now += TICK;
      nets.forEach((net, i) => {
        const s = i === 0 ? last : null;
        const me = net.local;
        const v = { city: net.city, broken: w.broken, limit: w.limit, level: w.level, me: me ?? w.crabs[i]!, props: w.props, humans: w.humans.map((h) => ({ x: h.x, y: h.y, dir: h.dir, st: h.st, gauge: Math.max(...h.gauge), who: h.target >= 0 ? h.target : h.gauge.indexOf(Math.max(...h.gauge)) })), left: w.phaseEnd - w.tick, whim: w.whim, mates: w.crabs, offers: w.phase === Phase.Moult ? 3 : 0 };
        void s;
        host.input(ids[i]!, net.tickInput(still.on ? { b: 0, dir: 0, aim: 192, choice: 0 } : bots[i]!.think(v), now));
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
  return { step, host, stage, net: nets[0]!, still };
}

/** L'affiche : une rue déserte, un vigile qui doute, et un frigo qui n'a rien à faire là. */
export function posterBernards(el: HTMLElement): void {
  const st = openStill(el, { seed: 12, night: 1, players: 2, level: 4 });
  const w = st.host.world;
  st.step(400, false);
  st.still.on = true;
  w.humans.forEach((h) => (h.st = Hs.Gone));
  w.props.forEach((p) => (p.st = PropSt.Home));
  const o = w.city.obstacles.find((x) => x.k === "boutique" && Math.abs(x.x) < 9)!;
  const [x, y] = [o.x + 0.2, o.y - 6.4];
  const wear = (slot: number, id: string, px: number, py: number, dir: number): void => {
    Object.assign(w.props[slot]!, { k: propIndex(id), x: px, y: py, st: PropSt.Worn, dir, guest: -1, on: 0 });
    Object.assign(w.crabs[slot]!, { x: px, y: py, shell: slot, face: dir, vx: 0, vy: 0, duck: 0, st: 0, boost: 0 });
  };
  wear(0, "frigo", x + 0.6, y, -Math.PI / 2 + 0.22);
  wear(1, "cone", x + 2.75, y + 2.2, -Math.PI / 2 - 0.2);
  Object.assign(w.humans[0]!, { k: Hk.Vigile, x: x - 1.3, y: y + 2.0, dir: -Math.PI / 2 + 0.75, st: Hs.Doubt, prop: -1, target: 0, t: 0, until: 9e9, gauge: w.crabs.map(() => 0.5) });
  // Le second n'est qu'un cône, à deux yeux près.
  w.crabs[1]!.duck = 1;
  for (const x2 of w.city.obstacles) if (x2.soft && x2.k !== "lampadaire" && Math.abs(x2.x - x) < 7 && x2.y < y + 4.5) w.broken[x2.id] = 1;
  // Les règles s'arrêtent là : tout le monde tient la pose.
  const frozen = st.host as unknown as { step: () => boolean; capture: () => void };
  frozen.step = () => {
    if (++w.tick % 3 === 0) frozen.capture();
    return false;
  };
  st.stage.cinema = { x: x + 0.35, y: y - 0.2, h: 0.55, dist: 10.4, pitch: 0.3, yaw: -0.08 };
  for (let i = 0; i < 22; i++) st.step(40);
}

/** Page d'atelier : ?scene=bernards&seed=&night=&t=&players=. Laisse la main au script par `window.__still`. */
export async function openAtelier(el: HTMLElement, q: URLSearchParams): Promise<void> {
  const n = (k: string, d: number) => Number(q.get(k) ?? d);
  const o = { seed: n("seed", 7), night: n("night", 0), players: n("players", 3) };
  // `moment=caught` : cherche la première fois que cela m'arrive, puis revient un peu avant.
  const moment = q.get("moment");
  if (moment) {
    const scout = openStill(el, o);
    let when = n("t", 0);
    scout.step(when * 1000, false);
    const world = scout.host as unknown as { events: { e: string; h: number; n: number }[] };
    search: for (; when < 280; when += 0.05) {
      scout.step(50, false);
      const c = scout.host.world.crabs[0]!;
      for (const e of world.events) if (e.e === moment && (e.n === 0 || e.h === 0 || Math.hypot((scout.host.world.humans[e.h]?.x ?? 99) - c.x, (scout.host.world.humans[e.h]?.y ?? 99) - c.y) < 5)) break search;
    }
    scout.stage.destroy();
    q.set("t", String(Math.max(0, when - n("before", 2.5))));
  }
  const s = openStill(el, o);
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
