import { describe, expect, it } from "vitest";
import { Btn } from "../../binary.js";
import { ARENAS, ARENA_IDS, BLAST } from "./arenas.js";
import { FADING, FLASH, Hz, LUSTRE, WARN, ballAt, bridges, cloudAt, dangersAt, envAt, geese, hazardsOf, lustreAt, strikes, type Hazard } from "./hazards.js";
import { Proj } from "./items.js";
import { BrClient, BrHost, TICK_MS } from "./net.js";
import { robotKeys } from "./robot.js";
import { Act, BODY_H, createWorld, stepWorld, type World } from "./sim.js";

const LIEUX = ["train", "pistes", "chantier", "hotel", "nuages"];

function world(arena: string, n = 2): World {
  const w = createWorld(Array.from({ length: n }, (_, k) => ({ id: `p${k}`, name: `P${k}`, color: k })), { mode: "ffa", lives: 9, roundSec: 600, items: false, events: false, arena }, 42);
  for (let k = 0; k < 70; k++) stepWorld(w, []);
  for (const f of w.fighters) f.inv = 0;
  return w;
}
const put = (w: World, k: number, x: number, y: number) => Object.assign(w.fighters[k]!, { x, y, vx: 0, vy: 0, ground: true, act: Act.Free, actT: 0 });
const run = (w: World, n: number, a = 0, b = 0) => {
  for (let k = 0; k < n; k++) stepWorld(w, [a, b]);
};

describe("lieux : formes", () => {
  it("chaque place de départ et chaque objet a un sol sous lui", () => {
    for (const id of ARENA_IDS) {
      const a = ARENAS[id]!;
      expect(a.spawns.length, id).toBeGreaterThanOrEqual(4);
      for (const p of a.spawns) expect(a.solids.some((s) => !s.drag && !s.bounce && p.x >= s.x && p.x <= s.x + s.w && s.y === p.y), `${id} ${p.x}`).toBe(true);
      for (const p of a.itemSpawns) expect(a.solids.some((s) => !s.drag && p.x >= s.x && p.x <= s.x + s.w && s.y >= p.y), `${id} objet ${p.x}`).toBe(true);
    }
  });

  it("les cinq lieux récents se jouent sans côté favorisé : ils sont symétriques", () => {
    for (const id of LIEUX) {
      const a = ARENAS[id]!;
      const key = (x: number, y: number, w: number) => `${Math.round(x)},${y},${w}`;
      const all = new Set(a.solids.map((s) => key(s.x, s.y, s.w)));
      for (const s of a.solids) if (!s.drag) expect(all.has(key(1600 - s.x - s.w, s.y, s.w)), `${id} ${s.x}`).toBe(true);
    }
  });

  it("chacun a deux événements à lui", () => {
    for (const id of LIEUX) expect(hazardsOf(id), id).toHaveLength(2);
  });
});

describe("lieux : règles propres", () => {
  it("Le Train : le ballast blesse et renvoie en l'air, vers l'arrière", () => {
    const w = world("train");
    const f = w.fighters[0]!;
    Object.assign(f, { x: 600, y: 780, vy: 300, ground: false, dmg: 0 });
    put(w, 1, 1300, 560);
    for (let k = 0; k < 30 && f.act !== Act.Stun; k++) run(w, 1);
    expect(f.act).toBe(Act.Stun);
    expect(f.dmg).toBe(7);
    expect(f.vy).toBeLessThan(-300);
    expect(f.vx).toBeLessThan(-300);
  });

  it("Les Pistes : on glisse bien plus loin que sur du bois, et le télésiège emporte", () => {
    const stop = (arena: string, x: number, y: number) => {
      const w = world(arena);
      put(w, 0, x, y);
      put(w, 1, 1250, arena === "pistes" ? 630 : 690);
      run(w, 25, Btn.Right);
      const from = w.fighters[0]!.x;
      run(w, 40);
      return w.fighters[0]!.x - from;
    };
    expect(stop("pistes", 590, 720)).toBeGreaterThan(stop("toits", 640, 690) * 2);
    const w = world("pistes");
    const seat = () => envAt(ARENAS.pistes!, null, w.tick, w.wheel).solids.find((s) => s.dx && s.x > 100 && s.x < 1200)!;
    const s = seat();
    put(w, 0, s.x + 60, s.y);
    const x = w.fighters[0]!.x;
    run(w, 30);
    expect(w.fighters[0]!.ground).toBe(true);
    expect(w.fighters[0]!.x - x).toBeGreaterThan(40);
  });

  it("Le Chantier : la poutrelle suspendue porte sans secouer, d'un bout à l'autre de sa course", () => {
    const w = world("chantier");
    const beam = () => envAt(ARENAS.chantier!, null, w.tick, w.wheel).solids[3]!;
    put(w, 0, beam().x + 120, beam().y);
    for (let k = 0; k < 420; k++) {
      stepWorld(w, [0, 0]);
      expect(w.fighters[0]!.ground, `tick ${k}`).toBe(true);
    }
  });

  it("L'Hôtel : sortir par une porte fait entrer par l'autre, joueurs et tirs, avec le même élan", () => {
    const w = world("hotel");
    const f = w.fighters[0]!;
    put(w, 0, 130, 720);
    run(w, 14, Btn.Left);
    expect(f.x).toBeGreaterThan(1300);
    expect(f.vx).toBeLessThan(-400);
    w.projectiles.push({ id: 99, kind: Proj.Fleche, item: 1, owner: 0, x: 1500, y: 640, vx: 1500, vy: 0, life: 100, power: 1 });
    run(w, 6);
    expect(w.projectiles[0]!.x).toBeLessThan(400);
    // Au-dessus de la porte, le mur arrête toujours.
    Object.assign(f, { x: 130, y: 460, vx: -600, vy: 0, ground: false });
    run(w, 6, Btn.Left);
    expect(f.x).toBeGreaterThan(100);
  });

  it("Les Nuages : un nuage prévient avant de céder, et finit toujours par revenir", () => {
    for (const c of ARENAS.nuages!.clouds!) {
      let warned = 0;
      let gone = 0;
      for (let t = 0; t < c.period; t++) {
        const k = cloudAt(c, t);
        if (k <= 0) gone++;
        else if ((((t + c.offset) % c.period) + c.period) % c.period > c.on - FADING) warned++;
        expect(envAt(ARENAS.nuages!, null, t, t).solids.some((s) => s.x === c.x && s.y === c.y)).toBe(k > 0);
      }
      expect(warned).toBeGreaterThanOrEqual(FADING - 1);
      expect(gone).toBe(c.period - c.on);
    }
  });
});

describe("lieux : événements", () => {
  const at = (kind: number, roll = 1): Hazard => ({ kind, from: 0, roll });

  it("pont bas : il fauche les toits, épargne le wagon plat et les galeries", () => {
    const hz = at(Hz.Pont);
    const body = (y: number) => ({ top: y - BODY_H, bottom: y });
    for (let t = WARN; t < WARN + 336; t++)
      for (const d of dangersAt(ARENAS.train!, hz, t)) {
        const hits = (y: number) => body(y).bottom > d.y && body(y).top < d.y + d.h;
        expect(hits(560)).toBe(true);
        expect(hits(650)).toBe(false);
        expect(hits(410)).toBe(false);
      }
    expect(bridges(hz, WARN)[0]!).toBeGreaterThan(1600);
    expect(bridges(hz, WARN + 335)[2]!).toBeLessThan(0);
  });

  it("le lustre tombe au sol puis remonte à sa place, sans jamais sauter", () => {
    const hz = at(Hz.Lustre);
    let last = LUSTRE.y as number;
    let low = 0;
    for (let t = 0; t < WARN + 270; t++) {
      const { y } = lustreAt(hz, t);
      expect(Math.abs(y - last)).toBeLessThan(32);
      low = Math.max(low, y);
      last = y;
    }
    expect(low).toBe(LUSTRE.floor);
    expect(last).toBeCloseTo(LUSTRE.y, -1);
  });

  it("la boule de démolition passe trois fois au milieu et peut retoucher à chaque passage", () => {
    for (const roll of [1, 2]) {
      const hz = at(Hz.Demolition, roll);
      let crossings = 0;
      const ids = new Set<number>();
      for (let t = WARN; t < WARN + 330; t++) {
        if ((ballAt(hz, t).x - 800) * (ballAt(hz, t + 1).x - 800) < 0) crossings++;
        for (const d of dangersAt(ARENAS.chantier!, hz, t)) ids.add(d.id);
      }
      expect(crossings).toBe(3);
      expect(ids.size).toBe(3);
    }
  });

  it("l'orage frappe trois nuages différents, chacun annoncé ; les oies traversent tout l'écran", () => {
    for (let roll = 0; roll < 400; roll += 7) {
      const s = strikes(ARENAS.nuages!, at(Hz.Orage, roll));
      expect(new Set(s.map((x) => x.cloud)).size).toBe(s.length);
      expect(s.length).toBeGreaterThanOrEqual(2);
      // La foudre vise un nuage présent, de l'annonce à l'éclair.
      for (const x of s) for (const t of [x.at - 75, x.at]) expect(cloudAt(ARENAS.nuages!.clouds![x.cloud]!, at(Hz.Orage, roll).from + t)).toBeGreaterThan(0);
      expect(Math.max(...s.map((x) => x.at)) + FLASH).toBeLessThan(WARN + 260);
      expect(geese(at(Hz.Oies, roll), WARN).every((o) => o.x < 0 || o.x > 1600)).toBe(true);
      const end = geese(at(Hz.Oies, roll), WARN + 299);
      expect(end.every((o) => (roll & 1 ? o.x > 1600 : o.x < 0))).toBe(true);
    }
  });

  it("le béton ralentit et raccourcit les sauts, le verglas gagne même le bois", () => {
    const w = world("chantier");
    put(w, 0, 600, 710);
    put(w, 1, 1420, 620);
    run(w, 20, Btn.Right);
    const dry = w.fighters[0]!.vx;
    const mud = world("chantier");
    mud.settings.events = true;
    mud.hazard = { kind: Hz.Beton, from: mud.tick - WARN, roll: 1 };
    put(mud, 0, 600, 710);
    put(mud, 1, 1420, 620);
    run(mud, 20, Btn.Right);
    expect(mud.fighters[0]!.vx).toBeLessThan(dry * 0.6);
    expect(envAt(ARENAS.pistes!, at(Hz.Verglas), WARN + 5, 0).ice).toBe("partout");
  });
});

describe("lieux : rien n'y bloque", () => {
  /** Un robot seul doit pouvoir rejoindre n'importe quel appui fixe depuis n'importe quel autre. */
  it.each(LIEUX)("%s : on va de partout à partout", (id) => {
    const a = ARENAS[id]!;
    const spots = a.solids.filter((s) => !s.drag && s.y > 0).flatMap((s) => (s.w > 300 ? [s.x + 60, s.x + s.w - 60] : [s.x + s.w / 2]).map((x) => ({ x, y: s.y })));
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const from of spots)
      for (const to of spots) {
        if (from === to) continue;
        const w = world(id);
        put(w, 0, from.x, from.y);
        const f = w.fighters[0]!;
        let keys = 0;
        let ok = false;
        // Une minute de jeu ; tomber et réapparaître compte comme un chemin, rester coincé non.
        for (let t = 0; t < 3600 && !ok; t++) {
          put(w, 1, to.x, to.y);
          // Protégé : le robot vient à lui sans s'arrêter pour frapper.
          w.fighters[1]!.inv = 9;
          const view = { arena: id, tick: w.tick, solids: envAt(a, null, w.tick, w.wheel).solids, hazard: null, fighters: w.fighters, items: [], friends: () => false };
          keys = robotKeys(view, 0, keys, { random, greed: 0, caution: 1 });
          stepWorld(w, [keys, 0]);
          f.dmg = 0;
          ok = Math.abs(f.x - to.x) < 90 && Math.abs(f.y - to.y) < 70;
        }
        expect(ok, `${id} : de ${from.x},${from.y} à ${to.x},${to.y}, bloqué en ${Math.round(f.x)},${Math.round(f.y)}`).toBe(true);
      }
  });

  it("personne ne sort des limites sans être compté KO", () => {
    for (const id of LIEUX) {
      const w = world(id);
      Object.assign(w.fighters[0]!, { x: BLAST.left + 5, y: 0, vx: -3000, ground: false });
      run(w, 3);
      expect(w.fighters[0]!.lives, id).toBe(8);
    }
  });
});

describe("lieux : à travers le réseau", () => {
  it.each(LIEUX)("%s : le client prédit comme le serveur", (id) => {
    const players = [{ id: "a", name: "a", color: 0 }, { id: "b", name: "b", color: 1 }];
    const host = new BrHost(players, { mode: "ffa", lives: 9, roundSec: 600, items: false, events: false, arena: id }, 5);
    const c = new BrClient(0, id);
    let now = 0;
    let seed = 3;
    let keys = 0;
    const errors: number[] = [];
    const queue: { at: number; run: () => void }[] = [];
    for (let k = 0; k < 1000; k++) {
      now += TICK_MS;
      while (queue[0] && queue[0].at <= now) queue.shift()!.run();
      if (k % 17 === 0) keys = (seed = (seed * 16807) % 2147483647) & (Btn.Left | Btn.Right | Btn.Jump | Btn.Down);
      const packet = c.tickInput(keys, now);
      queue.push({ at: now + 75, run: () => host.input("a", packet) });
      host.step();
      if (host.hasFreshSnapshot) {
        const bytes = host.snapshotFor("a")!;
        queue.push({ at: now + 75, run: () => { c.onSnapshot(bytes, now); if (k > 120 && c.local?.act !== Act.Dead) errors.push(c.corrections.at(-1) ?? 0); } });
      }
      queue.sort((x, y) => x.at - y.at);
    }
    errors.sort((x, y) => x - y);
    expect(errors[Math.floor(errors.length * 0.95)], id).toBeLessThan(2);
  }, 60_000);
});
