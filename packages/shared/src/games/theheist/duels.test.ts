import { describe, expect, it } from "vitest";
import { Key, St, Team, newBody, toTurn, type Input } from "./body.js";
import { CLASSES, classesOf, toFell } from "./classes.js";
import { RYTHME } from "./rythme.js";
import { Phase, createWorld, playInput, record, stepWorld } from "./sim.js";

/* Qui abat qui, en combien de coups et de secondes. Demande du propriétaire : à armes égales et de face, le vigile gagne ; un voleur doit y mettre beaucoup de balles. */

const [guards, thieves] = [classesOf(Team.Guard), classesOf(Team.Thief)];

/** Un vrai échange dans le jeu : l'un tire sans bouger, l'autre encaisse. */
function fell(by: number, on: number, d: number, back: boolean): { hits: number; sec: number } {
  const w = createWorld(["a", "b"].map((id) => ({ id, name: id, color: 0 })), { maxPlayers: 6, map: "casino", rounds: 1, roundSec: 600 }, 5);
  Object.assign(w, { phase: Phase.Play, phaseEnd: 1e9, eventAt: 1e9, met: 1e9 });
  for (const t of w.things) t.k = -1;
  const shooter = w.actors.find((a) => a.team === CLASSES[by]!.team)!;
  const prey = w.actors.find((a) => a !== shooter)!;
  const place = (): void => {
    for (const [a, cls, x, face] of [[shooter, by, 14, 0], [prey, on, 14 + d, back ? 0 : Math.PI]] as const) Object.assign(a.body, { cls, x, y: 8.8, z: 0, vx: 0, vy: 0, face, k: -1, lamp: 0 }), (a.safe = 0);
  };
  for (const [a, cls] of [[shooter, by], [prey, on]] as const) (a.body = newBody(cls)), (a.hp = CLASSES[cls]!.hp);
  place();
  for (let k = 0; k < 30; k++) record(w);
  let [hits, first, last] = [0, 0, 0];
  const aim = (face: number, b = 0): Input => ({ b, dir: 0, yaw: toTurn(face), pitch: 0 });
  for (let n = 0; n < 1200 && prey.body.st !== St.Down; n++) {
    place();
    const hp = prey.hp;
    playInput(w, shooter.slot, aim(0, Key.Main), w.tick);
    playInput(w, prey.slot, aim(back ? 0 : Math.PI), w.tick);
    stepWorld(w);
    if (prey.hp < hp) (hits++, (first ||= w.tick), (last = w.tick));
  }
  return { hits, sec: (last - first) / 60 };
}

describe("les duels", () => {
  it("de face, à même distance, un vigile abat toujours avant d'être abattu, tant qu'il peut l'atteindre", () => {
    for (const g of guards) for (const t of thieves) for (let d = 0.8; d <= g.weapon.range; d += 0.2) {
      const [his, mine] = [toFell(g.weapon, t.hp, d), toFell(t.weapon, g.hp, d)];
      expect(his.sec, `${g.name} contre ${t.name} à ${d.toFixed(1)} m`).toBeLessThan(mine.sec);
    }
  });
  it("il faut à un voleur au moins deux fois plus de coups qu'à un vigile, sauf la matraque dans le dos", () => {
    for (const t of thieves) for (const g of guards) for (const d of [2, 5, 8]) expect(toFell(t.weapon, g.hp, d).hits).toBeGreaterThanOrEqual(2 * toFell(guards[0]!.weapon, t.hp, d).hits);
  });
  it("le tableau dit vrai : les mêmes coups et le même temps dans une partie, de face et de dos", () => {
    for (const [by, on, d] of [[0, 2, 12], [1, 3, 6], [3, 0, 5], [3, 1, 5], [2, 0, 5], [2, 1, 10]] as const)
      for (const back of [false, true]) {
        const [got, said] = [fell(by, on, d, back), toFell(CLASSES[by]!.weapon, CLASSES[on]!.hp, d, back ? RYTHME.dos : 1)];
        const what = `${CLASSES[by]!.name} sur ${CLASSES[on]!.name}, ${back ? "de dos" : "de face"}`;
        expect(got.hits, what).toBe(said.hits);
        expect(Math.abs(got.sec - said.sec), what).toBeLessThan(0.05);
      }
  }, 20_000);
});
