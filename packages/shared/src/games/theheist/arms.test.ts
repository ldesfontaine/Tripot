import { describe, expect, it } from "vitest";
import { Key, St, Team, newBody, toTurn, type Input } from "./body.js";
import { CLASSES, CLOSE, Cls, POP, classesOf, damageAt, toFell } from "./classes.js";
import { Phase, canSee, createWorld, playInput, record, startRound, stepWorld, type World } from "./sim.js";

/*
 * Chaque voleur a de quoi tirer de loin, moins fort qu'un vigile. Demande du propriétaire : un vigile planté devant l'objet, on l'use de loin jusqu'à ce qu'il
 * bouge ou qu'il tombe. En échange, chaque coup s'entend et montre un instant qui l'a tiré.
 */
const [guards, thieves] = [classesOf(Team.Guard), classesOf(Team.Thief)];
const [ombre, tech] = [CLASSES[Cls.Ombre]!, CLASSES[Cls.Technicien]!];
const press = (b: number, face: number): Input => ({ b, dir: 0, yaw: toTurn(face), pitch: 0 });

/** Un voleur et un vigile seuls dans la grande salle, dans le noir, à `d` mètres ; le vigile regarde ailleurs s'il est de dos. */
function pair(cls: number, guard: number, d: number, back = false) {
  const w: World = createWorld(["a", "b"].map((id) => ({ id, name: id, color: 0 })), { maxPlayers: 6, map: "casino", rounds: 2, roundSec: 600 }, 5);
  startRound(w, 0);
  Object.assign(w, { phase: Phase.Play, phaseEnd: 1e9, eventAt: 1e9, met: 1e9, cut: true });
  for (const t of w.things) t.k = -1;
  w.broken.fill(1);
  w.light.lamps.fill(0);
  const v = w.actors.find((a) => a.team === Team.Thief)!;
  const g = w.actors.find((a) => a.team === Team.Guard)!;
  for (const [a, c, x, face] of [[v, cls, 14, 0], [g, guard, 14 + d, back ? 0 : Math.PI]] as const) {
    a.body = Object.assign(newBody(c), { x, y: 8.8, z: 0, face, lamp: 0 });
    Object.assign(a, { hp: CLASSES[c]!.hp, safe: 0 });
  }
  for (let k = 0; k < 30; k++) record(w);
  const face = back ? 0 : Math.PI;
  /** Un pas : le voleur appuie ou non, le vigile ne fait rien. */
  const step = (b: number): void => {
    w.events.length = 0;
    playInput(w, v.slot, press(b, 0), w.tick);
    playInput(w, g.slot, press(0, face), w.tick);
    stepWorld(w);
  };
  return { w, v, g, step };
}

describe("les voleurs tirent aussi", () => {
  it("moins fort que n'importe quel vigile qui peut répondre, et l'Ombre moins que le Technicien", () => {
    for (let d = 1; d <= 18; d++) {
      for (const g of guards) if (d <= g.weapon.range) for (const t of thieves) {
        expect(damageAt(t.weapon, d), `${t.name} et ${g.name} à ${d} m, par coup`).toBeLessThan(damageAt(g.weapon, d) / 2);
        // Celui qui réagit et répond de face gagne.
        expect(toFell(t.weapon, g.hp, d).sec, `${t.name} contre ${g.name} à ${d} m`).toBeGreaterThan(toFell(g.weapon, t.hp, d).sec);
      }
      expect(toFell(ombre.weapon, 100, d).sec, `à ${d} m`).toBeGreaterThan(1.5 * toFell(tech.weapon, 100, d).sec);
    }
  });
  it.each([[Cls.Ombre, 10], [Cls.Ombre, 15], [Cls.Technicien, 10], [Cls.Technicien, 15]] as const)("classe %i, à %i m : un vigile qui ne bouge pas tombe en moins de douze secondes, sans reprendre de vie entre deux chargeurs", (cls, d) => {
    for (const guard of guards) {
      const { g, step } = pair(cls, guard.id, d);
      let [hp, t] = [g.hp, 0];
      for (; t < 12 * 60 && g.body.st !== St.Down; t++) {
        step(Key.Main);
        expect(g.hp, "la vie ne remonte pas").toBeLessThanOrEqual(hp);
        hp = g.hp;
      }
      expect(g.body.st, `${guard.name} après ${(t / 60).toFixed(1)} s`).toBe(St.Down);
    }
  });
  it("de plus loin que la lampe du vigile, et que l'arme du Costaud", () => {
    for (const t of thieves) {
      for (const g of guards) expect(t.weapon.range, `${t.name}, lampe du ${g.name}`).toBeGreaterThan(g.torch!.range + 3);
      expect(t.weapon.range).toBeGreaterThan(CLASSES[Cls.Costaud]!.weapon.range + 5);
    }
  });
  it.each([Cls.Ombre, Cls.Technicien])("classe %i : dans le noir, on ne le voit pas ; chaque coup le montre un instant, et s'entend", (cls) => {
    const { w, v, g, step } = pair(cls, Cls.Tireur, 15);
    for (let k = 0; k < 20; k++) step(0);
    expect(canSee(w, g, v), "avant").toBe(false);
    step(Key.Main);
    expect(w.events.some((e) => e.e === "fire" && e.h === v.slot && e.n === (cls === Cls.Ombre ? POP : cls)), "le coup").toBe(true);
    let lit = 0;
    for (let k = 0; k < 30; k++) step(0), (lit += canSee(w, g, v) ? 1 : 0);
    expect(lit / 60, "secondes en vue").toBeGreaterThan(0.05);
    expect(lit / 60, "secondes en vue").toBeLessThan(0.2);
    expect(canSee(w, g, v), "après").toBe(false);
  });
});

describe("la matraque de l'Ombre", () => {
  it("le même clic : elle tire de loin, elle frappe à portée de bras, et dans le dos elle assomme toujours d'un coup", () => {
    for (const guard of guards) {
      const far = pair(Cls.Ombre, guard.id, 6, true);
      far.step(Key.Main);
      expect([far.g.body.st === St.Down, far.v.body.ammo], "de loin, une balle").toEqual([false, ombre.weapon.mag - 1]);
      const near = pair(Cls.Ombre, guard.id, 1.4, true);
      near.step(Key.Main);
      expect([near.g.body.st, near.v.body.ammo], "au contact, la matraque").toEqual([St.Down, ombre.weapon.mag]);
      // De face, elle ne fait que mal.
      const front = pair(Cls.Ombre, guard.id, 1.4);
      front.step(Key.Main);
      expect(front.g.hp).toBe(guard.hp - ombre.club!.damage);
    }
  });
  it("un clic à un pas trop loin brasse l'air sans bruit, il ne tire pas", () => {
    const { w, v, g, step } = pair(Cls.Ombre, Cls.Tireur, CLOSE - 0.1, true);
    step(Key.Main);
    expect([v.body.ammo, g.hp, w.glows.length]).toEqual([ombre.weapon.mag, CLASSES[Cls.Tireur]!.hp, 0]);
    expect(w.events.some((e) => e.e === "fire" && e.n === POP)).toBe(false);
  });
});
