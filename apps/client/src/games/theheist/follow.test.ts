import { Phase, St, Team, type ActorPose } from "@tripot/shared/theheist";
import { describe, expect, it } from "vitest";
import { Follow } from "./follow.js";

const actor = (slot: number, team: number, o: Partial<ActorPose> = {}): ActorPose => ({ slot, team, local: slot === 0, seen: true, gone: false, st: St.Free, k: -1, ...o }) as ActorPose;

describe("assommé pour de bon", () => {
  const me = actor(0, Team.Thief, { st: St.Down });
  const actors = [me, actor(1, Team.Guard), actor(2, Team.Thief), actor(3, Team.Thief)];
  const s = { phase: Phase.Play, lives: 0, livesMax: 5, actors };
  it("on suit un équipier, jamais un adversaire, et le clic passe au suivant", () => {
    const f = new Follow();
    expect(f.pick(s, me, 0).slot).toBe(0);
    expect(f.pick(s, me, 1000).slot).toBe(0);
    expect(f.pick(s, me, 1500).slot).toBe(2);
    expect(f.pick(s, me, 1516).slot).toBe(2);
    f.next();
    expect(f.pick(s, me, 1600).slot).toBe(3);
    f.next();
    expect(f.pick(s, me, 1700).slot).toBe(2);
  });
  it("celui qu'on suit tombe : on passe à l'autre, puis on revient à soi", () => {
    const f = new Follow();
    f.pick(s, me, 0), f.pick(s, me, 1500);
    actors[2]!.st = St.Down;
    expect(f.pick(s, me, 1600).slot).toBe(3);
    actors[3]!.gone = true;
    expect(f.pick(s, me, 1700).slot).toBe(0);
    (actors[2]!.st = St.Free), (actors[3]!.gone = false);
  });
  it("tant qu'on peut revenir, la caméra reste sur soi", () => {
    const f = new Follow();
    for (const at of [0, 3000]) expect(f.pick({ ...s, lives: 2 }, me, at).slot).toBe(0);
  });
});
