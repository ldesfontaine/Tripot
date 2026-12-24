import { describe, expect, it } from "vitest";
import { Btn } from "../../binary.js";
import "./flat-ground.js";
import { theStickGame } from "./definition.js";
import { ARENAS, ARENA_IDS } from "./arenas.js";
import { HAZARDS, HAZARD_KINDS, Hz, WARN, beamAt, dangersAt, envAt, falling, hazardPhase } from "./hazards.js";
import { Item, PUNCH, Proj, WEAPONS } from "./items.js";
import { Act, BOW_MAX, HARD, HUGE, MAX_REWIND_TICKS, RUN, TICK_RATE, createWorld, loosen, stepWorld, type BrSettings, type World } from "./sim.js";

const P = (n: number) => Array.from({ length: n }, (_, k) => ({ id: `p${k}`, name: `P${k}`, color: k }));

function world(opts: Partial<BrSettings> = {}, n = 2): World {
  return createWorld(P(n), { mode: "ffa", lives: 3, roundSec: 180, items: false, arena: "banc", ...opts }, 42);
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

describe("TheStick : protection après un retour en jeu", () => {
  it("dure autant pour qui se tait ou joue par à-coups", () => {
    const w = world({}, 3);
    run(w, 90);
    for (const f of w.fighters) f.inv = 60;
    for (let t = 0; t < 59; t++) stepWorld(w, [0, [], t % 4 === 3 ? [0, 0, 0, 0] : []]);
    expect(w.fighters.map((f) => f.inv)).toEqual([1, 1, 1]);
  });
  it("en plein rattrapage, elle ne lâche pas avant la fin", () => {
    for (let off = 5; off < 24; off++) {
      const w = duel();
      w.fighters[1]!.inv = 24;
      for (let t = 1; t < 24; t++) expect(stepWorld(w, [t === off ? Btn.Attack : 0, t % 4 ? [] : [0, 0, 0, 0]]).some((e) => e.e === "hit")).toBe(false);
    }
  });
});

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
    expect(a.vx).toBeLessThanOrEqual(RUN);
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
    Object.assign(a, { x: 640 });
    for (let k = 0; k < 80 && !(a.ground && a.y === 500); k++) stepWorld(w, [Btn.Jump]);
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
    expect(w.fighters[0]!.dmg).toBe(PUNCH.dmg);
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
    expect(tSword).toBeGreaterThan(11);
    expect(sword.fighters[1]!.dmg).toBe(WEAPONS[Item.Epee]!.dmg);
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
    w.items.push(loosen(Item.Poele, a.x, a.y, { id: 99, life: 600 }));
    const ev = stepWorld(w, [Btn.Use]);
    expect(ev.some((e) => e.e === "pick" && e.kind === Item.Poele)).toBe(true);
    expect(a.item).toBe(Item.Poele);
    stepWorld(w, [0]);
    run(w, 12, [0]);
    stepWorld(w, [Btn.Use]);
    expect(a.item).toBe(Item.None);
    // Elle tournoie, retombe, et l'on peut la reprendre avec les usages qui lui restaient.
    const pan = w.items.find((i) => i.kind === Item.Poele)!;
    expect(pan.owner).toBe(0);
    run(w, 200, [0]);
    expect(pan.rest).toBeGreaterThan(0);
    expect(pan.owner).toBe(-1);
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

  it("fait apparaître des objets au sol quand l'option est active", () => {
    const w = world({ items: true });
    run(w, 5 * TICK_RATE + 20);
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

  it("plafonne le rewind à 530 ms", () => {
    expect(MAX_REWIND_TICKS).toBeLessThanOrEqual(Math.round(0.54 * TICK_RATE));
    // Le client prétend voir 55 ticks en arrière : on ne remonte que de 32, où B était déjà loin.
    const w = duel(44);
    const [a, b] = w.fighters;
    for (let k = 0; k < 55; k++) {
      if (k >= 10) b!.x += 6;
      stepWorld(w, [0, 0]);
      b!.vx = 0;
    }
    a!.viewTick = w.tick - 55;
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

/** Un seul bonhomme, posé au sol des Toits, loin de tout. */
function solo(o: Partial<World["fighters"][number]> = {}, opts: Partial<BrSettings> = {}): { w: World; a: World["fighters"][number]; hold: (n: number, b?: number) => void } {
  const w = duel(400, opts);
  const a = w.fighters[0]!;
  Object.assign(w.fighters[1]!, { x: 1250 });
  Object.assign(a, { x: 760, face: 1, ...o });
  return { w, a, hold: (n, b = 0) => void run(w, n, [b, 0]) };
}
/** Plus haut point atteint en tenant Sauter pendant `n` ticks. */
function apex(n: number): number {
  const { w, a } = solo();
  let top = a.y;
  for (let k = 0; k < 60; k++) {
    stepWorld(w, [k < n ? Btn.Jump : 0]);
    top = Math.min(top, a.y);
  }
  return 690 - top;
}

describe("TheStick : contrôles", () => {
  it("lance et arrête la course net, et se retourne sans patiner", () => {
    const { a, hold } = solo();
    hold(6, Btn.Right);
    expect(a.vx).toBe(RUN);
    hold(6);
    expect(a.vx).toBe(0);
    hold(8, Btn.Right);
    hold(9, Btn.Left);
    expect(a.vx).toBe(-RUN);
  });

  it("saute plus ou moins haut selon la durée de l'appui", () => {
    expect(apex(2)).toBeGreaterThan(70);
    expect(apex(2)).toBeLessThan(125);
    expect(apex(30)).toBeGreaterThan(195);
    expect(apex(8)).toBeGreaterThan(apex(2));
  });

  it("laisse sauter juste après un bord, sans dépenser le saut en l'air", () => {
    const { a, hold } = solo({ x: 1335 });
    for (let k = 0; k < 20 && a.ground; k++) hold(1, Btn.Right);
    expect(a.ground).toBe(false);
    hold(3, Btn.Right);
    hold(1, Btn.Right | Btn.Jump);
    expect(a.vy).toBeLessThan(-900);
    expect(a.jumps).toBe(1);
    // Trop tard : c'est le saut en l'air qui sert.
    const late = solo({ x: 1335 });
    for (let k = 0; k < 20 && late.a.ground; k++) late.hold(1, Btn.Right);
    late.hold(10, Btn.Right);
    late.hold(1, Btn.Right | Btn.Jump);
    expect(late.a.jumps).toBe(0);
  });

  it("garde en mémoire un saut et un coup demandés juste avant l'atterrissage ou la fin d'un geste", () => {
    const { a, hold } = solo({ y: 640, vy: 900, ground: false, jumps: 0, coyote: 0 });
    hold(1, Btn.Jump);
    expect(a.vy).toBeGreaterThan(0);
    hold(5, Btn.Jump);
    expect(a.vy).toBeLessThan(0);
    const b = solo();
    b.hold(1, Btn.Attack);
    b.hold(10);
    b.hold(1, Btn.Attack); // le premier coup n'est pas fini
    expect(b.a.actT).toBeGreaterThan(9);
    b.hold(4);
    expect(b.a.act).toBe(Act.Attack);
    expect(b.a.actT).toBeLessThan(5);
  });

  it("frappe du côté où l'on pousse, même en se retournant au même instant", () => {
    const { a, hold } = solo({ face: 1 });
    hold(1, Btn.Left | Btn.Attack);
    expect(a.face).toBe(-1);
    expect(a.act).toBe(Act.Attack);
  });

  it("descend d'une plateforme fine sur un simple appui, et se pose sur la suivante", () => {
    const { a, hold } = solo({ x: 800, y: 340 });
    hold(2);
    hold(1, Btn.Down);
    hold(20);
    expect(a.y).toBeGreaterThan(360);
    const { a: b, hold: go } = solo({ x: 640, y: 500 });
    go(1, Btn.Down);
    go(40);
    expect(b.y).toBe(690);
  });

  it("dirige sa chute, tombe plus vite avec Bas", () => {
    const fall = (b: number) => {
      const { w, a } = solo({ x: 800, y: 200, ground: false });
      let k = 0;
      for (; k < 90 && !a.ground; k++) stepWorld(w, [b]);
      return { k, x: a.x };
    };
    expect(fall(Btn.Down).k).toBeLessThan(fall(0).k + 12);
    expect(fall(Btn.Right).x).toBeGreaterThan(860);
  });

  it("deux coups portés au même tick touchent tous les deux", () => {
    const w = duel(44);
    const ev = run(w, 12, [Btn.Attack, Btn.Attack]);
    expect(ev.filter((e) => e.e === "hit")).toHaveLength(2);
  });

  it("marque un court arrêt à l'impact, puis éjecte", () => {
    const w = duel();
    const v = w.fighters[0]!;
    // Bornées : un coup qui ne vient pas doit faire échouer le test, pas le faire tourner sans fin.
    for (let k = 0; k < 120 && !v.stop; k++) stepWorld(w, [0, Btn.Attack]);
    expect(v.stop).toBeGreaterThan(0);
    const x = v.x;
    expect(v.stop).toBeGreaterThanOrEqual(3);
    run(w, v.stop);
    expect(v.x).toBe(x);
    run(w, 3);
    expect(v.x).toBeLessThan(x - 8);
  });

  it("ne laisse personne enfermé dans une série de coups", () => {
    const w = duel();
    const v = w.fighters[0]!;
    const stuns: number[] = [];
    for (let k = 0; k < 5; k++) {
      Object.assign(v, { x: w.fighters[1]!.x - 40, y: 690, dmg: 0 });
      Object.assign(w.fighters[1]!, { act: Act.Free, cd: 0, stop: 0 });
      stepWorld(w, [0, 0]);
      let struck = false;
      for (let q = 0; q < 240 && !struck; q++) {
        struck = stepWorld(w, [0, Btn.Attack]).some((e) => e.e === "hit");
        if (!struck) Object.assign(v, { x: w.fighters[1]!.x - 40, y: 690 });
      }
      expect(struck).toBe(true);
      stuns.push(v.actT);
    }
    expect(stuns[1]).toBeGreaterThanOrEqual(stuns[0]! - 1);
    expect(stuns[4]).toBeLessThan(stuns[1]! * 0.65);
  });

  it("montre qu'un coup est sans effet sur une cible protégée", () => {
    const w = duel();
    w.fighters[0]!.inv = 60;
    const ev = run(w, 12, [0, Btn.Attack]);
    expect(ev.some((e) => e.e === "clang")).toBe(true);
    expect(w.fighters[0]!.dmg).toBe(0);
  });
});

describe("TheStick : nouveaux objets", () => {
  const armed = (item: number, gap = 60, uses = 5) => {
    const w = duel(gap);
    Object.assign(w.fighters[0]!, { item, uses });
    return { w, a: w.fighters[0]!, b: w.fighters[1]! };
  };

  it("le parapluie fait planer et renvoie les tirs reçus de face", () => {
    const drop = (item: number) => {
      const { w, a } = solo({ item, uses: 5, y: 100, ground: false, jumps: 0, coyote: 0 });
      run(w, 30, [Btn.Jump]);
      return a.y;
    };
    expect(drop(Item.Parapluie)).toBeLessThan(drop(Item.None) - 150);
    const { w, a, b } = armed(Item.Parapluie, 300);
    w.projectiles.push({ id: 99, kind: Proj.Fleche, item: Item.Arc, owner: 1, x: 760, y: 640, vx: -900, vy: 0, life: 100, power: 1, hits: 0, on: -1 });
    const ev = run(w, 40);
    expect(ev.some((e) => e.e === "clang")).toBe(true);
    expect(a.dmg).toBe(0);
    expect(b.dmg).toBeGreaterThan(0);
  });

  it("le grappin ramène l'autre, ou tire le lanceur vers le décor", () => {
    const { w, a, b } = armed(Item.Grappin, 380, 3);
    const gap = b.x - a.x;
    run(w, 1, [Btn.Attack]);
    run(w, 45, [0]);
    expect(b.x - a.x).toBeLessThan(gap - 120);
    expect(a.uses).toBe(2);
    const up = solo({ item: Item.Grappin, uses: 3, x: 1000, y: 690 });
    up.w.fighters[0]!.face = 1;
    stepWorld(up.w, [Btn.Attack]);
    const x = up.a.x;
    run(up.w, 14, [0]);
    expect(up.a.x).toBeGreaterThan(x + 40); // la cheminée est à 1080
    expect(up.a.uses).toBe(2);
  });

  it("le poisson gifle vite et fait lâcher ce qu'on tient, sans que l'objet revienne blesser", () => {
    const { w, b } = armed(Item.Poisson, 44, 9);
    Object.assign(b, { item: Item.Epee, uses: 8 });
    const ev = run(w, 12, [Btn.Attack]);
    expect(b.item).toBe(Item.None);
    expect(b.dmg).toBe(WEAPONS[Item.Poisson]!.dmg);
    expect(w.items.some((i) => i.kind === Item.Epee && i.uses === 8)).toBe(true);
    expect(ev.some((e) => e.e === "disarm")).toBe(true);
  });

  it("la bombe colle à qui elle touche, le suit, puis explose ; au sol, elle reste où elle est", () => {
    const { w, b } = armed(Item.Bombe, 200, 1);
    run(w, 1, [Btn.Attack]);
    run(w, 25, [0]);
    const p = w.projectiles[0]!;
    expect(p).toMatchObject({ kind: Proj.Collee, on: 1 });
    Object.assign(b, { x: 1000 });
    run(w, 2, [0]);
    expect(Math.abs(p.x - 1000)).toBeLessThan(8);
    expect(run(w, 80, [0]).some((e) => e.e === "boom")).toBe(true);
    expect(b.dmg).toBeGreaterThan(5);
    const floor = armed(Item.Bombe, 600, 1);
    run(floor.w, 60, [Btn.Attack]);
    expect(floor.w.projectiles[0]).toMatchObject({ kind: Proj.Collee, on: -1 });
  });

  it("le canon frappe fort et renvoie son tireur ; vers le bas, il fait sauter", () => {
    const { w, a, b } = armed(Item.Canon, 260, 3);
    const x = a.x;
    const ev = run(w, 16, [Btn.Attack]);
    expect(ev.some((e) => e.e === "hit" && e.v === 1 && e.kb > 500)).toBe(true);
    expect(a.x).toBeLessThan(x - 60);
    expect(a.uses).toBe(2);
    expect(b.dmg).toBeGreaterThan(10);
    const up = solo({ item: Item.Canon, uses: 3, y: 500, ground: false, vy: 200, jumps: 0, coyote: 0 });
    run(up.w, 2, [Btn.Down | Btn.Attack]);
    expect(up.a.vy).toBeLessThan(-900);
  });

  it("le boomerang touche à l'aller, revient, et se rattrape", () => {
    const { w, a, b } = armed(Item.Boomerang, 220, 6);
    Object.assign(a, { x: 600 });
    Object.assign(b, { x: 820 });
    stepWorld(w, [Btn.Attack]);
    expect(a.item).toBe(Item.None);
    const ev = run(w, 24, [0]);
    expect(ev.some((e) => e.e === "hit" && e.v === 1)).toBe(true);
    Object.assign(b, { x: 1250 });
    for (let k = 0; k < 120 && !a.item; k++) stepWorld(w, [0]);
    expect(a.item).toBe(Item.Boomerang);
  });

  it("l'échasse rebondit sans fin et écrase les têtes", () => {
    const { w, a, b } = armed(Item.Pogo, 300, 14);
    const ev = run(w, 120);
    expect(ev.filter((e) => e.e === "bounce").length).toBeGreaterThan(1);
    Object.assign(a, { x: b.x, y: b.y - 150, vy: 0, item: Item.Pogo, uses: 10 });
    expect(run(w, 40).some((e) => e.e === "hit" && e.v === 1)).toBe(true);
  });

  it("le chapeau échange les places", () => {
    const { w, a, b } = armed(Item.Chapeau, 200, 1);
    const [xa, xb] = [a.x, b.x];
    run(w, 1, [Btn.Attack]);
    const ev = run(w, 40);
    expect(ev.some((e) => e.e === "swap")).toBe(true);
    expect(Math.abs(a.x - xb)).toBeLessThan(40);
    expect(Math.abs(b.x - xa)).toBeLessThan(40);
  });

  it("l'enclume rend lourd : lent, presque impossible à projeter, et terrible de haut", () => {
    const { w, a, b } = armed(Item.Enclume, 300, 1);
    run(w, 30, [Btn.Right]);
    expect(a.vx).toBeLessThan(RUN * 0.6);
    Object.assign(b, { x: 1240 });
    Object.assign(a, { x: 1248, y: 250, vy: 0, vx: 0, ground: false });
    const ev = run(w, 40, [0]);
    expect(ev.some((e) => e.e === "hit" && e.v === 1 && e.kb > 500)).toBe(true);
    expect(a.item).toBe(Item.None);
  });
});

describe("TheStick : événements", () => {
  const during = (kind: number, roll = 1, arena = "banc") => {
    const w = world({ arena, lives: 9 });
    run(w, 60, [0, 0]);
    for (const f of w.fighters) f.inv = 0;
    w.hazard = { kind, from: w.tick, roll };
    return w;
  };

  it("neuf événements, tous annoncés une seconde avant, courts, et sans danger pendant l'annonce", () => {
    expect(HAZARD_KINDS.length).toBeGreaterThanOrEqual(8);
    for (const kind of HAZARD_KINDS)
      for (const id of ARENA_IDS) {
        const hz = { kind, from: 100, roll: 12345 };
        const calm = envAt(ARENAS[id]!, null, 130, 130);
        for (let t = 0; t < WARN; t++) expect(dangersAt(ARENAS[id]!, hz, 100 + t)).toEqual([]);
        expect(envAt(ARENAS[id]!, hz, 130, 130), `${id} ${kind}`).toEqual(calm);
        expect(hazardPhase(hz, 100 + WARN).on).toBe(true);
        expect(HAZARDS[kind]!.active).toBeLessThanOrEqual(5 * TICK_RATE);
      }
  });

  it("un à la fois, jamais deux fois le même de suite ; « beaucoup » en donne plus, « aucun » n'en donne pas", () => {
    const count = (events: BrSettings["events"]) => {
      const w = world({ events, lives: 9, roundSec: 600 });
      const seen: number[] = [];
      let from = -1;
      for (let k = 0; k < 90 * TICK_RATE; k++) {
        stepWorld(w, [0, 0]);
        if (w.hazard && w.hazard.from !== from) {
          from = w.hazard.from;
          seen.push(w.hazard.kind);
        }
      }
      for (let k = 1; k < seen.length; k++) expect(seen[k]).not.toBe(seen[k - 1]);
      return seen.length;
    };
    const [none, some, many] = [count("aucun"), count("normal"), count("beaucoup")];
    expect(none).toBe(0);
    expect(some).toBeGreaterThanOrEqual(5);
    expect(many).toBeGreaterThan(some * 1.3);
  });

  it("coup de vent : il pousse surtout en l'air", () => {
    const w = during(Hz.Vent);
    run(w, WARN + 30, [0, 0]);
    const [f, g] = w.fighters as [World["fighters"][0], World["fighters"][0]];
    Object.assign(f, { x: 800, y: 100, vx: 0, vy: 0, ground: false });
    Object.assign(g, { x: 800, y: 690, vx: 0, vy: 0, ground: true });
    run(w, 20, [0, 0]);
    expect(f.x).toBeGreaterThan(860);
    expect(Math.abs(g.x - 800)).toBeLessThan(40);
  });

  it("plateforme qui s'écroule : jamais la plus grande, elle tombe puis reprend sa place", () => {
    for (const id of ARENA_IDS)
      for (let roll = 0; roll < 40; roll++) {
        const a = ARENAS[id]!;
        const i = falling(a, { kind: Hz.Eboulement, from: 0, roll });
        if (i < 0) continue;
        const rest = a.solids.filter((s, k) => k !== i && !s.drag && !s.bounce && !a.fragile?.includes(k));
        expect(rest.length, id).toBeGreaterThan(0);
      }
    const hz = { kind: Hz.Eboulement, from: 0, roll: 4 };
    const i = falling(ARENAS.banc!, hz);
    const y = (t: number) => envAt(ARENAS.banc!, hz, t, 0).solids[i]!.y;
    const home = ARENAS.banc!.solids[i]!.y;
    expect(y(WARN + 60)).toBeGreaterThan(home + 1000);
    expect(y(WARN + HAZARDS[hz.kind]!.active - 1)).toBeLessThan(home + 5);
    for (let t = 1; t < WARN + 400; t++) expect(Math.abs(y(t) - y(t - 1))).toBeLessThan(60 + 1400 * (t > WARN + 200 && t < WARN + 232 ? 1 : 0));
  });

  it("pluie d'objets : elle arme tout le monde et ne dure pas", () => {
    const w = during(Hz.Averse);
    run(w, WARN + 131, [0, 0]);
    expect(w.items.length).toBeGreaterThanOrEqual(6);
    run(w, 700, [0, 0]);
    expect(w.items).toHaveLength(0);
  });

  it("plus rien ne pèse : on saute bien plus haut", () => {
    const top = (kind: number) => {
      const w = during(kind);
      run(w, WARN, [0, 0]);
      const f = w.fighters[0]!;
      Object.assign(f, { x: 800, y: 690, vx: 0, vy: 0, ground: true });
      let y = 690;
      for (let k = 0; k < 90; k++) (stepWorld(w, [Btn.Jump, 0]), (y = Math.min(y, f.y)));
      return 690 - y;
    };
    expect(top(Hz.Plume)).toBeGreaterThan(top(Hz.Noir) * 1.7);
  });

  it("verglas et sol qui rebondit : on ne s'arrête plus, on ne se pose plus", () => {
    const ice = during(Hz.Verglas);
    run(ice, WARN, [0, 0]);
    const f = ice.fighters[0]!;
    Object.assign(f, { x: 700, y: 690, vx: 400, vy: 0, ground: true });
    run(ice, 20, [0, 0]);
    expect(f.vx).toBeGreaterThan(150);
    const hop = during(Hz.Rebond);
    run(hop, WARN + 2, [0, 0]);
    expect(run(hop, 120, [0, 0]).filter((e) => e.e === "bounce" && e.p === 0).length).toBeGreaterThan(1);
  });

  it("la poutre géante touche une fois qui reste là, et passe sous qui saute", () => {
    const hits = (keys: number) => {
      const w = during(Hz.Traverse);
      const f = w.fighters[0]!;
      let n = 0;
      for (let k = 0; k < WARN + 230; k++) {
        const b = beamAt(ARENAS.banc!, w.hazard ?? { kind: Hz.Traverse, from: 0, roll: 1 }, w.tick);
        if (f.act !== Act.Stun && !n) Object.assign(f, { x: 800, vx: 0 });
        const near = b.x + 260 > 715 && b.x < 830;
        n += stepWorld(w, [near ? keys : 0, 0]).filter((e) => e.e === "hit" && e.v === 0).length;
      }
      return n;
    };
    expect(hits(0)).toBe(1);
    expect(hits(Btn.Jump)).toBe(0);
  });

  it("au ralenti : deux fois et demie plus lent, pour les corps, les objets et les gestes, sans perdre un appui", () => {
    const fall = (kind: number) => {
      const w = during(kind);
      run(w, WARN, [0, 0]);
      const f = w.fighters[0]!;
      Object.assign(f, { x: 800, y: -200, vx: 0, vy: 0, ground: false });
      w.items = [loosen(Item.Epee, 700, -200, { id: 9 })];
      run(w, 40, [0, 0]);
      return [f.y + 200, w.items[0]!.y + 200];
    };
    const [fast, slow] = [fall(Hz.Noir), fall(Hz.Ralenti)];
    for (const k of [0, 1]) expect(fast[k]! / slow[k]!).toBeGreaterThan(4); // la distance va comme le carré du temps
    for (const k of [0, 1]) expect(fast[k]! / slow[k]!).toBeLessThan(9);
    const w = during(Hz.Ralenti);
    run(w, WARN, [0, 0]);
    const f = w.fighters[0]!;
    for (let wait = 0; wait < 5; wait++) {
      Object.assign(f, { act: Act.Free, actT: 0, cd: 0, hitBuf: 0, item: Item.Poele, uses: 3, prevButtons: 0 });
      run(w, wait, [0, 0]);
      run(w, 6, [Btn.Use, 0]);
      expect(f.item, `décalage ${wait}`).toBe(Item.None);
    }
  });
});

describe("TheStick : la force se lit", () => {
  /** Un coup de poing sur quelqu'un à `dmg` ; rend l'événement et les ticks d'arrêt de chacun. */
  const blow = (dmg: number, item = 0, lives = 3) => {
    const w = duel(44, { lives });
    const [a, v] = w.fighters as [World["fighters"][0], World["fighters"][0]];
    Object.assign(a, { item, uses: item ? 9 : 0 });
    v.dmg = dmg;
    for (let k = 0; k < 40; k++) {
      const hit = stepWorld(w, [k === 0 ? Btn.Attack : 0, 0]).find((e) => e.e === "hit");
      if (hit?.e === "hit") return { hit, stop: a.stop, held: v.stop, w, v };
    }
    throw new Error("raté");
  };

  it("un coup faible, un fort et un qui éjecte ne s'arrêtent pas autant et n'envoient pas aussi loin", () => {
    const [weak, hard, huge] = [blow(0), blow(45), blow(110)];
    expect(weak.hit.kb).toBeLessThan(HARD);
    expect(hard.hit.kb).toBeGreaterThan(HARD);
    expect(huge.hit.kb).toBeGreaterThan(HUGE);
    expect(weak.stop).toBeLessThan(hard.stop);
    expect(hard.stop).toBeLessThan(huge.stop);
    expect(weak.stop).toBeLessThanOrEqual(7);
  });

  it("un KO joué d'avance suspend la victime, plus longtemps s'il finit la manche, et elle sort vraiment", () => {
    expect(blow(0).hit.fatal).toBe(0);
    for (const lives of [3, 1]) {
      const { hit, held, w, v } = blow(260, Item.Epee, lives);
      expect(hit.fatal).toBe(lives === 1 ? 2 : 1);
      expect(held).toBeGreaterThanOrEqual(lives === 1 ? 25 : 15);
      const ev = run(w, 160, [0, Btn.Jump | Btn.Left]);
      expect(ev.some((e) => e.e === "ko" && e.v === v.slot)).toBe(true);
    }
  });

  it("frappe celui qui est au contact, même passé dans son dos, sauf si l'on pousse ailleurs", () => {
    const back = (keys: number) => {
      const w = duel(44);
      Object.assign(w.fighters[0]!, { x: 760, face: 1 });
      Object.assign(w.fighters[1]!, { x: 716 });
      return run(w, 10, [keys]).some((e) => e.e === "hit" && e.a === 0);
    };
    expect(back(Btn.Attack)).toBe(true);
    expect(back(Btn.Attack | Btn.Right)).toBe(false);
  });

  it("Frapper ramasse l'objet à ses pieds, puis frappe avec", () => {
    const w = duel(300);
    const a = w.fighters[0]!;
    w.items.push(loosen(Item.Epee, a.x + 10, a.y, { id: 99, life: 600 }));
    stepWorld(w, [Btn.Attack]);
    expect(a.item).toBe(Item.Epee);
    expect(a.act).toBe(Act.Free);
    run(w, 5, [Btn.Attack]);
    expect(a.act).toBe(Act.Free); // la touche est restée tenue : ce n'est pas un second appui
    run(w, 2, [0]);
    run(w, 2, [Btn.Attack]);
    expect(a.act).toBe(Act.Attack);
  });
});

describe("TheStick : se rattraper", () => {
  const fall = (x: number, y: number, over: Partial<World["fighters"][0]> = {}) => {
    const w = world({ arena: "chantier", lives: 9 });
    run(w, 60, [0, 0]);
    const f = w.fighters[0]!;
    Object.assign(f, { x, y, vx: 0, vy: 120, ground: false, act: Act.Free, inv: 0, cd: 0, jumps: 0, face: 1, ...over });
    return { w, f };
  };

  it("poussé vers le rebord, il s'agrippe, remonte en sautant, et ne tient pas toujours", () => {
    const edge = ARENAS.chantier!.solids[0]!;
    const { w, f } = fall(edge.x - 24, edge.y + 40);
    run(w, 14, [Btn.Right, 0]);
    expect(f.act).toBe(Act.Hang);
    expect(f.jumps).toBe(1);
    stepWorld(w, [Btn.Right | Btn.Jump, 0]);
    run(w, 40, [Btn.Right | Btn.Jump, 0]);
    expect(f.ground).toBe(true);
    const tired = fall(edge.x - 24, edge.y + 40);
    run(tired.w, 14, [Btn.Right, 0]);
    run(tired.w, 130, [0, 0]);
    expect(tired.f.act).not.toBe(Act.Hang);
  });

  it("ne s'agrippe pas quand il s'éloigne, ni quand il tient Bas", () => {
    const edge = ARENAS.chantier!.solids[0]!;
    for (const keys of [Btn.Left, Btn.Right | Btn.Down]) {
      const { w, f } = fall(edge.x - 20, edge.y + 40);
      run(w, 14, [keys, 0]);
      expect(f.act).not.toBe(Act.Hang);
    }
  });

  it("tient une chaîne en gardant Haut, et suit son balancement", () => {
    const { w, f } = fall(0, 0);
    const rope = () => envAt(ARENAS.chantier!, null, w.tick, w.wheel).ropes![0]!;
    const r = rope();
    const q = 0.8;
    Object.assign(f, { x: r.x0 + (r.x1 - r.x0) * q, y: r.y0 + (r.y1 - r.y0) * q + 84, vy: 0, vx: 0 });
    run(w, 3, [Btn.Up, 0]);
    expect(f.act).toBe(Act.Hang);
    const x = f.x;
    run(w, 60, [0, 0]);
    expect(f.act).toBe(Act.Hang);
    expect(Math.abs(f.x - x)).toBeGreaterThan(40);
  });

  it("la poutrelle qui balance assomme qui se trouve devant, et porte qui est dessus", () => {
    const { w, f } = fall(0, 0);
    let hit = 0;
    for (let k = 0; k < 300 && !hit; k++) {
      const s = envAt(ARENAS.chantier!, null, w.tick, w.wheel).solids[3]!;
      const dir = Math.sign(s.dx!) || 1;
      Object.assign(f, { x: dir > 0 ? s.x + s.w + 6 : s.x - 6, y: s.y + 50, vy: 0, vx: 0, act: Act.Free, inv: 0, cd: 9 });
      hit = stepWorld(w, [0, 0]).filter((e) => e.e === "hit" && e.v === 0).length;
    }
    expect(hit).toBe(1);
  });

  it("se relever rend intouchable un instant", () => {
    const { w, f } = fall(700, 710, { act: Act.Stun, actT: 3, ground: true, vy: 0 });
    run(w, 4, [0, 0]);
    expect(f.act).toBe(Act.Free);
    expect(f.inv).toBeGreaterThan(8);
  });
});
