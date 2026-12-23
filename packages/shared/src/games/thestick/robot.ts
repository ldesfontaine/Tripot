import { Btn } from "../../binary.js";
import type { Solid } from "./arenas.js";
import { BEAM, Hz, WARN, beamAt, falling, hazardPhase, type Hazard } from "./hazards.js";
import { HEAVY, Item, THROWN, WEAPONS } from "./items.js";
import { arenaOf } from "./arenas.js";
import { Act, BOW_MAX, type Fighter } from "./sim.js";

/*
 * Robot de combat : mesures d'équilibre, essais réseau, endurance, playtests. Il ne voit que ce qu'un
 * joueur voit et ne fait que tenir des touches. Pas exporté par le paquet : le jeu n'en a pas besoin.
 */

type Seen = Pick<Fighter, "slot" | "x" | "y" | "vx" | "vy" | "face" | "ground" | "jumps" | "act" | "item" | "uses" | "charge" | "lives" | "inv">;

export interface RobotView {
  arena: string;
  tick: number;
  solids: readonly Solid[];
  hazard: Hazard | null;
  /** Dalles fragiles : tick où chacune s'est fissurée. */
  cracks?: readonly number[];
  fighters: readonly Seen[];
  /** Objets au sol. */
  items: readonly { kind: number; x: number; y: number }[];
  friends: (a: number, b: number) => boolean;
}

export interface RobotMind {
  /** Hasard propre au robot (0 à 1). */
  random: () => number;
  /** 0 : fonce ; 1 : va d'abord chercher les objets. */
  greed: number;
  /** Chance de réagir à temps à un événement annoncé. */
  caution: number;
}

/** Un sol qui file n'en est pas un. */
const firm = (s: Solid): boolean => !s.drag;
const top = (s: Solid, x: number): boolean => x > s.x - 12 && x < s.x + s.w + 12;

/** Touches à tenir à ce tick. `prev` : celles du tick d'avant (une touche ne se represse qu'après l'avoir lâchée). */
export function robotKeys(v: RobotView, slot: number, prev: number, mind: RobotMind): number {
  const me = v.fighters[slot];
  if (!me || me.act === Act.Dead) return 0;
  const tap = (b: number) => (prev & b ? 0 : b);
  // Suspendu : un instant pour viser, puis il remonte.
  if (me.act === Act.Hang) return (me.x < 800 ? Btn.Right : Btn.Left) | (mind.random() < 0.12 ? tap(Btn.Jump) : 0);
  const toward = (x: number, slack = 8) => (x > me.x + slack ? Btn.Right : x < me.x - slack ? Btn.Left : 0);
  /** Monter : appuyer, tenir tant que ça monte, relâcher pour pouvoir ressauter. */
  const climb = () => (me.vy < -120 && prev & Btn.Jump ? Btn.Jump : tap(Btn.Jump));

  // 1. Au-dessus du vide : revenir, en gardant le saut en l'air pour la fin.
  // Une dalle déjà bien fissurée ne compte plus comme un sol : on la quitte.
  const arena = arenaOf(v);
  const doomed = (k: number): boolean => {
    const c = v.cracks?.[arena.fragile?.indexOf(k) ?? -1];
    return !!c && v.tick - c > 18;
  };
  const solids = v.solids.filter((s, k) => firm(s) && !doomed(k));
  if (me.ground && v.solids.some((s, k) => doomed(k) && top(s, me.x) && Math.abs(s.y - me.y) < 4)) {
    const near = solids.filter((s) => s.y < 3000).sort((a, b) => gap(a, me) - gap(b, me))[0];
    if (near) return toward(Math.max(near.x + 40, Math.min(near.x + near.w - 40, me.x)), 2) | climb();
  }
  const below = solids.filter((s) => top(s, me.x) && s.y >= me.y - 4);
  if (!me.ground && !below.length) {
    // Ce qu'on peut encore atteindre : l'élan actuel, plus un saut en l'air s'il en reste un.
    const rise = (me.vy < 0 ? me.vy ** 2 / 6200 : 0) + (me.jumps > 0 ? 145 : 0);
    const reach = solids.filter((s) => s.y > me.y - rise);
    const near = [...(reach.length ? reach : solids)].sort((a, b) => gap(a, me) - gap(b, me))[0]!;
    const x = Math.max(near.x + 26, Math.min(near.x + near.w - 26, me.x));
    const far = Math.max(0, near.x - me.x, me.x - near.x - near.w);
    // Le saut en l'air au dernier moment utile : plus haut, on le gâche.
    const now = me.vy > 0 && me.y > near.y - Math.min(130, far * 0.6) - 8;
    return toward(x, 2) | (now || (me.vy < 0 && prev & Btn.Jump) ? climb() : 0);
  }

  // 2. Un événement annoncé : s'en écarter, si on l'a vu.
  const dodge = avoid(v, me, mind, climb, toward);
  if (dodge !== null) return dodge;

  const foes = v.fighters.filter((f) => f.slot !== slot && f.act !== Act.Dead && f.lives > 0 && !v.friends(slot, f.slot));
  const foe = foes.sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];

  // 3. Un objet à portée, les mains vides.
  if (!me.item) {
    const it = v.items.filter((i) => i.kind < HEAVY && Math.abs(i.x - me.x) < 160 + mind.greed * 420 && Math.abs(i.y - me.y) < 260).sort((a, b) => Math.abs(a.x - me.x) - Math.abs(b.x - me.x))[0];
    if (it) {
      if (Math.abs(it.x - me.x) < 26 && Math.abs(it.y - me.y) < 34) return tap(Btn.Use);
      return toward(it.x) | (it.y < me.y - 50 && Math.abs(it.x - me.x) < 170 ? climb() : 0) | (it.y > me.y + 50 && Math.abs(it.x - me.x) < 60 && me.ground ? tap(Btn.Down) : 0);
    }
  }
  if (!foe) return 0;
  const dx = foe.x - me.x;
  const dy = foe.y - me.y;
  const dist = Math.abs(dx);
  const face = dx > 0 ? Btn.Right : Btn.Left;
  const level = Math.abs(dy) < 62;
  /** Y a-t-il de quoi se poser plus bas ? Sinon, on ne descend pas. */
  const floor = solids.some((s) => top(s, me.x) && s.y > me.y + 20);

  // 4. Le bon usage de chaque objet.
  if (me.item === Item.Arc) {
    if (me.act === Act.Charge) return me.charge >= BOW_MAX * 0.8 && (level || mind.random() < 0.02) ? face : Btn.Attack | (dist < 90 ? 0 : face);
    if (dist > 230 && level) return face | tap(Btn.Attack);
  } else if (me.item === Item.Canon || me.item === Item.Grappin || me.item === Item.Boomerang) {
    if (dist > 70 && dist < (me.item === Item.Canon ? 460 : 380) && level && foe.inv === 0 && mind.random() < 0.16) return face | tap(Btn.Attack);
  } else if (me.item === Item.Enclume) {
    if (dy > 90 && dist < 40 && floor) return Btn.Down;
    if (mind.random() < 0.004) return tap(Btn.Use);
  } else if (THROWN[me.item]) {
    if (dist < 380 && dist > 40 && level && mind.random() < 0.2) return face | tap(Btn.Attack);
  }

  // 5. Aller au contact et frapper.
  // Une caisse ou un tonneau entre eux deux : il l'envoie dans les jambes de l'autre.
  const crate = v.items.find((i) => i.kind >= HEAVY && Math.abs(i.y - me.y + 20) < 40 && (i.x - me.x) * Math.sign(dx) > 0 && Math.abs(i.x - me.x) < 60);
  if (crate && dist < 520 && Math.abs(dy) < 120 && !me.item && mind.random() < 0.4) return face | tap(Btn.Attack);
  const reach = me.item === Item.Gant ? 125 : (WEAPONS[me.item]?.box.w ?? 52) + 14;
  const ledge = me.ground && Math.abs(me.vx) > 200 && !solids.some((s) => top(s, me.x + Math.sign(me.vx) * 130) && s.y >= me.y - 90);
  if (dist < reach && level && foe.inv === 0 && !ledge && mind.random() < 0.55) return face | tap(Btn.Attack);
  if (dist < 46 && dy < -50 && dy > -150 && foe.inv === 0 && mind.random() < 0.5) return Btn.Up | tap(Btn.Attack);
  let keys = dist > reach * 0.7 ? face : 0;
  // L'un au-dessus de l'autre : un pas de côté, sinon chacun attend l'autre.
  if (dist < 30 && Math.abs(dy) > 70 && me.ground) keys |= ((v.tick >> 6) + slot) & 1 ? Btn.Left : Btn.Right;
  // Le saut reste tenu tant qu'il monte : relâché, il serait écourté.
  if (dy < -70 && (me.ground || me.vy > 0 || prev & Btn.Jump) && dist < 320) keys |= climb();
  else if (me.ground && mind.random() < 0.012) keys |= tap(Btn.Jump);
  if (dy > 70 && me.ground && dist < 240 && floor) keys |= tap(Btn.Down);
  // Ne pas courir dans le vide en poursuivant quelqu'un.
  const ahead = me.x + Math.sign(dx) * 70;
  if (me.ground && keys & (Btn.Left | Btn.Right) && !solids.some((s) => top(s, ahead) && s.y >= me.y - 90)) {
    const there = solids.some((s) => [180, 260, 340].some((d) => top(s, me.x + Math.sign(dx) * d)) && s.y > me.y - 190);
    keys = there ? keys | climb() : 0;
  }
  return keys;
}

/** Distance à un appui, élan compris : on ne change pas d'avis en plein vol. */
const gap = (s: Solid, f: Seen): number => Math.max(0, s.x - f.x - f.vx * 0.3, f.x + f.vx * 0.3 - s.x - s.w) + Math.abs(s.y - f.y) * 0.35 + (s.bounce ? 40 : 0);

function avoid(v: RobotView, me: Seen, mind: RobotMind, climb: () => number, toward: (x: number, slack?: number) => number): number | null {
  const hz = v.hazard;
  if (!hz) return null;
  // Attentif ou non : décidé une fois par événement et par joueur.
  if (((hz.roll * 31 + me.slot * 977) % 100) / 100 >= mind.caution) return null;
  const { t, on } = hazardPhase(hz, v.tick);
  if (!on && t < WARN * 0.4) return null;
  const arena = arenaOf(v);
  if (hz.kind === Hz.Traverse) {
    const b = beamAt(arena, hz, v.tick);
    const near = b.dir > 0 ? me.x - b.x - BEAM.w : b.x - me.x;
    if (Math.abs(me.y - b.y - 58) < 70 && near > -BEAM.w - 40 && near < 190) return climb();
  }
  if (hz.kind === Hz.Eboulement && t < WARN + 30) {
    const s = arena.solids[falling(arena, hz)];
    if (s && me.ground && Math.abs(me.y - s.y) < 4 && me.x > s.x - 20 && me.x < s.x + s.w + 20) return toward(800, 30) | (mind.random() < 0.1 ? climb() : 0);
  }
  if (hz.kind === Hz.Vent && on && !me.ground) return toward(800, 200);
  return null;
}
