import { GATES_W, PER } from "./table.js";
import { past } from "./outside.js";
import { describe, expect, it } from "vitest";
import { Key, St, TALL, Team, newBody, stepBody, toTurn, type Body, type Env, type Input } from "./body.js";
import { Cls } from "./classes.js";
import { Gate, leafOf, type GateDef } from "./gates.js";
import { LIT } from "./light.js";
import { MAP_IDS, dress, fieldOf, loadMap, type MapDef } from "./maps.js";
import type { MapId } from "./props.js";
import { Rng } from "./rng.js";
import { FALL, OUTAGE, OwnAct, Phase, WARM_UP, createWorld, playInput, record, startRound, stepWorld, type World } from "./sim.js";
import type { Ladder, Space, Thing } from "./space.js";

/*
 * Chaque passage de chaque lieu, traversé pour de vrai : le corps du jeu, ses collisions, le décor et les objets semés. Ouvrir une grille et trouver un
 * mur de caisses, ou une trappe sur le vide : c'est ce que ces essais refusent. À part des autres : ceux-là retirent des volumes à la carte partagée.
 */

/** Le semis change à chaque manche : assez de tirages pour qu'un objet mal posé se montre. */
const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
/** `?? []` : l'essai se rejoue tel quel sur une version d'avant les échelles, où il doit échouer. */
const laddersOf = (def: MapDef): MapDef["ladders"] => def.ladders ?? [];
const PLACES = MAP_IDS.flatMap((id) => [true, false].map((small) => [id, small] as const));
/** Où l'on débouche : le corps entier hors du mur, et de quoi se relever. */
const OUT = 1.05;
/** Dans une gaine d'un mètre, on y est tout entier plus tôt : il faut tourner. Ses trajets complets sont essayés plus bas. */
const IN_DUCT = 0.7;
const inDuct = (def: MapDef, x: number, y: number): boolean => def.solids.some((s) => s.look === "gaine" && s.z0 > 1 && Math.abs(x - s.x) < s.hw && Math.abs(y - s.y) < s.hd);
/** Du plus haut rebord qu'on grimpe à la main (m) : au-delà, il faut une échelle. */
const CLIMB = 2.2;

const envOf = (def: MapDef, space: Space, things: Thing[], team: number): Env =>
  ({ space, things, team, bag: false, jobs: [], gates: def.gates, gateSt: def.gates.map(() => Gate.Open), ladders: laddersOf(def), frozen: false, peace: false, emit: () => {} });
/** Marche tout droit dans cette direction, touches tenues ; rend le temps mis, ou -1. */
function walk(b: Body, env: Env, dir: number, keys: number, done: (b: Body) => boolean, ticks = 420): { t: number; fall: number } {
  let fall = 0;
  for (let t = 1; t <= ticks; t++) {
    stepBody(b, { b: Key.Move | keys, dir: Math.round((dir / (2 * Math.PI)) * 256) & 255, yaw: 0, pitch: 0 }, env);
    fall = Math.min(fall, b.vz);
    if (done(b)) return { t, fall };
  }
  return { t: -1, fall };
}
const KEYS: Record<GateDef["kind"], number> = { grille: Key.Duck, porte: 0, volet: Key.Jump, fenetre: Key.Jump, trappe: 0, treuil: 0, entree: 0 };

describe("les portes, grilles, volets et fenêtres", () => {
  it.each(PLACES)("%s, petite zone %s : ouverts, on les traverse tout droit, dans les deux sens, quel que soit le semis", (id: MapId, small) => {
    const { def, space } = loadMap(id, small);
    const stuck = new Map<string, string>();
    for (const seed of SEEDS) {
      const env = envOf(def, space, dress(id, small, new Rng(seed)), Team.Thief);
      // Une trappe se passe par son échelle : essayée plus bas.
      for (const g of def.gates.filter((q) => q.kind !== "trappe" && q.kind !== "treuil"))
        for (const way of [1, -1]) {
          const [nx, ny] = g.along === "x" ? [0, way] : [way, 0];
          const [back, out] = [-1, 1].map((k) => (inDuct(def, g.x + nx * k * 0.6, g.y + ny * k * 0.6) ? IN_DUCT : OUT)) as [number, number];
          const [x, y] = [g.x - nx * back, g.y - ny * back];
          const b = Object.assign(newBody(Cls.Ombre), { x, y, z: space.groundAt(x, y, g.z0 + 0.1, 0.3), face: Math.atan2(ny, nx) });
          const { t } = walk(b, env, Math.atan2(ny, nx), KEYS[g.kind], (p) => (p.x - g.x) * nx + (p.y - g.y) * ny >= out);
          const key = `${g.kind} ${g.x} ; ${g.y}, vers ${way > 0 ? "+" : "-"}${g.along === "x" ? "y" : "x"}`;
          // Une entrée ne se passe que vers le dedans.
          if (g.kind === "entree" && past(g, g.x + nx, g.y + ny) < 0) {
            if (t >= 0) stuck.set(key, `${key} : on est ressorti, semis ${seed}`);
            continue;
          }
          if (t < 0 && !stuck.has(key)) stuck.set(key, `${key} : arrêté en ${b.x.toFixed(2)} ; ${b.y.toFixed(2)}, semis ${seed}`);
        }
    }
    expect([...stuck.values()]).toEqual([]);
  }, 60_000);

  it("le tunnel du métro se suit de la voie aux guichets, et retour", () => {
    for (const small of [true, false]) {
      const { def, space } = loadMap("metro", small);
      const env = envOf(def, space, dress("metro", small, new Rng(3)), Team.Thief);
      const up = Object.assign(newBody(Cls.Ombre), { x: 22.25, y: 15, z: 0 });
      expect(walk(up, env, -Math.PI / 2, Key.Duck, (b) => b.y < 1 && b.z > 1, 900).t, "vers les guichets").toBeGreaterThan(0);
      const down = Object.assign(newBody(Cls.Ombre), { x: 22.25, y: 0.95, z: 1.1 });
      expect(walk(down, env, Math.PI / 2, Key.Duck, (b) => b.y > 14.6, 900).t, "vers la voie").toBeGreaterThan(0);
    }
  });
});

/** Trous d'un plancher haut, retrouvés à la main : un point vide, le même étage sur ses quatre côtés, et une chute qu'on ne remonte pas. */
function holesOf(def: MapDef, space: Space): { x: number; y: number; z: number }[] {
  const floors = def.solids.filter((s) => !s.ramp && !s.clear && !s.soft && s.look === "dalle" && s.z1 > CLIMB);
  const on = (x: number, y: number, z: number): boolean => floors.some((s) => Math.abs(s.z1 - z) < 0.05 && Math.abs(x - s.x) <= s.hw && Math.abs(y - s.y) <= s.hd);
  const out: { x: number; y: number; z: number }[] = [];
  for (const z of new Set(floors.map((s) => s.z1)))
    for (let x = 0.5; x < def.w; x += 0.3)
      for (let y = 0.5; y < def.d; y += 0.3) {
        if (on(x, y, z) || space.groundAt(x, y, z, 0.05) > z - CLIMB) continue;
        const near = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).every(([dx, dy]) => [0.3, 0.6, 0.9, 1.2].some((d) => on(x + dx * d, y + dy * d, z)));
        if (near && !out.some((h) => Math.abs(h.z - z) < 0.1 && Math.hypot(h.x - x, h.y - y) < 2)) out.push({ x, y, z });
      }
  return out;
}

describe("les trappes et les puits", () => {
  it.each(PLACES)("%s, petite zone %s : un trou dans un plancher a toujours son échelle", (id: MapId, small) => {
    const { def, space } = loadMap(id, small);
    const bare = holesOf(def, space).filter((h) => !laddersOf(def).some((l) => Math.hypot(l.x - h.x, l.y - h.y) < 1.2 && Math.abs(l.z1 - h.z) < 0.1));
    expect(bare.map((h) => `trou sans échelle en ${h.x.toFixed(1)} ; ${h.y.toFixed(1)}, à ${h.z} m`)).toEqual([]);
  });
  it("la recherche des trous en trouve bien : trois toits percés dans la rue, deux puits et une trappe au casino", () => {
    const count = (id: MapId): number => holesOf(loadMap(id, false).def, loadMap(id, false).space).length;
    expect([count("rue"), count("casino")]).toEqual([3, 3]);
  });
  it.each(PLACES)("%s, petite zone %s : chaque échelle se monte et se descend, voleur ou vigile, sans jamais tomber", (id: MapId, small) => {
    const { def, space } = loadMap(id, small);
    const wrong: string[] = [];
    for (const seed of SEEDS.slice(0, 5))
      for (const team of [Team.Thief, Team.Guard]) {
        const env = envOf(def, space, dress(id, small, new Rng(seed)), team);
        for (const l of laddersOf(def)) {
          const [c, q] = [Math.cos(l.dir), Math.sin(l.dir)];
          const along = (b: Body): number => (b.x - l.x) * c + (b.y - l.y) * q;
          const where = `échelle ${l.x.toFixed(1)} ; ${l.y.toFixed(1)}, camp ${team}, semis ${seed}`;
          // Une trappe de visite n'a qu'un mètre de fond, dans un trou d'un mètre vingt.
          const [back, off] = l.z1 < CLIMB ? [0.4, -0.4] : [1, -0.6];
          const b = Object.assign(newBody(team === Team.Guard ? Cls.Tireur : Cls.Ombre), { x: l.x - c * back, y: l.y - q * back, z: l.z0 });
          const up = walk(b, env, l.dir, 0, (p) => p.z > l.z1 - 0.05 && p.ground === 1 && along(p) > 0.75);
          if (up.t < 0) wrong.push(`${where} : on n'arrive pas en haut, arrêté à ${b.z.toFixed(2)} m`);
          const down = Object.assign(newBody(team === Team.Guard ? Cls.Tireur : Cls.Ombre), { x: l.x + c * 1.2, y: l.y + q * 1.2, z: l.z1 });
          const r = walk(down, env, l.dir + Math.PI, 0, (p) => p.z < l.z0 + 0.05 && p.ground === 1 && along(p) < off);
          if (r.t < 0) wrong.push(`${where} : on n'arrive pas en bas, arrêté à ${down.z.toFixed(2)} m`);
          // Descendre barreau par barreau, pas en chute : 2,8 m/s au plus.
          else if (r.fall < -3.2) wrong.push(`${where} : on tombe, à ${(-r.fall).toFixed(1)} m/s`);
        }
      }
    expect(wrong).toEqual([]);
  });
  it("sauter en longeant une échelle n'y accroche pas", () => {
    const { def, space } = loadMap("casino", false);
    const env = envOf(def, space, [], Team.Thief);
    const l = def.ladders[0]!;
    const b = Object.assign(newBody(Cls.Ombre), { x: l.x - Math.cos(l.dir) * 0.2, y: l.y - 2, z: 0 });
    // Vers le nord, en travers de l'échelle ; un saut juste avant elle.
    for (let t = 0; t < 60; t++) stepBody(b, { b: Key.Move | (t > 10 && t < 14 ? Key.Jump : 0), dir: 64, yaw: 0, pitch: 0 }, env);
    expect(b.y).toBeGreaterThan(l.y + 1.5);
  });
  it("sur une échelle, sans rien presser on y reste ; Espace la lâche", () => {
    const { def, space } = loadMap("casino", false);
    const env = envOf(def, space, [], Team.Thief);
    const l = def.ladders[0]!;
    const b = Object.assign(newBody(Cls.Ombre), { x: l.x, y: l.y, z: 1.8 });
    for (let t = 0; t < 60; t++) stepBody(b, { b: 0, dir: 0, yaw: 0, pitch: 0 }, env);
    expect(b.z).toBeCloseTo(1.8, 1);
    for (let t = 0; t < 60; t++) stepBody(b, { b: Key.Jump, dir: 0, yaw: 0, pitch: 0 }, env);
    expect(b.z).toBeLessThan(0.05);
  });
});

/** Une manche où seuls bougent ceux qu'on commande : un vigile, un voleur. `big` : la grande zone, à six, les autres hors jeu. */
function game(id: MapId, big = false): { w: World; traps: { i: number; g: GateDef; l: Ladder }[]; run: (n: number, inputs?: Record<number, Partial<Input>>) => void; put: (slot: number, x: number, y: number, z: number) => void } {
  const w = createWorld((big ? ["g", "v", "a", "b", "c", "d"] : ["g", "v"]).map((n) => ({ id: n, name: n, color: 0 })), { maxPlayers: 6, map: id, rounds: 2, roundSec: 180 }, 5);
  w.actors[1]!.team = Team.Thief;
  for (const a of w.actors.slice(2)) a.gone = true;
  w.phase = Phase.Play;
  w.phaseEnd = 1e9;
  w.eventAt = w.met = 1e9;
  w.things.forEach((t) => (t.k = -1));
  const traps = w.def.gates.flatMap((g, i) => (g.kind === "trappe" ? [{ i, g, l: w.def.ladders.find((q) => Math.hypot(q.x - g.x, q.y - g.y) < 1)! }] : []));
  const run = (n: number, inputs: Record<number, Partial<Input>> = {}): void => {
    for (let t = 0; t < n; t++) {
      for (const a of w.actors) playInput(w, a.slot, { b: 0, dir: 0, yaw: toTurn(0), pitch: 0, ...inputs[a.slot] }, w.tick);
      stepWorld(w);
    }
  };
  const put = (slot: number, x: number, y: number, z: number): void => {
    Object.assign(w.actors[slot]!.body, { x, y, z, vx: 0, vy: 0, vz: 0, st: St.Free, k: -1, t: 0, loot: -1, tapUse: 0, prev: 0, ground: 1 });
    w.actors[slot]!.safe = 0;
    record(w);
  };
  return { w, traps, run, put };
}
/** Hauteur des pieds de qui touche une trappe fermée du haut de son échelle. */
const under = (g: GateDef): number => g.z0 - TALL - 0.05;
const TRAPS = (["rue", "casino", "metro"] as const).flatMap((id) => [false, true].map((big) => [id, big] as const));

describe("la trappe", () => {
  it("chaque trou de plancher a la sienne, fermée au début de la manche", () => {
    // Rue : la verrière seule en petite zone ; le BAR et OCCASION en plus dans la grande. Casino : les mêmes trois. Métro : cinq trappes de visite.
    expect(TRAPS.map(([id, big]) => game(id, big).traps.length)).toEqual([1, 3, 3, 3, 5, 5]);
    for (const [id, big] of TRAPS) for (const { i, l } of game(id, big).traps) expect([game(id, big).w.gates[i], !!l]).toEqual([Gate.Shut, true]);
  });

  // Jusqu'à cinq trappes, quatre-vingts secondes de jeu chacune.
  it.each(TRAPS)("%s, grande zone %s : ouverte, elle reste ouverte ; fermée, elle reste fermée, sans que personne y touche", (id, big) => {
    const { w, traps, run, put } = game(id, big);
    put(0, w.def.guards[0]!.x, w.def.guards[0]!.y, w.def.guards[0]!.z);
    for (const { i, g, l } of traps) {
      put(1, l.x + Math.cos(l.dir) * 1.1, l.y + Math.sin(l.dir) * 1.1, g.z1);
      run(60, { 1: { b: Key.Use } });
      expect(w.gates[i], "ouverte à la main").toBe(Gate.Open);
      run(40 * 60);
      expect(w.gates[i], "quarante secondes après").toBe(Gate.Open);
      run(60, { 1: { b: Key.Use } });
      expect(w.gates[i], "refermée").toBe(Gate.Shut);
      run(40 * 60);
      expect(w.gates[i], "quarante secondes après").toBe(Gate.Shut);
    }
  }, 20_000);

  it.each(["rue", "casino"] as const)("%s : fermée, on marche dessus, on ne monte pas au travers, et l'on ne voit pas de l'autre côté ; ouverte, si", (id) => {
    for (const g of loadMap(id, false).def.gates.filter((q) => q.kind === "trappe")) {
      const { def, space } = loadMap(id, false);
      const l = def.ladders.find((q) => Math.hypot(q.x - g.x, q.y - g.y) < 1)!;
      const env = envOf(def, space, [], Team.Thief);
      const sees = (): boolean => space.sees(g.x, g.y, g.z1 + 1.5, g.x, g.y, 1);
      expect(sees(), "ouverte, on voit au travers").toBe(true);
      space.extra = [leafOf(g)];
      expect(sees(), "fermée, non").toBe(false);
      const over = Object.assign(newBody(Cls.Ombre), { x: l.x + Math.cos(l.dir) * 1.2, y: g.y, z: g.z1 });
      const r = walk(over, env, l.dir + Math.PI, 0, (b) => Math.hypot(b.x - g.x, b.y - g.y) < 0.1);
      expect([r.t > 0, over.z > g.z1 - 0.05], "elle porte").toEqual([true, true]);
      const below = Object.assign(newBody(Cls.Ombre), { x: l.x - Math.cos(l.dir), y: l.y, z: l.z0 });
      walk(below, env, l.dir, 0, () => false, 300);
      expect(below.z, "arrêté dessous").toBeLessThan(g.z0 - TALL);
      expect(below.z, "mais en haut de l'échelle").toBeGreaterThan(g.z0 - TALL - 0.3);
    }
  });

  it.each(TRAPS)("%s, grande zone %s : personne n'est enfermé. D'en haut comme d'en bas, voleur ou vigile, chacun l'ouvre, et passe", (id, big) => {
    for (const slot of [0, 1])
      for (const side of ["dessus", "dessous"])
        for (const k of game(id, big).traps.keys()) {
          const { w, traps, run, put } = game(id, big);
          const { i, g, l } = traps[k]!;
          const [c, q, where] = [Math.cos(l.dir), Math.sin(l.dir), `trappe ${g.x} ; ${g.y}, place ${slot}, ${side}`];
          put(1 - slot, w.def.guards[0]!.x, w.def.guards[0]!.y, w.def.guards[0]!.z);
          // Sous une trappe de visite, on est au fond, accroupi.
          const deep = under(g) < 0;
          if (side === "dessus") put(slot, l.x + c * 1.1, l.y + q * 1.1, g.z1);
          else put(slot, l.x, l.y, Math.max(0, under(g))), (w.actors[slot]!.body.duck = deep ? 1 : 0);
          run(60, { [slot]: { b: Key.Use | (deep && side === "dessous" ? Key.Duck : 0) } });
          expect(w.gates[i], where).toBe(Gate.Open);
          const dir = side === "dessus" ? l.dir + Math.PI : l.dir;
          const there = (): boolean => (side === "dessus" ? w.actors[slot]!.body.z < 0.1 : w.actors[slot]!.body.z > g.z1 - 0.1 && w.actors[slot]!.body.ground === 1);
          // Par petits pas : passé, on s'arrête là, au lieu de continuer jusqu'au bord du toit.
          for (let n = 0; n < 40 && !there(); n++) run(10, { [slot]: { b: Key.Move, dir: Math.round((dir / (2 * Math.PI)) * 256) & 255 } });
          expect(there(), `${where} : passé, à ${w.actors[slot]!.body.z.toFixed(2)} m`).toBe(true);
        }
  });

  it("elle ne se referme pas sur quelqu'un : elle attend qu'il soit passé", () => {
    const { w, traps, run, put } = game("casino");
    const { i, g, l } = traps[0]!;
    w.gates[i] = Gate.Open;
    put(1, l.x + Math.cos(l.dir) * 1.1, l.y, g.z1);
    run(1);
    // Le jeu refait ses volumes au geste suivant ; ici, on les remet d'accord à la main.
    w.space.extra = w.space.extra.filter((s) => s.look !== "trappe" || Math.hypot(s.x - g.x, s.y - g.y) > 0.1);
    put(0, l.x, l.y, 2.6);
    run(120, { 1: { b: Key.Use } });
    expect(w.gates[i], "le vigile est au milieu de l'échelle").toBe(Gate.Open);
    put(0, w.def.guards[0]!.x, w.def.guards[0]!.y, w.def.guards[0]!.z);
    run(60, { 1: { b: Key.Use } });
    expect(w.gates[i], "la voie libre").toBe(Gate.Shut);
  });
});

/** Suit des points l'un après l'autre, en marchant, ou à plat ventre ; rend le premier qu'il n'atteint pas, ou "arrivé". */
function follow(id: MapId, small: boolean, team: number, from: [number, number, number], points: readonly (readonly [x: number, y: number, keys?: number])[]): { at: string; low: number; z: number } {
  const { def, space } = loadMap(id, small);
  const env = envOf(def, space, dress(id, small, new Rng(4)), team);
  const b = Object.assign(newBody(team === Team.Guard ? Cls.Tireur : Cls.Ombre), { x: from[0], y: from[1], z: from[2] });
  let low = from[2];
  for (const [x, y, keys = 0] of points) {
    let left = 900;
    while (Math.hypot(x - b.x, y - b.y) > 0.25 && left-- > 0) {
      stepBody(b, { b: Key.Move | keys, dir: Math.round((Math.atan2(y - b.y, x - b.x) / (2 * Math.PI)) * 256) & 255, yaw: 0, pitch: 0 }, env);
      low = Math.min(low, b.z);
    }
    if (left <= 0) return { at: `arrêté en ${b.x.toFixed(2)} ; ${b.y.toFixed(2)}, vers ${x} ; ${y}`, low, z: b.z };
  }
  return { at: "arrivé", low, z: b.z };
}

describe("la rue, par les toits", () => {
  const ROOF = 3.4;
  it("grande zone : de BIJOUX à OCCASION sans redescendre, par trois planches, voleur ou vigile, aller et retour", () => {
    const way = [[11, 17.85], [15.5, 17.85], [19.5, 15.45], [26.5, 15.45], [32.5, 15.65], [37, 15.9]] as const;
    for (const team of [Team.Thief, Team.Guard]) {
      const go = follow("rue", false, team, [8, 17.85, ROOF], way);
      expect([go.at, go.low > ROOF - 0.1], `camp ${team}, aller`).toEqual(["arrivé", true]);
      const back = follow("rue", false, team, [38, 15.9, ROOF], [...way].reverse());
      expect([back.at, back.low > ROOF - 0.1], `camp ${team}, retour`).toEqual(["arrivé", true]);
    }
  });
  it("petite zone : le chantier ferme le toit du BAR, et l'on ne passe pas à l'est", () => {
    const { def, nav } = loadMap("rue", true);
    const reach = nav.reach(nav.at(def.guards[0]!.x, def.guards[0]!.y, 0));
    const out = nav.nodes.filter((n, i) => reach[i] && n.x > 26.3 && !(n.y > 13.3 && n.y < 23.2 && n.z < 3) && !(n.x < 28.4 && n.y > 23) && !(n.x < 26.6));
    expect(out.map((n) => `${n.x} ; ${n.y} ; ${n.z}`)).toEqual([]);
  });
  it("l'hôtel se traverse : d'une porte sur la rue à la galerie, par la réception", () => {
    for (const team of [Team.Thief, Team.Guard]) expect(follow("rue", true, team, [3, 5.2, 0], [[3, 3], [3.4, 1.2], [8.4, 1.2], [10.2, 1.4], [10.6, 2.65], [14.9, 2.65]]).at).toBe("arrivé");
  });
  it("l'impasse n'a pas d'autre fond que son échelle", () => {
    const { nav } = loadMap("rue", true);
    const p = nav.path(nav.at(1.8, 21.8, 0), nav.at(1.8, 24, 0))!.map((n) => nav.nodes[n]!);
    expect(p.some((n) => n.z > 3)).toBe(true);
  });
});

describe("le métro, par le dessous", () => {
  const D = Key.Duck;
  const UNDER = {
    "sud, derrière la PRESSE": [[22.25, 13, D], [22.25, 3, D], [22.25, 0.95]],
    "sud, sous l'escalier du quai": [[22.25, 13, D], [22.25, 7.75, D], [25.75, 7.75, D], [25.75, 8.9]],
    "sud, derrière le CAFÉ": [[22.25, 13, D], [22.25, 7.75, D], [38.25, 7.75, D], [38.25, 6, D], [38.25, 3.6]],
    "nord, bout ouest du quai": [[22.25, 18, D], [22.25, 22.75, D], [13.25, 22.75, D], [13.25, 23.9]],
    "nord, bout est du quai": [[22.25, 18, D], [22.25, 22.75, D], [40.75, 22.75, D], [40.75, 23.9]],
    "nord, ATELIER": [[22.25, 18, D], [22.25, 22.75, D], [5.25, 22.75, D], [5.25, 31, D], [3.9, 31]],
    "nord, VESTIAIRE": [[22.25, 18, D], [22.25, 22.75, D], [25.75, 22.75, D], [25.75, 31, D], [27, 31]],
  } as const;
  /** En petite zone, le couloir de service et les locaux sont condamnés : la galerie n'y mène plus. */
  const sizes = (name: string): boolean[] => (/ATELIER|VESTIAIRE/.test(name) ? [false] : [true, false]);
  it.each(Object.entries(UNDER))("%s : de la voie à la sortie, dans les deux tailles", (name, way) => {
    for (const small of sizes(name)) {
      const r = follow("metro", small, Team.Thief, [22.25, 15.5, 0.17], way);
      expect([r.at, r.z > 1], small ? "petite" : "grande").toEqual(["arrivé", true]);
    }
  });
  it.each(Object.entries(UNDER))("%s : et retour, de la sortie à la voie", (name, way) => {
    const back = [...way.slice(0, -1).map(([x, y]) => [x, y, D] as const)].reverse();
    const [x, y] = way.at(-1)!;
    const r = follow("metro", sizes(name)[0]!, Team.Thief, [x, y, 1.1], [...back, [22.25, 15.5]]);
    expect([r.at, r.low < 0.05]).toEqual(["arrivé", true]);
  });
  it("de la galerie, on ne touche à aucune vitrine posée au-dessus", () => {
    const { def } = loadMap("metro", true);
    for (const l of def.pool) expect(def.ducts!.every(([x0, y0, x1, y1]) => l.x < x0 - 0.5 || l.x > x1 + 0.5 || l.y < y0 - 0.5 || l.y > y1 + 0.5), l.sign).toBe(true);
  });
});

describe("le casino, par les murs", () => {
  const D = Key.Duck;
  /** Une bouche, un coude, une autre bouche : chaque gaine, d'un bout à l'autre et dans ses deux sens. */
  const WAYS = {
    "salle, vestiaire à l'ouest": [[17.25, 9.2, D], [17.25, 7.35, D], [13.6, 7.35, D]],
    "salle, vestiaire à l'est": [[17.25, 9.2, D], [17.25, 7.35, D], [20, 7.35, D]],
    "bar, entrée à l'ouest": [[36.75, 9.2, D], [36.75, 7.35, D], [34.2, 7.35, D]],
    "bar, entrée à l'est": [[36.75, 9.2, D], [36.75, 7.35, D], [40.2, 7.35, D]],
    "salle, machines au sud": [[13.2, 17.75, D], [11.35, 17.75, D], [11.35, 14.5, D]],
    "salle, machines au nord": [[13.2, 17.75, D], [11.35, 17.75, D], [11.35, 22.6, D]],
    "salle, bar au sud": [[32.8, 17.75, D], [34.65, 17.75, D], [34.65, 14.6, D]],
    "salle, bar au nord": [[32.8, 17.75, D], [34.65, 17.75, D], [34.65, 20.2, D]],
    "machines, réserve": [[1.1, 26.9, D], [1.1, 32.1, D]],
    "machines, couloir": [[1.1, 26.9, D], [1.1, 29.5, D], [2.8, 29.5, D]],
    "bar, livraison": [[44.9, 26.9, D], [44.9, 32.1, D]],
    "bar, couloir": [[44.9, 26.9, D], [44.9, 29.5, D], [43.2, 29.5, D]],
  } as const;
  /** Les gaines des coulisses n'existent qu'en grande zone. */
  it.each(Object.entries(WAYS))("%s", (name, way) => {
    for (const small of /réserve|couloir|livraison/.test(name) ? [false] : [true, false])
      for (const w of [way, [...way].reverse()]) expect(follow("casino", small, Team.Thief, [w[0]![0], w[0]![1], 0], w.slice(1)).at, small ? "petite" : "grande").toBe("arrivé");
  });
  it("la grande salle n'a pas bougé : aucune gaine n'y met un pied", () => {
    const { def } = loadMap("casino", false);
    for (const s of def.solids.filter((q) => q.look === "gaine")) expect(s.x - s.hw >= 34 || s.x + s.hw <= 12 || s.y - s.hd >= 28 || s.y + s.hd <= 8).toBe(true);
  });
});

describe("la taille d'un lieu suit le nombre de joueurs", () => {
  /** Tout ce qu'on atteint d'ici ; un vigile ne rampe pas dans un conduit. */
  const reach = (id: MapId, small: boolean, crawl: boolean): { x: number; y: number; z: number; low: boolean }[] => {
    const { def, nav } = loadMap(id, small);
    const { first, to } = nav as unknown as { first: Int32Array; to: Int32Array };
    const g = def.guards[0]!;
    const seen = new Set([nav.at(g.x, g.y, g.z)]);
    for (const a of seen) for (let e = first[a]!; e < first[a + 1]!; e++) if (crawl || !nav.nodes[to[e]!]!.low) seen.add(to[e]!);
    return [...seen].map((n) => nav.nodes[n]!);
  };
  it.each([["casino", 31.3], ["metro", 25.3]] as const)("%s, petite zone : le fond est condamné, pour tous, et aucune bouche n'y propose un passage", (id, y) => {
    expect(reach(id, true, true).filter((n) => n.y > y && (id === "metro" || n.z < 3))).toEqual([]);
    expect(loadMap(id, true).def.gates.filter((g) => g.kind === "grille" && g.y > y - 3.4)).toEqual([]);
    expect(reach(id, false, true).some((n) => n.y > y + 3), "ouvert en grande").toBe(true);
  });
  it.each(PLACES)("%s, petite zone %s : hors des conduits, un voleur ne va nulle part où un vigile ne peut aller", (id, small) => {
    const guard = new Set(reach(id, small, false).map((n) => `${n.x};${n.y};${n.z}`));
    expect(reach(id, small, true).filter((n) => !n.low && !guard.has(`${n.x};${n.y};${n.z}`)).map((n) => `${n.x} ; ${n.y} ; ${n.z}`)).toEqual([]);
  });
  it("métro : cinq portes de côté, qu'on passe debout dans les deux sens ; celles du couloir, en grande zone", () => {
    const doors: [x: number, y: number, small: boolean[]][] = [[16.8, 6.15, [true, false]], [36.75, 6.15, [true, false]], [15.4, 25.15, [false]], [31.4, 25.15, [false]], [38.8, 25.15, [false]]];
    for (const [x, y, sizes] of doors) for (const small of sizes) for (const team of [Team.Thief, Team.Guard]) for (const side of [-1, 1])
      expect(follow("metro", small, team, [x, y - side * 1.1, 1.1], [[x, y + side * 0.95]]).at, `${x} ; ${y}, ${small ? "petite" : "grande"}, camp ${team}, sens ${side}`).toBe("arrivé");
  });
  it("casino : l'entrée est ouverte sur la grande salle à tous les effectifs", () => {
    for (const small of [true, false]) for (const x of [21, 23, 25]) expect(follow("casino", small, Team.Guard, [x, 6.4, 0], [[x, 9.6]]).at, `${x}`).toBe("arrivé");
  });
});

describe("le lustre du casino", () => {
  const winch = (w: World): GateDef => w.def.gates.find((g) => g.kind === "treuil")!;
  it("lâché du balcon, il tombe une fois : noir au milieu jusqu'à la fin de la manche, et qui est dessous est sonné", () => {
    for (const slot of [0, 1]) {
      const { w, run, put } = game("casino");
      const [g, i] = [winch(w), w.def.gates.indexOf(winch(w))];
      put(slot, g.x, g.y - 0.8, 3.6);
      put(1 - slot, 23, 15.2, 0);
      run(1);
      expect(w.light.lamps[0]).toBe(1);
      run(76, { [slot]: { b: Key.Use } });
      expect([w.gates[i], w.light.lamps[0]], "il lâche").toEqual([Gate.Open, 1]);
      run(FALL + 2);
      expect([w.light.lamps[0], w.actors[1 - slot]!.body.st, w.actors[slot]!.body.st], "il s'écrase").toEqual([0, St.Stun, St.Free]);
      expect(w.events.filter((e) => e.e === "own").map((e) => e.n)).toEqual([OwnAct.Loose, OwnAct.Crash]);
      run(60 * 30, { [slot]: { b: Key.Use } });
      expect([w.gates[i], w.light.lamps[0]], "il ne se remonte pas").toEqual([Gate.Open, 0]);
      startRound(w, 1);
      expect([w.gates[i], w.light.lamps[0]], "à la manche suivante, si").toEqual([Gate.Shut, 1]);
    }
  });
  it("du sol, on n'y touche pas ; et il n'arrête ni les pas ni les regards", () => {
    const { w, run, put } = game("casino");
    const g = winch(w);
    put(1, g.x, g.y - 0.8, 0);
    run(120, { 1: { b: Key.Use } });
    expect(w.gates[w.def.gates.indexOf(g)]).toBe(Gate.Shut);
    expect(w.space.extra.some((s) => s.look === "treuil")).toBe(false);
  });
});

describe("l'enseigne de la rue", () => {
  const aim = (w: World, x: number, y: number): Partial<Input> => {
    const o = w.def.own!;
    return { yaw: toTurn(Math.atan2(o.y - y, o.x - x)), pitch: toTurn(Math.atan2(o.z - 1.55 - w.actors[1]!.body.z, Math.hypot(o.x - x, o.y - y))) };
  };
  it("un jeton l'éteint vingt-cinq secondes, elle prévient, puis revient seule ; tout le monde le sait", () => {
    const { w, run, put } = game("rue");
    const [lamp] = w.def.own!.lamps as [number];
    put(0, 3, 9, 0);
    put(1, 23.2, 10.4, 0);
    run(1);
    expect(w.light.lamps[lamp]).toBe(1);
    w.events.length = 0;
    run(2, { 1: { ...aim(w, 23.2, 10.4), b: Key.Drop } });
    expect(w.light.lamps[lamp], "éteinte").toBe(0);
    expect(w.events.filter((e) => e.e === "own").map((e) => [e.n, e.to])).toEqual([[0, 0]]);
    run(OUTAGE - WARM_UP - 10);
    expect([w.light.lamps[lamp], w.events.some((e) => e.e === "own" && e.n === 1)], "encore noire").toEqual([0, false]);
    run(20);
    expect([w.light.lamps[lamp], w.events.some((e) => e.e === "own" && e.n === 1)], "elle grésille").toEqual([0, true]);
    run(WARM_UP);
    expect(w.light.lamps[lamp], "revenue").toBe(1);
  });
  it("à côté, de trop loin, ou un mur entre les deux : rien", () => {
    for (const [x, y, off] of [[23.2, 10.4, 0.9], [44, 8, 0], [18.6, 15, 9]] as const) {
      const { w, run, put } = game("rue");
      put(0, 3, 9, 0);
      put(1, x, y, 0);
      const i = aim(w, x, y);
      run(2, { 1: { ...i, yaw: (i.yaw! + toTurn(off)) & 4095, b: Key.Drop } });
      expect(w.light.lamps[w.def.own!.lamps[0]!], `${x} ; ${y}`).toBe(1);
    }
  });
  it("elle éclaire les deux bouts de la planche ouest et le milieu de la rue ; éteinte, le toit est noir", () => {
    const { def } = loadMap("rue", true);
    const f = fieldOf(def);
    const own = def.own!.lamps[0]!;
    const lit = (x: number, y: number, z: number): number => f.at(x, y, z + 1.2, { lamps: Uint8Array.from(def.lamps, (_, i) => (i === own ? 1 : 0)), torches: [], flashes: [] });
    expect([lit(14.6, 17.8, ROOF_Z), lit(18.6, 10, 0)].every((v) => v >= LIT)).toBe(true);
    const others = f.at(14.6, 17.8, ROOF_Z + 1.2, { lamps: Uint8Array.from(def.lamps, (l, i) => (i === own || l.place !== undefined ? 0 : 1)), torches: [], flashes: [] });
    expect(others).toBeLessThan(LIT);
  });
});
const ROOF_Z = 3.4;

it("chaque passage d'un lieu tient dans le message, dans tous les lieux", () => {
  for (const [id, small] of PLACES) expect(loadMap(id, small).def.gates.length, `${id}, petite zone ${small}`).toBeLessThanOrEqual(PER * GATES_W);
});
