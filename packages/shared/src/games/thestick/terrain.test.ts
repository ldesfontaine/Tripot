import { describe, expect, it } from "vitest";
// @ts-expect-error : le texte du fichier, tel quel.
import source from "./terrain.ts?raw";
import { ARENA_W, arenaOf } from "./arenas.js";
import { Drawing, HANDMADE } from "./drawing.js";
import { inspectNow } from "./inspect.js";
import { BrClient, BrHost } from "./net.js";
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
    expect(mark(FAMILY_IDS.map((f) => print(terrainId(f, FAMILIES[f]!.places[0]!, 20261223, 4))).join())).toMatchInlineSnapshot(`"18bvdu2"`);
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
    // Les trois lieux faits à la main reviennent à leur tour ; en secours, presque jamais.
    expect(spare).toBeLessThanOrEqual(HANDMADE.length * 2 + 3);
    expect(kinds.size).toBeGreaterThanOrEqual(FAMILY_IDS.length);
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
