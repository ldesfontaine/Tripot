import { describe, expect, it } from "vitest";
import { Btn } from "../../binary.js";
import { ARENAS, ARENA_IDS, BLAST } from "./arenas.js";
import { CRACK, FADING, GONE, cloudAt, envAt } from "./hazards.js";
import { Proj } from "./items.js";
import { BrClient, BrHost, TICK_MS } from "./net.js";
import { robotKeys } from "./robot.js";
import { Act, createWorld, stepWorld, type World } from "./sim.js";

function world(arena: string, n = 2): World {
  const w = createWorld(Array.from({ length: n }, (_, k) => ({ id: `p${k}`, name: `P${k}`, color: k })), { mode: "ffa", lives: 9, roundSec: 600, items: false, events: "aucun", arena }, 42);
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

  it("aucun lieu n'a de côté favorisé : tous sont symétriques", () => {
    for (const id of ARENA_IDS) {
      const a = ARENAS[id]!;
      const key = (x: number, y: number, w: number) => `${Math.round(x)},${y},${w}`;
      const all = new Set(a.solids.map((s) => key(s.x, s.y, s.w)));
      for (const s of a.solids) if (!s.drag) expect(all.has(key(1600 - s.x - s.w, s.y, s.w)), `${id} ${s.x}`).toBe(true);
      for (const p of a.spawns) expect(a.spawns.some((q) => Math.abs(q.x - (1600 - p.x)) <= 1 && q.y === p.y), `${id} départ ${p.x}`).toBe(true);
    }
  });

  it("chacun a son élément physique", () => {
    for (const id of ARENA_IDS) {
      const a = ARENAS[id]!;
      expect(!!(a.movers || a.wheel || a.clouds || a.fragile || a.loose || a.doors), id).toBe(true);
    }
  });
});

describe("lieux : règles propres", () => {
  it("Le Train : le ballast blesse et renvoie en l'air, vers l'arrière", () => {
    const w = world("train");
    const f = w.fighters[0]!;
    Object.assign(f, { x: 600, y: 800, vy: 300, ground: false, dmg: 0 });
    put(w, 1, 1300, 580);
    for (let k = 0; k < 30 && f.act !== Act.Stun; k++) run(w, 1);
    expect(f.act).toBe(Act.Stun);
    expect(f.dmg).toBe(11);
    expect(f.vy).toBeLessThan(-300);
    expect(f.vx).toBeLessThan(-300);
  });

  it("Les Pistes : on glisse bien plus loin que sur du bois, et le télésiège emporte", () => {
    const stop = (arena: string, x: number, y: number) => {
      const w = world(arena);
      put(w, 0, x, y);
      put(w, 1, 1250, arena === "pistes" ? 610 : 700);
      run(w, 25, Btn.Right);
      const from = w.fighters[0]!.x;
      run(w, 40);
      return w.fighters[0]!.x - from;
    };
    expect(stop("pistes", 590, 710)).toBeGreaterThan(stop("usine", 640, 700) * 2);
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
    put(w, 0, 130, 700);
    run(w, 14, Btn.Left);
    expect(f.x).toBeGreaterThan(1300);
    expect(f.vx).toBeLessThan(-400);
    w.projectiles.push({ id: 99, kind: Proj.Fleche, item: 1, owner: 0, x: 1500, y: 640, vx: 1500, vy: 0, life: 100, power: 1, hits: 0, on: -1 });
    run(w, 6);
    expect(w.projectiles[0]!.x).toBeLessThan(400);
    // Au-dessus de la porte, le mur arrête toujours.
    Object.assign(f, { x: 130, y: 440, vx: -600, vy: 0, ground: false });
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

  it("Les Toits, Le Volcan : une dalle se fissure sous les pas, cède, puis revient", () => {
    for (const id of ["toits", "volcan"]) {
      const a = ARENAS[id]!;
      const w = world(id);
      const i = a.fragile![0]!;
      const s = a.solids[i]!;
      const here = () => envAt(a, null, w.tick, w.wheel, w.cracks).solids[i]!.y === s.y;
      put(w, 1, a.spawns[1]!.x, a.spawns[1]!.y);
      put(w, 0, s.x + s.w / 2, s.y);
      run(w, 2);
      expect(w.cracks[0]).toBeGreaterThan(0);
      run(w, CRACK - 6);
      expect(here(), id).toBe(true);
      run(w, 10);
      expect(here(), id).toBe(false);
      put(w, 0, a.spawns[0]!.x, a.spawns[0]!.y);
      run(w, GONE);
      expect(here(), id).toBe(true);
    }
  });

  it("L'Usine, La Cave : une caisse ou un tonneau frappé part et assomme", () => {
    for (const id of ["usine", "cave"]) {
      const w = world(id);
      const o = w.items[0]!;
      const floor = ARENAS[id]!.spawns[0]!.y;
      Object.assign(o, { x: 460, y: floor - 24, vx: 0, vy: 0, rest: 20 });
      put(w, 0, 420, floor);
      Object.assign(w.fighters[0]!, { face: 1 });
      put(w, 1, 620, floor);
      let hit = 0;
      for (let k = 0; k < 50; k++) hit += stepWorld(w, [k < 3 ? Btn.Attack : 0, 0]).filter((e) => e.e === "hit" && e.v === 1 && e.a === 0).length;
      expect(hit, id).toBe(1);
      expect(w.items.includes(o), id).toBe(true);
    }
  });

  it("Le Cirque : la toile renvoie en l'air au lieu de laisser tomber", () => {
    const w = world("cirque");
    const f = w.fighters[0]!;
    Object.assign(f, { x: 250, y: 600, vy: 400, vx: 0, ground: false, jumps: 0 });
    let low = 0;
    for (let k = 0; k < 40; k++) (run(w, 1), (low = Math.max(low, f.y)));
    expect(low).toBeLessThanOrEqual(780);
    expect(f.jumps).toBe(1);
  });

  it("La Grande Roue : une nacelle emporte qui est dessus", () => {
    const w = world("roue");
    const f = w.fighters[0]!;
    const top = envAt(ARENAS.roue!, null, w.tick, w.wheel).solids.slice(3).reduce((a, b) => (b.y < a.y ? b : a));
    put(w, 0, top.x + top.w / 2, top.y);
    const x = f.x;
    run(w, 60);
    expect(f.ground).toBe(true);
    expect(Math.abs(f.x - x)).toBeGreaterThan(30);
  });
});

describe("lieux : rien n'y bloque", () => {
  /** Un robot seul doit pouvoir rejoindre n'importe quel appui fixe depuis n'importe quel autre. */
  it.each(ARENA_IDS)("%s : on va de partout à partout", (id) => {
    const a = ARENAS[id]!;
    const spots = a.solids.filter((s, k) => !s.drag && !s.bounce && s.h < 200 && !a.fragile?.includes(k)).flatMap((s) => (s.w > 300 ? [s.x + 60, s.x + s.w - 60] : [s.x + s.w / 2]).map((x) => ({ x, y: s.y })));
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
          const view = { arena: id, tick: w.tick, solids: envAt(a, null, w.tick, w.wheel, w.cracks).solids, hazard: null, fighters: w.fighters, items: [], friends: () => false };
          keys = robotKeys(view, 0, keys, { random, greed: 0, caution: 1 });
          stepWorld(w, [keys, 0]);
          f.dmg = 0;
          ok = Math.abs(f.x - to.x) < 90 && Math.abs(f.y - to.y) < 70;
        }
        expect(ok, `${id} : de ${from.x},${from.y} à ${to.x},${to.y}, bloqué en ${Math.round(f.x)},${Math.round(f.y)}`).toBe(true);
      }
  });

  it("personne ne sort des limites sans être compté KO", () => {
    for (const id of ARENA_IDS) {
      const w = world(id);
      Object.assign(w.fighters[0]!, { x: BLAST.left + 5, y: 0, vx: -3000, ground: false });
      run(w, 3);
      expect(w.fighters[0]!.lives, id).toBe(8);
    }
  });
});

describe("lieux : à travers le réseau", () => {
  it.each(ARENA_IDS)("%s : le client prédit comme le serveur", (id) => {
    const players = [{ id: "a", name: "a", color: 0 }, { id: "b", name: "b", color: 1 }];
    const host = new BrHost(players, { mode: "ffa", lives: 9, roundSec: 600, items: false, events: "aucun", arena: id }, 5);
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
