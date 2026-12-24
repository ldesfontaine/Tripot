import { describe, expect, it, vi } from "vitest";
import { Look, MAP_IDS, Prize, ROOMS_OF, Team, loadMap, openBox, roomOf, type ActorPose, type MapDef, type Scene } from "@tripot/shared/theheist";

/** Une toile qui note tout ce qu'on y dessine. */
let log: string[] = [];
const paper = new Proxy({}, {
  get: (_, k) => (...a: unknown[]) => (k === "measureText" ? { width: 40 } : (log.push(`${String(k)}(${a.filter((v) => typeof v !== "object").join()})`), undefined)),
  set: (_, k, v) => (log.push(`${String(k)}=${v}`), true),
});
vi.stubGlobal("document", { createElement: () => ({ style: { setProperty: () => {} }, width: 0, height: 0, getContext: () => paper }) });
const { NEAR, Plan } = await import("./plan.js");

const who = (slot: number, team: number, x: number, y: number, o: Partial<ActorPose> = {}): ActorPose => ({ slot, team, x, y, z: 0, seen: true, vis: 1, bag: false, face: 0, ...o }) as ActorPose;
const scene = (map: MapDef, actors: ActorPose[], o: Partial<Scene> = {}): Scene => ({ map, actors, prizes: [{ at: 0, st: Prize.Home, by: -1, x: 0, y: 0, z: 0, look: Look.Unknown }], exit: -1, ...o }) as Scene;
function drawn(s: Scene): string[] {
  const p = new Plan();
  log = [];
  p.draw(s, s.actors[0]!);
  return log;
}

describe("le plan simplifié", () => {
  it.each(MAP_IDS)("%s : nomme les pièces ; chaque vitrine et chaque sortie tombe dans l'une d'elles", (id) => {
    for (const small of [true, false]) {
      const { def } = loadMap(id, small);
      for (const l of def.pool) expect(roomOf(id, l.x, l.y), `${l.sign}`).toBeGreaterThanOrEqual(0);
      for (const e of def.exits) expect(roomOf(id, e.x, e.y), e.name).toBeGreaterThanOrEqual(0);
      const out = drawn(scene(def, [who(0, Team.Thief, 23, 5)])).join("\n");
      for (const r of ROOMS_OF[id]) expect(out.includes(`fillText(${r.name},`), `${r.name}, petite zone ${small}`).toBe(openBox(r, small) !== null);
      // Une pièce fermée ne contient ni vitrine, ni sortie, ni vigile au départ.
      if (small) for (const p of [...def.pool, ...def.exits, ...def.guards]) {
        const box = openBox(ROOMS_OF[id][roomOf(id, p.x, p.y)]!, true);
        expect(box && p.x <= box[2], `${id} ${p.x} ; ${p.y}`).toBe(true);
      }
    }
  });

  it.each(MAP_IDS)("%s : aucune pièce n'en recouvre une autre, hachurer l'une ne dit rien des voisines", (id) => {
    const list = ROOMS_OF[id];
    for (const [i, a] of list.entries()) for (const b of list.slice(i + 1)) expect(Math.min(a.box[2], b.box[2]) - Math.max(a.box[0], b.box[0]) > 0.01 && Math.min(a.box[3], b.box[3]) - Math.max(a.box[1], b.box[1]) > 0.01, `${a.name} et ${b.name}`).toBe(false);
  });

  it("un objet est dans une pièce : elle se hachure en entier, et rien ne dit où il est dedans", () => {
    const { def } = loadMap("casino");
    const at = (o: Partial<Scene["prizes"][0]>): string[] => drawn(scene(def, [who(0, Team.Thief, 23, 5)], { prizes: [{ at: 0, st: Prize.Home, by: -1, x: 0, y: 0, z: 0, look: Look.Unknown, ...o }] as Scene["prizes"] }));
    // CHANGE et JACKPOT, aux deux bouts de la grande salle : le même plan, au trait près.
    const [change, jackpot, coffre] = ["CHANGE", "JACKPOT", "COFFRE"].map((sign) => at({ at: def.pool.findIndex((l) => l.sign === sign) }));
    expect(change).toEqual(jackpot);
    expect(change).not.toEqual(coffre);
    expect(change!.join()).not.toContain("CHANGE");
    // Vue vide, elle s'efface ; sûre, elle se remplit davantage.
    const hatched = (look: number): number => at({ look }).filter((l) => l.startsWith("clip")).length;
    expect([hatched(Look.Unknown), hatched(Look.Full), hatched(Look.Bare)]).toEqual([1, 1, 0]);
    expect(at({ look: Look.Full })).not.toEqual(at({ look: Look.Unknown }));
    // Tombé : la pièce, pas l'endroit.
    const fell = (x: number, y: number): string[] => at({ st: Prize.Ground, x, y });
    expect(fell(14, 10)).toEqual(fell(30, 26));
    expect(fell(14, 10)).not.toEqual(fell(5, 10));
  });

  it("ne dit rien des autres joueurs, même vus, même quand l'un d'eux porte l'objet", () => {
    const { def } = loadMap("casino");
    const me = who(0, Team.Guard, 23, 5);
    const carried = { prizes: [{ at: 0, st: Prize.Carried, by: 1, x: 0, y: 0, z: 0 }] as Scene["prizes"], exit: 0 };
    for (const o of [{}, carried]) {
      const [a, b] = [[8, 12], [40, 35]].map(([x, y]) => drawn(scene(def, [me, who(1, Team.Thief, x!, y!, { bag: !!o }), who(2, Team.Guard, y!, x!)], o)));
      expect(a).toEqual(b);
    }
  });

  it("dehors, un voleur voit la rue et une flèche par porte ; entré, ou vigile, seulement le lieu", () => {
    for (const small of [true, false]) {
      const { def } = loadMap("metro", small);
      const arrows = (team: number, x: number, y: number): number => drawn(scene(def, [who(0, team, x, y)])).filter((l) => l.startsWith("closePath")).length;
      const start = def.thieves[0]!;
      expect(arrows(Team.Thief, start.x, start.y)).toBe(def.entries.length);
      expect([arrows(Team.Thief, 20, 10), arrows(Team.Guard, 20, 10)]).toEqual([0, 0]);
    }
  });

  it("moi, un petit point : il suit mes pas et mon regard, et ne se redessine pas pour rien", () => {
    const { def } = loadMap("casino");
    const at = (x: number, face = 0): string[] => drawn(scene(def, [who(0, Team.Thief, x, 13, { face })]));
    expect(at(20)).toEqual(at(20 + NEAR * 0.4));
    expect(at(20)).not.toEqual(at(20 + NEAR));
    expect(at(20, 0)).toEqual(at(20, 0.1));
    expect(at(20, 0)).not.toEqual(at(20, Math.PI / 2));
    const discs = at(20).filter((l) => l.startsWith("arc(")).map((l) => Number(l.split(",")[2]));
    expect(discs.length).toBeGreaterThan(0);
    expect(Math.max(...discs), "un point, pas un cercle").toBeLessThanOrEqual(5);
    const p = new Plan();
    const s = scene(def, [who(0, Team.Thief, 20, 13)]);
    p.draw(s, s.actors[0]!);
    log = [];
    p.draw(s, s.actors[0]!);
    expect(log).toEqual([]);
  });
});
