import { beforeEach, describe, expect, it, vi } from "vitest";
import { Phase, Prize, St, Team, loadMap, type ActorPose, type Scene } from "@tripot/shared/theheist";

const kept = new Map<string, string>();
vi.stubGlobal("localStorage", { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) });
vi.stubGlobal("location", { search: "" });
vi.stubGlobal("matchMedia", () => ({ matches: false }));
const { Guide, LESSONS, lessonFor } = await import("./guide.js");
type Moment = Parameters<typeof lessonFor>[0];

const { def } = loadMap("casino");
const who = (o: Partial<ActorPose>): ActorPose => ({ slot: 0, team: Team.Thief, seen: true, vis: 1, local: true, x: 23, y: 5, z: 0, st: St.Free, k: -1, speed: 0, cls: 2, bag: false, ...o }) as ActorPose;
const at = (me: ActorPose, o: Partial<Moment> = {}, scene: Partial<Scene> = {}): Moment => ({
  s: { phase: Phase.Play, map: def, actors: [me], prizes: [], exit: -1, cut: false, light: { lamps: new Uint8Array(def.lamps.length), torches: [], flashes: [] }, ...scene } as Scene,
  me, lit: 0, age: 1, coin: true, power: false, back: false, led: false, clue: false, ...o,
});
const all = () => true;

describe("apprendre TheHeist en jouant", () => {
  beforeEach(() => kept.clear());

  it("chaque règle se dit à son moment, à celui qu'elle concerne", () => {
    const thief = who({});
    const guard = who({ team: Team.Guard, cls: 0 });
    expect(lessonFor(at(thief, { age: 0.2 }), all)).toBeNull();
    // Pour qui débute : bouger d'abord, puis la carte, puis l'autre vue ; ce qui presse passe devant.
    expect(lessonFor(at(thief), all)).toBe("touches");
    expect(lessonFor(at(thief, { age: 20 }), (l) => l !== "touches")).toBe("plan");
    expect(lessonFor(at(guard, { led: true }), all)).toBe("badge");
    expect(lessonFor(at(thief, { lit: 0.6 }), all)).toBe("lumiere");
    expect(lessonFor(at(who({ bag: true }), { lit: 0.6 }), all)).toBe("butin");
    expect(lessonFor(at(thief, { back: true }), all)).toBe("vies");
    expect(lessonFor(at(guard, { age: 3 }), all)).toBe("voir");
    expect(lessonFor(at(guard, { clue: true }), all)).toBe("indice");
    expect(lessonFor(at(guard, {}, { prizes: [{ st: Prize.Ground, at: 0, by: -1 }] as unknown as Scene["prizes"] }), all)).toBe("sol");
    const l = def.pool[0]!;
    expect(lessonFor(at(who({ x: l.x, y: l.y + 1, z: l.z }), {}, { prizes: [{ st: Prize.Home, at: 0, by: -1 }] as unknown as Scene["prizes"] }), all)).toBe("vitrine");
  });

  it("un adversaire qu'on ne voit pas ne fait jamais parler l'écran", () => {
    const me = who({ speed: 5 });
    for (const seen of [true, false]) {
      const foe = who({ slot: 1, team: Team.Guard, local: false, seen, x: 26 });
      expect(lessonFor(at(me, { age: 0.2 }, { actors: [me, foe] }), all)).toBe(seen ? "pas" : null);
    }
  });

  it("un conseil se lit, s'efface et ne revient pas ; coupé trop tôt par une nouvelle, il revient", () => {
    const g = new Guide();
    const m = at(who({}), { lit: 0.6, age: 0.2 });
    expect(g.update(m, false, 0)).toBe("lumiere");
    expect(g.update(m, true, 1000)).toBeNull();
    expect(g.update(m, false, 2000)).toBe("lumiere");
    expect(g.update(m, false, 7000)).toBe("lumiere");
    expect(g.update(m, false, 7300)).toBeNull();
    expect(g.update(m, false, 60_000)).toBeNull();
    expect(new Guide().update(m, false, 60_000)).toBeNull();
  });

  it("une phrase courte, sans mot de trop", () => {
    for (const t of Object.values(LESSONS)) expect(t.length, t).toBeLessThan(70);
  });
});
