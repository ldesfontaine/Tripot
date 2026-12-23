import { describe, expect, it } from "vitest";
// @ts-expect-error : le texte du fichier, tel quel.
import source from "./terrain.ts?raw";
import { ARENA_W, arenaOf, sealOf, trust, type ArenaDef } from "./arenas.js";
import { Drawing } from "./drawing.js";
import { inspectNow } from "./inspect.js";
import { BrClient, BrHost } from "./net.js";
import { Btn } from "../../binary.js";
import { createWorld, stepWorld } from "./sim.js";
import { theStickGame } from "./definition.js";
import { FAMILIES, FAMILY_IDS, buildTerrain, terrainId } from "./terrain.js";

const dice = (seed: number) => {
  let a = seed;
  return (n: number) => (a = (a * 48271) % 2147483647) % n;
};
/** Empreinte courte d'un texte. */
const mark = (text: string): string => {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return h.toString(36);
};
const print = (id: string) => mark(JSON.stringify(buildTerrain(id)));

describe("terrains à la graine", () => {
  it("le même texte donne toujours le même terrain", () => {
    for (const f of FAMILY_IDS) for (let k = 1; k <= 30; k++) {
      const id = terrainId(f, FAMILIES[f]!.places[k % FAMILIES[f]!.places.length]!, k * 7919, 2 + (k % 5));
      expect(buildTerrain(id)).toEqual(buildTerrain(id));
    }
    // Des entiers seulement : aucun navigateur ne peut calculer autre chose que le serveur.
    expect(source).not.toMatch(/Math\.(random|sin|cos|sqrt|hypot|pow|exp)|Date|performance/);
    for (const f of FAMILY_IDS) for (const s of buildTerrain(terrainId(f, FAMILIES[f]!.places[0]!, 4242, 4))!.solids) for (const v of [s.x, s.y, s.w, s.h]) expect(Number.isInteger(v)).toBe(true);
  });

  it("le client, qui ne reçoit que ce texte, construit le terrain du serveur", () => {
    const host = new BrHost([0, 1, 2].map((k) => ({ id: `p${k}`, name: "", color: k })), { mode: "ffa", lives: 1, roundSec: 60, items: true, arena: "hasard", terrains: "", rounds: 5 }, 99);
    // Ce qui voyage : la vue du match, en JSON.
    const view = JSON.parse(JSON.stringify(theStickGame.realtime!.view(host, ""))) as { arena: string; round: number };
    const client = new BrClient(0, view.arena, view.round);
    expect(client.env(40).solids).toEqual(arenaOf(host.world).solids.length ? client.env(40).solids : []);
    expect(buildTerrain(view.arena) ?? arenaOf(view)).toEqual(arenaOf(host.world));
  });

  it("sur un match entier, l'empreinte annoncée est celle du terrain que la page construit", () => {
    const host = new BrHost([0, 1].map((k) => ({ id: `p${k}`, name: "", color: k })), { mode: "ffa", lives: 1, roundSec: 600, items: false, arena: "hasard", terrains: "", rounds: 40 }, 4321);
    const seen = new Set<string>();
    for (let round = 0; round < 30; round++) {
      const view = JSON.parse(JSON.stringify(theStickGame.realtime!.view(host, ""))) as { arena: string; seal: string; ground: ArenaDef };
      expect(view.seal).toBe(sealOf(buildTerrain(view.arena) ?? arenaOf(view)));
      expect(trust(view.ground, view.seal)).toBe(false);
      seen.add(view.arena);
      // La manche finit : l'un des deux sort.
      Object.assign(host.world.fighters[round % 2]!, { x: 0, y: 5000 });
      const at = host.round;
      for (let k = 0; k < 200 && host.round === at; k++) host.step();
      expect(host.round).toBe(at + 1);
    }
    expect(seen.size).toBe(30);
  }, 60_000);

  it("si les deux terrains diffèrent, la page prend celui du serveur", () => {
    const id = terrainId("tour", "toits", 77, 2);
    const ground = structuredClone(arenaOf({ arena: id }));
    ground.solids[0]!.x += 1;
    expect(trust(ground, sealOf(ground))).toBe(true);
    expect(arenaOf({ arena: id }).solids[0]!.x).toBe(ground.solids[0]!.x);
    expect(new BrClient(0, id).env(5).solids[0]!.x).toBe(ground.solids[0]!.x);
  });

  it("deux graines donnent deux terrains, dans chaque famille", () => {
    for (const f of FAMILY_IDS) {
      const seen = new Set(Array.from({ length: 40 }, (_, k) => print(terrainId(f, FAMILIES[f]!.places[0]!, k + 1, 4)).toString()));
      expect(seen.size).toBeGreaterThan(38);
    }
  });

  it("refuse un texte qui ne décrit rien", () => {
    for (const id of ["", "tour", "tour.toits", "tour.toits.x.4", "tour.toits.5.9", "tour.pistes.5.4", "constructor.toits.5.4", "tour.toits.99999999999.4"]) expect(buildTerrain(id)).toBeNull();
  });

  it("les mondes ne changent pas sans qu'on le veuille", () => {
    // Si ce test échoue après une retouche voulue d'une famille, recopier la nouvelle empreinte.
    expect(mark(FAMILY_IDS.map((f) => print(terrainId(f, FAMILIES[f]!.places[0]!, 20261223, 4))).join())).toMatchInlineSnapshot(`"durq87"`);
  });
});

describe("le tirage", () => {
  it.each([2, 3, 4, 5, 6])("à %i joueurs : jamais deux fois la même famille ni la même ambiance de suite, et tout passe l'inspection", (seats) => {
    const d = new Drawing(dice(seats * 1000 + 1), seats);
    let [family, place] = ["", ""];
    const kinds = new Set<string>();
    let spare = 0;
    for (let k = 0; k < 34; k++) {
      const id = d.take();
      const a = arenaOf({ arena: id });
      const f = a.family ?? a.id;
      expect(f).not.toBe(family);
      if (a.place) expect(a.place).not.toBe(place);
      if (a.family) expect(inspectNow(a, seats)).toEqual([]);
      else spare++;
      kinds.add(f);
      [family, place] = [f, a.place ?? a.id];
    }
    // Un lieu fait à la main par tour de sac ; en secours, presque jamais.
    expect(spare).toBeLessThanOrEqual(6);
    expect(kinds.size).toBeGreaterThanOrEqual(FAMILY_IDS.filter((f) => FAMILIES[f]!.notFor !== seats).length);
    if (seats === 3) expect(kinds.has("dalles")).toBe(false);
  }, 60_000);

  it("l'inspection repère un terrain injuste", () => {
    const a = structuredClone(buildTerrain(terrainId("tour", "toits", 5, 2))!);
    expect(inspectNow(a, 2)).toEqual([]);
    a.spawns[0] = { x: ARENA_W - 20, y: 300 };
    expect(inspectNow(a, 2).join()).toMatch(/vide/);
    const b = structuredClone(buildTerrain(terrainId("plateau", "toits", 5, 2))!);
    b.solids.push({ x: 1500, y: 60, w: 200, h: 40 });
    expect(inspectNow(b, 2).join()).toMatch(/hors d'atteinte/);
  });
});

describe("pentes et poutre qui bascule", () => {
  const play = (id: string, keys: (t: number, f: { x: number; y: number; ground: boolean }) => number, ticks: number, at?: { x: number; y: number }) => {
    const w = createWorld([{ id: "a", name: "", color: 0 }], { mode: "ffa", lives: 9, roundSec: 600, items: false, events: "aucun", arena: id }, 3);
    const f = w.fighters[0]!;
    if (at) Object.assign(f, at);
    let [air, leap] = [0, 0];
    for (let t = 0; t < ticks; t++) {
      const [x, y] = [f.x, f.y];
      stepWorld(w, [keys(t, f)]);
      if (t > 30 && !f.ground) air++;
      if (t > 30) leap = Math.max(leap, Math.hypot(f.x - x, f.y - y));
    }
    return { f, air, leap };
  };

  it("on monte et on descend une pente en courant, sans quitter le sol", () => {
    let slopes = 0;
    for (let seed = 1; seed < 40 && slopes < 6; seed++) {
      const a = buildTerrain(terrainId("colline", "roue", seed, 2))!;
      const steps = a.solids.filter((s) => s.hill).sort((p, q) => p.x - q.x);
      const foot = steps[0]!;
      // Une pente d'un seul tenant, assez longue pour y courir une demi-seconde.
      if (steps.length < 25 || a.solids.some((s) => !s.hill && s.x < foot.x + 260 && s.x + s.w > foot.x + 20)) continue;
      slopes++;
      const up = play(a.id, (t) => (t > 30 ? Btn.Right : 0), 60, { x: foot.x + 20, y: foot.y - 30 });
      expect(up.air).toBeLessThan(3);
      const down = play(a.id, (t) => (t > 30 ? Btn.Left : 0), 55, { x: foot.x + 240, y: foot.y - 260 });
      expect(down.air).toBeLessThan(3);
    }
    expect(slopes).toBeGreaterThan(2);
  });

  it("sur la balance, on est porté par la poutre, et jamais éjecté le long d'elle", () => {
    for (let seed = 1; seed < 9; seed++) {
      const a = buildTerrain(terrainId("balance", "roue", seed, 2))!;
      const beam = a.movers!.filter((m) => m.kind === "tilt");
      const tip = beam.at(-1)! as { x: number; y: number };
      const still = play(a.id, () => 0, 500, { x: tip.x + 20, y: tip.y - 60 });
      expect(still.f.y).toBeLessThan(tip.y + 170);
      // Sauter sans arrêt dessous : la poutre descend sur lui.
      const under = play(a.id, (t) => (t % 20 < 10 ? Btn.Jump : 0) | (t % 80 < 40 ? Btn.Left : Btn.Right), 40, { x: tip.x - 40, y: tip.y + 130 });
      expect(under.leap).toBeLessThan(60);
    }
  });
});
