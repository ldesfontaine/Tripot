import { describe, expect, it } from "vitest";
import { Btn } from "../../binary.js";
import { theStickGame } from "./definition.js";
import { Act, ARENAS, BOW_MAX, Item, MAX_REWIND_TICKS, Proj, TICK_RATE, createWorld, stepWorld, type BrSettings, type World } from "./sim.js";

const P = (n: number) => Array.from({ length: n }, (_, k) => ({ id: `p${k}`, name: `P${k}`, color: k }));

function world(opts: Partial<BrSettings> = {}, n = 2): World {
  return createWorld(P(n), { mode: "ffa", lives: 3, roundSec: 180, items: false, arena: "toits", ...opts }, 42);
}

function run(w: World, n: number, buttons: (number | undefined)[] = []) {
  const ev = [];
  for (let k = 0; k < n; k++) ev.push(...stepWorld(w, buttons));
  return ev;
}

/** Deux bonshommes face à face sur le toit principal, prêts à se taper. */
function duel(gap = 40, opts: Partial<BrSettings> = {}, n = 2): World {
  const w = world(opts, n);
  run(w, 90);
  w.fighters.forEach((f, k) => Object.assign(f, { x: 700 + k * gap, y: 690, vx: 0, vy: 0, face: k % 2 ? -1 : 1, ground: true, inv: 0 }));
  return w;
}

describe("TheStick : déplacements", () => {
  it("tombe et se pose sur le toit", () => {
    const w = world();
    run(w, 90);
    for (const f of w.fighters) expect(f).toMatchObject({ ground: true, y: 690 });
  });

  it("court sans dépasser sa vitesse, saute et double-saute une seule fois", () => {
    const w = duel(300);
    const a = w.fighters[0]!;
    run(w, 30, [Btn.Right]);
    expect(a.vx).toBeLessThanOrEqual(430);
    expect(a.x).toBeGreaterThan(700);
    stepWorld(w, [Btn.Jump]);
    stepWorld(w, [0]);
    stepWorld(w, [Btn.Jump]);
    const v = a.vy;
    stepWorld(w, [0]);
    stepWorld(w, [Btn.Jump]);
    expect(a.jumps).toBe(0);
    expect(a.vy).toBeGreaterThan(v);
  });

  it("traverse une plateforme fine par-dessous, s'y pose, et en redescend avec Bas", () => {
    const w = duel(400);
    const a = w.fighters[0]!;
    Object.assign(a, { x: 540 });
    stepWorld(w, [Btn.Jump]);
    for (let k = 0; k < 60 && !(a.ground && a.y === 500); k++) stepWorld(w, [0]);
    expect(a.ground).toBe(true);
    expect(a.y).toBe(500);
    run(w, 40, [Btn.Down]);
    expect(a.y).toBe(690);
  });

  it("bute contre un obstacle plein", () => {
    const w = duel(400);
    const a = w.fighters[0]!;
    Object.assign(a, { x: 470 });
    run(w, 40, [Btn.Right]);
    expect(a.x).toBeLessThanOrEqual(ARENAS.toits!.solids[1]!.x - 17 + 0.001);
  });
});

describe("TheStick : frappes", () => {
  it("frappe devant soi (gauche ou droite) et éjecte dans le sens du coup", () => {
    const w = duel();
    const ev = run(w, 12, [0, Btn.Attack]);
    expect(ev.some((e) => e.e === "hit" && e.a === 1 && e.v === 0)).toBe(true);
    expect(w.fighters[0]!.vx).toBeLessThan(0);
    expect(w.fighters[0]!.dmg).toBe(6);
  });

  it("frappe vers le haut avec Haut + Frapper", () => {
    const w = duel(10);
    const [a, b] = w.fighters;
    Object.assign(b!, { y: 610, ground: false, x: 705 });
    let hit = false;
    for (let k = 0; k < 12 && !hit; k++) hit = stepWorld(w, [k === 0 ? Btn.Attack | Btn.Up : Btn.Up, 0]).some((e) => e.e === "hit");
    expect(hit).toBe(true);
    expect(b!.vy).toBeLessThan(-200);
    expect(a!.actDir).toBe(1);
  });

  it("éjecte plus loin quand les dégâts sont élevés", () => {
    const low = duel();
    run(low, 10, [Btn.Attack]);
    const high = duel();
    high.fighters[1]!.dmg = 150;
    run(high, 10, [Btn.Attack]);
    expect(Math.abs(high.fighters[1]!.vx)).toBeGreaterThan(Math.abs(low.fighters[1]!.vx) * 2.5);
  });

  it("l'épée est lente mais puissante", () => {
    const fist = duel(90);
    const sword = duel(90);
    Object.assign(sword.fighters[0]!, { item: Item.Epee, uses: 8 });
    let tFist = 0;
    let tSword = 0;
    for (let k = 1; k <= 30; k++) {
      if (!tFist && stepWorld(fist, [k === 1 ? Btn.Attack : 0]).some((e) => e.e === "hit")) tFist = k;
      if (!tSword && stepWorld(sword, [k === 1 ? Btn.Attack : 0]).some((e) => e.e === "hit")) tSword = k;
    }
    expect(tFist).toBe(0); // 90 px : hors de portée du poing
    expect(tSword).toBeGreaterThan(15);
    expect(sword.fighters[1]!.dmg).toBe(18);
  });
});

describe("TheStick : arc", () => {
  const shoot = (holdTicks: number) => {
    const w = duel(600);
    Object.assign(w.fighters[0]!, { item: Item.Arc, uses: 5 });
    w.fighters[1]!.x = 2000; // hors du chemin
    for (let k = 0; k < holdTicks; k++) stepWorld(w, [Btn.Attack]);
    const ev = stepWorld(w, [0]);
    const arrow = w.projectiles.find((p) => p.kind === Proj.Fleche)!;
    const x0 = arrow.x;
    for (let k = 0; k < 200 && w.projectiles.includes(arrow); k++) stepWorld(w, [0]);
    return { ev, dist: arrow.x - x0, w };
  };

  it("la flèche ne va pas loin sans charge, mais file si l'on charge longtemps", () => {
    const weak = shoot(2);
    const strong = shoot(BOW_MAX);
    expect(weak.ev.some((e) => e.e === "fire")).toBe(true);
    expect(weak.dist).toBeLessThan(120);
    expect(strong.dist).toBeGreaterThan(weak.dist * 5);
    expect(strong.w.fighters[0]!.uses).toBe(4);
  });

  it("une flèche chargée touche à distance", () => {
    const w = duel(500);
    Object.assign(w.fighters[0]!, { item: Item.Arc, uses: 5 });
    for (let k = 0; k < BOW_MAX; k++) stepWorld(w, [Btn.Attack]);
    const ev = run(w, 60, [0]);
    expect(ev.some((e) => e.e === "hit" && e.v === 1)).toBe(true);
  });
});

describe("TheStick : objets à la con", () => {
  it("ramasse un objet au sol avec Utiliser, puis le lance", () => {
    const w = duel(300);
    const a = w.fighters[0]!;
    w.items.push({ id: 99, kind: Item.Poele, x: a.x, y: a.y, vy: 0, life: 600 });
    const ev = stepWorld(w, [Btn.Use]);
    expect(ev.some((e) => e.e === "pick" && e.kind === Item.Poele)).toBe(true);
    expect(a.item).toBe(Item.Poele);
    stepWorld(w, [0]);
    run(w, 12, [0]);
    stepWorld(w, [Btn.Use]);
    expect(a.item).toBe(Item.None);
    expect(w.projectiles.some((p) => p.kind === Proj.Objet && p.item === Item.Poele)).toBe(true);
  });

  it("la poêle envoie en l'air, le gant à ressort très loin à l'horizontale", () => {
    const pan = duel(50);
    Object.assign(pan.fighters[0]!, { item: Item.Poele, uses: 10 });
    run(pan, 12, [Btn.Attack]);
    expect(-pan.fighters[1]!.vy).toBeGreaterThan(Math.abs(pan.fighters[1]!.vx) * 3);
    const glove = duel(120);
    Object.assign(glove.fighters[0]!, { item: Item.Gant, uses: 6 });
    run(glove, 14, [Btn.Attack]);
    expect(glove.fighters[1]!.vx).toBeGreaterThan(500);
  });

  it("la banane lancée devient une pelure qui fait glisser", () => {
    const w = duel(400);
    const [a, b] = w.fighters;
    Object.assign(a!, { item: Item.Banane, uses: 1 });
    b!.x = 1320; // au bout du toit, hors du chemin pendant le vol
    stepWorld(w, [Btn.Use, 0]);
    run(w, 60, [0, 0]);
    const peel = w.projectiles.find((p) => p.kind === Proj.Pelure)!;
    expect(peel).toBeDefined();
    Object.assign(b!, { x: peel.x, y: peel.y, ground: true, vx: 0 });
    const ev = run(w, 2, [0, 0]);
    expect(ev.some((e) => e.e === "slip" && e.p === 1)).toBe(true);
    expect(b!.act).toBe(Act.Stun);
  });

  it("le pétard explose et éjecte tout le monde autour", () => {
    const w = duel(350);
    Object.assign(w.fighters[0]!, { item: Item.Petard, uses: 1 });
    const ev = run(w, 100, [Btn.Attack]);
    expect(ev.some((e) => e.e === "boom")).toBe(true);
    expect(w.fighters[1]!.dmg).toBeGreaterThan(0);
  });

  it("fait apparaître des objets au sol quand l'option est active", () => {
    const w = world({ items: true });
    run(w, 4 * TICK_RATE + 2);
    expect(w.items).toHaveLength(1);
    expect(w.items[0]!.kind).toBeGreaterThanOrEqual(Item.Arc);
  });
});

describe("TheStick : compensation de latence (rewind)", () => {
  function setup(back: number) {
    const w = duel(44);
    const [a, b] = w.fighters;
    for (let k = 0; k < 12; k++) {
      b!.x += 6;
      stepWorld(w, [0, 0]);
      b!.vx = 0;
    }
    a!.viewTick = w.tick - back;
    return { w, b: b! };
  }

  it("valide un coup sur la position que l'attaquant voyait", () => {
    const { w, b } = setup(10);
    run(w, 10, [Btn.Attack, 0]);
    expect(b.dmg).toBeGreaterThan(0);
  });

  it("sans rewind, le même coup rate", () => {
    const { w, b } = setup(0);
    run(w, 10, [Btn.Attack, 0]);
    expect(b.dmg).toBe(0);
  });

  it("plafonne le rewind à 250 ms", () => {
    expect(MAX_REWIND_TICKS).toBeLessThanOrEqual(Math.round(0.25 * TICK_RATE));
    // Le client prétend voir 40 ticks en arrière : on ne remonte que de 15, où B était déjà loin.
    const w = duel(44);
    const [a, b] = w.fighters;
    for (let k = 0; k < 40; k++) {
      if (k >= 10) b!.x += 6;
      stepWorld(w, [0, 0]);
      b!.vx = 0;
    }
    a!.viewTick = w.tick - 40;
    run(w, 10, [Btn.Attack, 0]);
    expect(b!.dmg).toBe(0);
  });
});

describe("TheStick : modes, KO et fin de manche", () => {
  it("un bonhomme sorti de l'arène perd une vie puis réapparaît invulnérable", () => {
    const w = world();
    run(w, 90);
    const b = w.fighters[1]!;
    Object.assign(b, { x: 2100, item: Item.Epee, uses: 3 });
    expect(stepWorld(w, []).some((e) => e.e === "ko" && e.v === 1)).toBe(true);
    expect(b).toMatchObject({ lives: 2, act: Act.Dead, item: Item.None });
    expect(run(w, 95).some((e) => e.e === "respawn" && e.p === 1)).toBe(true);
    expect(b.inv).toBeGreaterThan(0);
  });

  it("chacun pour soi : se termine quand il ne reste qu'un survivant", () => {
    const w = world({ lives: 1 }, 3);
    run(w, 90);
    w.fighters[1]!.lastHitter = 0;
    w.fighters[1]!.x = -500;
    w.fighters[2]!.x = -500;
    const ev = stepWorld(w, []);
    expect(ev.some((e) => e.e === "end" && e.winner === 0)).toBe(true);
    expect(w.fighters[0]!.kos).toBe(1);
  });

  it("2 contre 2 : pas de coups entre coéquipiers, l'équipe gagne ensemble", () => {
    const w = duel(40, { mode: "teams", lives: 1 }, 4);
    // Slots 0 et 2 font équipe ; 2 se tient devant 0.
    Object.assign(w.fighters[2]!, { x: 740, face: -1 });
    Object.assign(w.fighters[1]!, { x: 1300 });
    Object.assign(w.fighters[3]!, { x: 1350 });
    run(w, 12, [Btn.Attack]);
    expect(w.fighters[2]!.dmg).toBe(0);
    w.fighters[1]!.x = -600;
    w.fighters[3]!.x = -600;
    stepWorld(w, []);
    expect(w.ended?.team).toBe(0);
  });

  it("vérifie le nombre de joueurs selon le mode", () => {
    expect(theStickGame.canStart!({ mode: "duel" } as never, 3)).toMatch(/1 contre 1/);
    expect(theStickGame.canStart!({ mode: "teams" } as never, 3)).toMatch(/2 contre 2/);
    expect(theStickGame.canStart!({ mode: "ffa" } as never, 3)).toBeNull();
  });

  it("à la fin du temps, classe par vies puis par dégâts", () => {
    const w = world();
    w.endTick = 5;
    w.fighters[0]!.dmg = 80;
    w.fighters[1]!.dmg = 10;
    run(w, 6);
    expect(w.ended?.winner).toBe(1);
  });

  it("donne exactement le même résultat avec la même graine et les mêmes inputs", () => {
    const script = (k: number) => [k % 30 < 15 ? Btn.Right : Btn.Left | (k % 7 === 0 ? Btn.Jump : 0), k % 11 === 0 ? Btn.Attack : k % 13 === 0 ? Btn.Use : Btn.Left];
    const mk = () => createWorld(P(2), { mode: "ffa", lives: 3, roundSec: 180, items: true, arena: "volcan" }, 99);
    const a = mk();
    const b = mk();
    for (let k = 0; k < 1200; k++) {
      stepWorld(a, script(k));
      stepWorld(b, script(k));
    }
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
  });
});
