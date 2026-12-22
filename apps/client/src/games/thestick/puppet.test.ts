import { describe, expect, it } from "vitest";
import { Act, Btn, ITEMS, Item, attackDef, createWorld, stepWorld, type Fighter, type RenderFighter } from "@tripot/shared";
import { Pt, Puppet, type Around } from "./puppet.js";

/* Les animations suivent la simulation : jamais de saut d'une pose à l'autre, à toute cadence, et le coup part quand il doit. */

const FLOOR: Around = { edge: 0, gap: 0, outcome: 0 };

function setup(over: Partial<Fighter> = {}) {
  const w = createWorld([{ id: "a", name: "a", color: 0 }, { id: "b", name: "b", color: 1 }], { mode: "ffa", lives: 9, roundSec: 600, items: false, events: false, arena: "toits" }, 4);
  const f = w.fighters[0]!;
  Object.assign(f, { x: 700, y: 690, vx: 0, vy: 0, ground: true, face: 1, inv: 0 }, over);
  Object.assign(w.fighters[1]!, { act: Act.Dead, actT: 99_999, x: 100 });
  const p = new Puppet();
  const see = () => ({ ...f, local: true }) as RenderFighter;
  for (let k = 0; k < 60; k++) p.update(see(), 1000 / 60, FLOOR);
  return { w, f, p, see };
}
/** Plus grand déplacement d'un point du corps en une image, mouvement du bonhomme déduit. */
function leap(p: Puppet, before: Float32Array, dx: number, dy: number): number {
  let worst = 0;
  for (let k = 0; k < before.length; k += 2) worst = Math.max(worst, Math.hypot(p.pts[k]! - before[k]! - dx, p.pts[k + 1]! - before[k + 1]! - dy));
  return worst;
}

describe("squelette : continuité", () => {
  it("aucun geste ne fait sauter une articulation : des secondes de touches au hasard, tous les objets", () => {
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const item of [0, ...Object.keys(ITEMS).map(Number)]) {
      const { w, f, p, see } = setup({ item, uses: 200 });
      let keys = 0;
      let worst = { over: 0, what: "" };
      const before = new Float32Array(p.pts.length);
      for (let t = 0; t < 600; t++) {
        if (t % 9 === 0) keys = Math.floor(rnd() * 128);
        const { x, y } = f;
        const act = f.act;
        before.set(p.pts);
        stepWorld(w, [keys, 0]);
        if (item && !f.item) Object.assign(f, { item, uses: 200 });
        if (f.act === Act.Dead) Object.assign(f, { act: Act.Free, x: 700, y: 400, lives: 9 });
        p.update(see(), 1000 / 60, FLOOR);
        if (Math.abs(f.x - x) > 60 || Math.abs(f.y - y) > 60) continue;
        // Un poing qui part ou une culbute vont vite ; une pose qui saute irait bien plus vite encore.
        const limit = f.act === Act.Attack || act === Act.Attack || p.spin ? 44 : 36;
        const over = leap(p, before, f.x - x, f.y - y) / limit;
        if (over > worst.over) worst = { over, what: `objet ${item}, tick ${t}, touches ${keys}` };
      }
      expect(worst.over, worst.what).toBeLessThan(1);
    }
  });

  it("donne la même pose à 30, 60 et 144 images par seconde", () => {
    const at = (hz: number) => {
      const { p, see, f } = setup();
      Object.assign(f, { ground: false, vy: -600, vx: 200, y: 500 });
      for (let k = 0; k < Math.round(hz * 0.5); k++) p.update(see(), 1000 / hz, FLOOR);
      return Array.from(p.pts);
    };
    const ref = at(60);
    for (const hz of [30, 144]) at(hz).forEach((v, i) => expect(Math.abs(v - ref[i]!), `${hz} Hz, point ${i}`).toBeLessThan(4));
  });
});

describe("squelette : justesse", () => {
  it("le poing, l'épée, la poêle, le parapluie et le poulet sont tendus pendant que le coup porte", () => {
    for (const item of [0, Item.Epee, Item.Poele, Item.Parapluie, Item.Poulet])
      for (const up of [false, true]) {
        const { w, f, p, see } = setup({ item, uses: 9 });
        const d = attackDef({ item, actDir: up ? 1 : 0 });
        let far = 0;
        for (let t = 0; t < d.total; t++) {
          stepWorld(w, [(t === 0 ? Btn.Attack : 0) | (up ? Btn.Up : 0), 0]);
          p.update(see(), 1000 / 60, FLOOR);
          if (f.act !== Act.Attack || f.actT < d.startup || f.actT >= d.startup + d.active) continue;
          for (const hand of [Pt.HandA, Pt.HandB]) far = Math.max(far, up ? f.y - p.y(hand) : (p.x(hand) - f.x) * f.face);
        }
        expect(far, `objet ${item}${up ? ", en haut" : ""}`).toBeGreaterThan(up ? 88 : 36);
      }
  });

  it("après le coup, l'arme revient en garde sans repartir en arrière", () => {
    for (const item of [0, Item.Epee, Item.Poele, Item.Poulet]) {
      const { w, p, see } = setup({ item, uses: 9 });
      const d = attackDef({ item, actDir: 0 });
      const phases: number[] = [];
      for (let t = 0; t < d.total; t++) {
        stepWorld(w, [t === 0 ? Btn.Attack : 0, 0]);
        p.update(see(), 1000 / 60, FLOOR);
        phases.push(p.phase);
      }
      const played = phases.filter(Boolean);
      expect([...played].sort((a, b) => a - b), `objet ${item}`).toEqual(played);
    }
  });

  it("les pieds touchent le sol à l'arrêt et ne le traversent jamais en courant", () => {
    const { w, f, p, see } = setup();
    expect(Math.abs(p.y(Pt.FootA) - f.y)).toBeLessThan(1.5);
    for (let t = 0; t < 60; t++) {
      stepWorld(w, [Btn.Right, 0]);
      if (f.x > 900) Object.assign(f, { x: 700 });
      p.update(see(), 1000 / 60, FLOOR);
      expect(Math.max(p.y(Pt.FootA), p.y(Pt.FootB))).toBeLessThan(f.y + 1);
    }
  });

  it("un rebord rattrapé de justesse se monte en souplesse", () => {
    const { f, p, see } = setup({ ground: false, y: 706, vy: 200, vx: 300 });
    for (let k = 0; k < 5; k++) p.update(see(), 1000 / 60, FLOOR);
    const head = p.y(Pt.Head);
    Object.assign(f, { ground: true, y: 690, vy: 0, vx: 0 });
    p.update(see(), 1000 / 60, FLOOR);
    expect(Math.abs(p.y(Pt.Head) - head)).toBeLessThan(12);
    for (let k = 0; k < 40; k++) p.update(see(), 1000 / 60, FLOOR);
    expect(Math.abs(p.y(Pt.FootA) - f.y)).toBeLessThan(1.5);
  });

  it("se retourne en passant par la face, et se remet d'aplomb après une projection", () => {
    const { f, p, see } = setup();
    f.face = -1;
    p.update(see(), 1000 / 60, FLOOR);
    expect(p.turn).toBeGreaterThan(-0.2);
    for (let k = 0; k < 20; k++) p.update(see(), 1000 / 60, FLOOR);
    expect(p.turn).toBeLessThan(-0.95);
    Object.assign(f, { act: Act.Stun, actT: 40, ground: false, vx: 700, vy: -500, stop: 0 });
    for (let k = 0; k < 30; k++) p.update(see(), 1000 / 60, FLOOR);
    expect(Math.abs(p.spin)).toBeGreaterThan(1);
    Object.assign(f, { act: Act.Free, ground: true, vx: 0, vy: 0 });
    for (let k = 0; k < 40; k++) p.update(see(), 1000 / 60, FLOOR);
    expect(p.spin).toBe(0);
  });

  it("animations réduites : ni salto ni culbute", () => {
    const { f, p, see } = setup();
    Object.assign(f, { act: Act.Stun, actT: 40, ground: false, vx: 900, vy: -500, stop: 0 });
    for (let k = 0; k < 30; k++) {
      p.update(see(), 1000 / 60, FLOOR, true);
      expect(p.spin).toBe(0);
    }
  });
});
