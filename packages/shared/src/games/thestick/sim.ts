import { Btn } from "../../binary.js";

/*
 * Simulation de TheStick : brawler 2D de profil, uniquement des bonshommes bâtons.
 * Pas fixe de 60 Hz, déterministe à graine égale. Le serveur l'exécute pour tout le monde ;
 * le client exécute stepFighter() pour prédire son propre bonhomme.
 * Unités : pixels, y vers le bas, vitesses en px/s.
 */

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
export const ARENA_W = 1600;
export const ARENA_H = 900;
/** Hors de ces limites : KO. */
export const BLAST = { left: -320, right: ARENA_W + 320, top: -700, bottom: ARENA_H + 260 };

export const BODY_W = 34;
export const BODY_H = 78;
const GRAVITY = 2600;
const MAX_FALL = 1300;
const FAST_FALL = 1900;
const RUN = 430;
const GROUND_ACCEL = 4200;
const AIR_ACCEL = 2300;
const FRICTION = 3200;
const JUMP_V = 1050;
const AIR_JUMP_V = 900;
const RESPAWN_TICKS = 90;
const RESPAWN_INV = 120;
const ITEM_LIFE = 14 * TICK_RATE;
/** Arc : charge maximale (1,5 s). */
export const BOW_MAX = 90;
/** Compensation de latence : on ne remonte jamais plus loin que 250 ms. */
export const MAX_REWIND_TICKS = 15;
const HISTORY = 24;

export const Act = { Free: 0, Attack: 1, Charge: 2, Stun: 3, Dead: 4 } as const;
export type ActKind = (typeof Act)[keyof typeof Act];

/** Objets ramassables. */
export const Item = { None: 0, Arc: 1, Epee: 2, Poele: 3, Gant: 4, Banane: 5, Petard: 6 } as const;
export const ITEM_NAMES: Record<number, string> = {
  1: "Arc",
  2: "Épée",
  3: "Poêle",
  4: "Gant à ressort",
  5: "Banane",
  6: "Pétard",
};
/** Nombre d'utilisations d'un objet ramassé. */
const ITEM_USES: Record<number, number> = { 1: 5, 2: 8, 3: 10, 4: 6, 5: 1, 6: 1 };

/** Projectiles et pièges. */
export const Proj = { Fleche: 1, Banane: 2, Pelure: 3, Petard: 4, Objet: 5 } as const;

export interface AttackDef {
  startup: number;
  active: number;
  total: number;
  /** Boîte de frappe relative aux pieds, x orienté vers l'avant. */
  box: { x: number; y: number; w: number; h: number };
  dmg: number;
  base: number;
  growth: number;
  /** Angle d'éjection en degrés (90 = vers le haut). */
  angle: number;
}

/** Frappes à mains nues : de côté (gauche ou droite) et vers le haut. */
const PUNCH: AttackDef = { startup: 4, active: 5, total: 16, box: { x: 14, y: -62, w: 50, h: 26 }, dmg: 6, base: 240, growth: 8, angle: 28 };
const PUNCH_UP: AttackDef = { startup: 5, active: 5, total: 18, box: { x: -26, y: -118, w: 52, h: 46 }, dmg: 7, base: 260, growth: 9, angle: 85 };

/** Armes : chaque objet a sa frappe de côté ; la frappe haute réutilise la boîte au-dessus de la tête. */
export const WEAPONS: Record<number, AttackDef> = {
  [Item.Epee]: { startup: 16, active: 6, total: 40, box: { x: 10, y: -84, w: 78, h: 52 }, dmg: 18, base: 430, growth: 14, angle: 32 },
  [Item.Poele]: { startup: 7, active: 5, total: 24, box: { x: 12, y: -70, w: 56, h: 40 }, dmg: 10, base: 380, growth: 10, angle: 80 },
  [Item.Gant]: { startup: 10, active: 4, total: 34, box: { x: 20, y: -66, w: 120, h: 30 }, dmg: 8, base: 540, growth: 9, angle: 10 },
};

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Plateforme fine : traversable par-dessous, on en descend avec Bas. */
  thin?: boolean;
}

export interface ArenaDef {
  id: string;
  name: string;
  solids: Rect[];
  spawns: { x: number; y: number }[];
  itemSpawns: { x: number; y: number }[];
}

export const ARENAS: Record<string, ArenaDef> = {
  toits: {
    id: "toits",
    name: "Les Toits",
    solids: [
      { x: 260, y: 690, w: 1080, h: 70 },
      { x: 520, y: 610, w: 46, h: 80 },
      { x: 1080, y: 630, w: 60, h: 60 },
      { x: 400, y: 500, w: 290, h: 14, thin: true },
      { x: 910, y: 500, w: 290, h: 14, thin: true },
      { x: 660, y: 340, w: 280, h: 14, thin: true },
    ],
    spawns: [
      { x: 420, y: 690 },
      { x: 1180, y: 690 },
      { x: 800, y: 340 },
      { x: 800, y: 690 },
    ],
    itemSpawns: [
      { x: 800, y: 300 },
      { x: 540, y: 450 },
      { x: 1060, y: 450 },
      { x: 800, y: 620 },
    ],
  },
  usine: {
    id: "usine",
    name: "L'Usine",
    solids: [
      { x: 200, y: 720, w: 1200, h: 60 },
      { x: 700, y: 640, w: 200, h: 80 },
      { x: 300, y: 540, w: 260, h: 14, thin: true },
      { x: 1040, y: 540, w: 260, h: 14, thin: true },
      { x: 690, y: 420, w: 220, h: 14, thin: true },
      { x: 120, y: 600, w: 80, h: 180 },
      { x: 1400, y: 600, w: 80, h: 180 },
    ],
    spawns: [
      { x: 380, y: 720 },
      { x: 1220, y: 720 },
      { x: 430, y: 540 },
      { x: 1170, y: 540 },
    ],
    itemSpawns: [
      { x: 800, y: 380 },
      { x: 430, y: 500 },
      { x: 1170, y: 500 },
    ],
  },
  volcan: {
    id: "volcan",
    name: "Le Volcan",
    solids: [
      { x: 230, y: 680, w: 470, h: 80 },
      { x: 900, y: 680, w: 470, h: 80 },
      { x: 640, y: 520, w: 320, h: 14, thin: true },
      { x: 330, y: 470, w: 200, h: 14, thin: true },
      { x: 1070, y: 470, w: 200, h: 14, thin: true },
      { x: 770, y: 300, w: 60, h: 14, thin: true },
    ],
    spawns: [
      { x: 400, y: 680 },
      { x: 1200, y: 680 },
      { x: 430, y: 470 },
      { x: 1170, y: 470 },
    ],
    itemSpawns: [
      { x: 800, y: 480 },
      { x: 800, y: 260 },
      { x: 430, y: 430 },
      { x: 1170, y: 430 },
    ],
  },
};

export interface Fighter {
  id: string;
  slot: number;
  name: string;
  color: number;
  /** Équipe (mode 2v2), sinon égal au slot. */
  team: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  face: 1 | -1;
  ground: boolean;
  /** Sauts en l'air restants. */
  jumps: number;
  act: ActKind;
  /** Ticks écoulés dans l'action (ou restants pour Stun / Dead). */
  actT: number;
  /** Direction de la frappe en cours : 0 de côté, 1 vers le haut. */
  actDir: number;
  /** Pourcentage de dégâts (plus il est haut, plus on vole loin). */
  dmg: number;
  lives: number;
  item: number;
  uses: number;
  /** Charge de l'arc (ticks). */
  charge: number;
  /** Temps de récupération avant la prochaine action. */
  cd: number;
  /** Invulnérabilité restante (après réapparition). */
  inv: number;
  prevButtons: number;
  /** L'attaque en cours a déjà touché ces slots (bitmask). */
  hitMask: number;
  /** Dernier qui l'a frappé (pour l'attribution des KO). */
  lastHitter: number;
  /** Dernier input traité (u16). */
  lastSeq: number;
  /** Tick que le joueur voyait à l'écran pour les autres (compensation de latence) ; -1 = inconnu. */
  viewTick: number;
  kos: number;
}

export interface GroundItem {
  id: number;
  kind: number;
  x: number;
  y: number;
  vy: number;
  life: number;
}

export interface Projectile {
  id: number;
  kind: number;
  /** Objet lancé (Proj.Objet) : lequel. */
  item: number;
  owner: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  /** Puissance (charge de l'arc normalisée 0..1). */
  power: number;
}

export type BrEvent =
  | { e: "hit"; a: number; v: number; x: number; y: number; kb: number }
  | { e: "ko"; v: number; by: number; x: number; y: number }
  | { e: "pick"; p: number; kind: number }
  | { e: "jump"; p: number }
  | { e: "respawn"; p: number }
  | { e: "fire"; p: number; power: number }
  | { e: "boom"; x: number; y: number }
  | { e: "slip"; p: number }
  | { e: "end"; winner: number };

export type BrMode = "ffa" | "duel" | "teams";

export interface BrSettings {
  mode: BrMode;
  lives: number;
  roundSec: number;
  items: boolean;
  arena: string;
}

export interface World {
  tick: number;
  arena: string;
  settings: BrSettings;
  fighters: Fighter[];
  items: GroundItem[];
  projectiles: Projectile[];
  nextId: number;
  nextItemTick: number;
  rng: number;
  /** Positions passées (rewind des boîtes de coups). */
  history: { tick: number; pos: { x: number; y: number; alive: boolean }[] }[];
  ended: { winner: number; ranking: number[]; team: number } | null;
  endTick: number;
}

/** PRNG mulberry32 dans l'état (déterministe, sérialisable). */
export function rand(w: World, n: number): number {
  w.rng = (w.rng + 0x6d2b79f5) >>> 0;
  let t = w.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
}

export function createWorld(players: { id: string; name: string; color: number }[], settings: BrSettings, seed: number): World {
  const arena = ARENAS[settings.arena] ?? ARENAS.toits!;
  return {
    tick: 0,
    arena: arena.id,
    settings,
    fighters: players.map((p, slot) => {
      const sp = arena.spawns[slot % arena.spawns.length]!;
      return {
        id: p.id,
        slot,
        name: p.name,
        color: p.color,
        team: settings.mode === "teams" ? slot % 2 : slot,
        x: sp.x,
        y: sp.y,
        vx: 0,
        vy: 0,
        face: sp.x < ARENA_W / 2 ? 1 : -1,
        ground: false,
        jumps: 1,
        act: Act.Free,
        actT: 0,
        actDir: 0,
        dmg: 0,
        lives: settings.lives,
        item: Item.None,
        uses: 0,
        charge: 0,
        cd: 0,
        inv: 60,
        prevButtons: 0,
        hitMask: 0,
        lastHitter: -1,
        lastSeq: 0,
        viewTick: -1,
        kos: 0,
      };
    }),
    items: [],
    projectiles: [],
    nextId: 1,
    nextItemTick: 4 * TICK_RATE,
    rng: seed >>> 0,
    history: [],
    ended: null,
    endTick: settings.roundSec * TICK_RATE,
  };
}

export function arenaOf(w: { arena: string }): ArenaDef {
  return ARENAS[w.arena] ?? ARENAS.toits!;
}

export const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export function bodyRect(f: { x: number; y: number }): Rect {
  return { x: f.x - BODY_W / 2, y: f.y - BODY_H, w: BODY_W, h: BODY_H };
}

/** Frappe effectivement utilisée par un bonhomme (arme tenue, direction). */
export function attackDef(f: Pick<Fighter, "item" | "actDir">): AttackDef {
  const w = WEAPONS[f.item];
  if (f.actDir === 1) {
    if (!w) return PUNCH_UP;
    return { ...w, box: { x: -w.box.h / 2 - 8, y: -BODY_H - w.box.w + 10, w: w.box.h + 16, h: w.box.w }, angle: 86 };
  }
  return w ?? PUNCH;
}

export function attackRect(f: Fighter): Rect | null {
  if (f.act !== Act.Attack) return null;
  const def = attackDef(f);
  if (f.actT < def.startup || f.actT >= def.startup + def.active) return null;
  if (f.actDir === 1) return { x: f.x + def.box.x, y: f.y + def.box.y, w: def.box.w, h: def.box.h };
  const x = f.face === 1 ? f.x + def.box.x : f.x - def.box.x - def.box.w;
  return { x, y: f.y + def.box.y, w: def.box.w, h: def.box.h };
}

export interface StepOut {
  jumped: boolean;
  /** Arc relâché : puissance 0..1 (sinon -1). */
  fired: number;
  /** Bouton « Utiliser » pressé (ramasser / lancer). */
  used: boolean;
}

/**
 * Un pas de contrôle + physique pour un bonhomme. Partagé par le serveur et par la prédiction
 * du client : ne dépend que du bonhomme, de son input et de l'arène.
 */
export function stepFighter(f: Fighter, buttons: number, arena: ArenaDef): StepOut {
  const out: StepOut = { jumped: false, fired: -1, used: false };
  const pressed = buttons & ~f.prevButtons;
  const released = f.prevButtons & ~buttons;
  f.prevButtons = buttons;
  if (f.inv > 0) f.inv--;
  if (f.cd > 0) f.cd--;
  if (f.act === Act.Dead) return out;

  const dir = (buttons & Btn.Right ? 1 : 0) - (buttons & Btn.Left ? 1 : 0);

  // Actions.
  if (f.act === Act.Stun) {
    if (--f.actT <= 0) f.act = Act.Free;
  } else if (f.act === Act.Attack) {
    f.actT++;
    if (f.actT >= attackDef(f).total) f.act = Act.Free;
  } else if (f.act === Act.Charge) {
    // Arc : on charge tant que le bouton est tenu, on tire en le relâchant.
    f.charge = Math.min(BOW_MAX, f.charge + 1);
    if (released & Btn.Attack || !(buttons & Btn.Attack)) {
      out.fired = f.charge / BOW_MAX;
      f.uses--;
      if (f.uses <= 0) f.item = Item.None;
      f.act = Act.Free;
      f.charge = 0;
      f.cd = 12;
    }
  }
  if (f.act === Act.Free && f.cd === 0) {
    if (pressed & Btn.Attack) {
      if (f.item === Item.Arc) {
        f.act = Act.Charge;
        f.charge = 0;
        f.actDir = buttons & Btn.Up ? 1 : 0;
      } else if (f.item === Item.Banane || f.item === Item.Petard) {
        out.used = true; // ces objets s'utilisent en les lançant
      } else {
        f.act = Act.Attack;
        f.actT = 0;
        f.hitMask = 0;
        f.actDir = buttons & Btn.Up ? 1 : 0;
      }
    } else if (pressed & Btn.Use) out.used = true;
  }

  const speed = RUN * (f.act === Act.Charge ? 0.45 : 1);
  // Déplacement horizontal (contrôle réduit pendant une attaque, nul en étourdissement).
  if (f.act !== Act.Stun) {
    const control = f.act === Act.Free ? 1 : 0.4;
    if (dir !== 0) {
      if (f.act === Act.Free || f.act === Act.Charge) f.face = dir as 1 | -1;
      const accel = (f.ground ? GROUND_ACCEL : AIR_ACCEL) * control;
      if (Math.sign(f.vx) !== dir || Math.abs(f.vx) < speed) {
        f.vx += dir * accel * DT;
        if (Math.sign(f.vx) === dir && Math.abs(f.vx) > speed) f.vx = dir * speed;
      } else {
        // Plus vite que la course (éjection) : on freine doucement.
        f.vx = dir * Math.max(speed, Math.abs(f.vx) - FRICTION * DT);
      }
    } else if (f.ground) {
      const dec = FRICTION * DT;
      f.vx = Math.abs(f.vx) <= dec ? 0 : f.vx - Math.sign(f.vx) * dec;
    }
    if (pressed & Btn.Jump && f.act !== Act.Attack) {
      if (f.ground) {
        f.vy = -JUMP_V;
        f.ground = false;
        out.jumped = true;
      } else if (f.jumps > 0) {
        f.jumps--;
        f.vy = -AIR_JUMP_V;
        out.jumped = true;
      }
    }
  } else {
    f.vx *= 0.985;
  }

  const fastFall = !f.ground && buttons & Btn.Down && f.vy > 0 && f.act !== Act.Stun;
  f.vy = Math.min(fastFall ? FAST_FALL : MAX_FALL, f.vy + GRAVITY * DT * (fastFall ? 1.6 : 1));
  moveAndCollide(f, arena, !!(buttons & Btn.Down) && f.act !== Act.Stun);
  return out;
}

function moveAndCollide(f: Fighter, arena: ArenaDef, dropThrough: boolean): void {
  const wasGround = f.ground;
  const prevBottom = f.y;
  f.x += f.vx * DT;
  for (const s of arena.solids) {
    if (s.thin) continue;
    if (!overlap(bodyRect(f), s)) continue;
    if (f.vx > 0) f.x = s.x - BODY_W / 2;
    else if (f.vx < 0) f.x = s.x + s.w + BODY_W / 2;
    f.vx = f.act === Act.Stun ? -f.vx * 0.5 : 0;
  }
  f.y += f.vy * DT;
  f.ground = false;
  for (const s of arena.solids) {
    if (!overlap(bodyRect(f), s)) continue;
    const fromAbove = f.vy >= 0 && prevBottom <= s.y + 1;
    if (s.thin) {
      // Plateforme fine : on ne s'y pose qu'en tombant d'au-dessus ; Bas permet d'en descendre.
      if (fromAbove && !dropThrough) land(f, s.y);
      continue;
    }
    if (fromAbove) land(f, s.y);
    else if (f.vy < 0 && prevBottom - BODY_H >= s.y + s.h - 1) {
      f.y = s.y + s.h + BODY_H;
      f.vy = 0;
    } else {
      f.x = f.x < s.x + s.w / 2 ? s.x - BODY_W / 2 : s.x + s.w + BODY_W / 2;
    }
  }
  if (f.ground && !wasGround) f.jumps = 1;
}

function land(f: Fighter, y: number): void {
  f.y = y;
  // Une grosse chute en étourdissement rebondit (c'est plus drôle).
  if (f.act === Act.Stun && f.vy > 700) f.vy = -f.vy * 0.35;
  else {
    f.vy = 0;
    f.ground = true;
  }
}

function pastPos(w: World, slot: number, back: number): { x: number; y: number; alive: boolean } | null {
  const t = w.tick - back;
  const h = w.history[((t % HISTORY) + HISTORY) % HISTORY];
  return h && h.tick === t ? (h.pos[slot] ?? null) : null;
}

/** Applique un coup à une victime : dégâts, éjection proportionnelle aux dégâts accumulés. */
function strike(v: Fighter, from: Fighter | null, dmg: number, base: number, growth: number, angleDeg: number, dirX: number): number {
  v.dmg = Math.min(999, v.dmg + dmg);
  const kb = base + growth * v.dmg;
  const rad = (angleDeg * Math.PI) / 180;
  v.vx = Math.cos(rad) * kb * dirX;
  v.vy = -Math.sin(rad) * kb;
  v.ground = false;
  v.act = Act.Stun;
  v.actT = Math.round(Math.min(70, 8 + kb / 28));
  v.charge = 0;
  if (from) v.lastHitter = from.slot;
  return kb;
}

const friendly = (a: Fighter, b: Fighter) => a.team === b.team && a !== b;

/** Un tick du monde. buttons[slot] : boutons tenus (undefined = garder les précédents). */
export function stepWorld(w: World, buttons: (number | undefined)[]): BrEvent[] {
  const ev: BrEvent[] = [];
  if (w.ended) return ev;
  const arena = arenaOf(w);

  // 1. Contrôle + physique, et intentions (tirer, ramasser, lancer).
  for (const f of w.fighters) {
    const b = buttons[f.slot] ?? f.prevButtons;
    if (f.act === Act.Dead) {
      if (f.lives > 0 && --f.actT <= 0) {
        respawn(w, f, arena);
        ev.push({ e: "respawn", p: f.slot });
      } else {
        f.prevButtons = b;
        continue;
      }
    }
    const out = stepFighter(f, b, arena);
    if (out.jumped) ev.push({ e: "jump", p: f.slot });
    if (out.fired >= 0) {
      // Flèche : sans charge elle pique du nez tout de suite ; chargée longtemps, elle file.
      const p = out.fired;
      const speed = 220 + 1450 * p * p;
      const ang = f.actDir === 1 ? (-75 * Math.PI) / 180 : (-6 * Math.PI) / 180;
      w.projectiles.push({ id: w.nextId++, kind: Proj.Fleche, item: 0, owner: f.slot, x: f.x + f.face * 20, y: f.y - 58, vx: Math.cos(ang) * speed * (f.actDir === 1 ? 0.25 * f.face : f.face), vy: Math.sin(ang) * speed, life: 180, power: p });
      ev.push({ e: "fire", p: f.slot, power: Math.round(p * 100) });
    }
    if (out.used) use(w, f, ev);
  }

  // 2. Coups au corps à corps, avec compensation de latence (là où l'attaquant voyait la victime).
  for (const a of w.fighters) {
    const box = attackRect(a);
    if (!box) continue;
    const def = attackDef(a);
    const back = a.viewTick < 0 ? 0 : Math.max(0, Math.min(MAX_REWIND_TICKS, w.tick - a.viewTick));
    for (const v of w.fighters) {
      if (v === a || friendly(a, v) || v.act === Act.Dead || v.inv > 0 || a.hitMask & (1 << v.slot)) continue;
      const seen = (back > 0 ? pastPos(w, v.slot, back) : null) ?? { x: v.x, y: v.y, alive: true };
      if (!seen.alive || !overlap(box, bodyRect(seen))) continue;
      a.hitMask |= 1 << v.slot;
      const kb = strike(v, a, def.dmg, def.base, def.growth, def.angle, a.actDir === 1 ? (v.x >= a.x ? 0.3 : -0.3) : a.face);
      ev.push({ e: "hit", a: a.slot, v: v.slot, x: box.x + box.w / 2, y: box.y + box.h / 2, kb: Math.round(kb) });
      if (WEAPONS[a.item] && --a.uses <= 0) a.item = Item.None;
    }
  }

  // 3. Projectiles et pièges.
  stepProjectiles(w, arena, ev);

  // 4. Objets au sol : apparition, chute.
  if (w.settings.items) {
    if (w.tick >= w.nextItemTick) {
      w.nextItemTick = w.tick + (5 + rand(w, 4)) * TICK_RATE;
      if (w.items.length < 3) {
        const sp = arena.itemSpawns[rand(w, arena.itemSpawns.length)]!;
        w.items.push({ id: w.nextId++, kind: 1 + rand(w, 6), x: sp.x, y: sp.y - 220, vy: 0, life: ITEM_LIFE });
      }
    }
    for (const it of [...w.items]) {
      it.vy = Math.min(700, it.vy + 1000 * DT);
      const ny = it.y + it.vy * DT;
      const floor = arena.solids.find((s) => it.x >= s.x && it.x <= s.x + s.w && it.y <= s.y && ny >= s.y);
      if (floor) {
        it.y = floor.y;
        it.vy = 0;
      } else it.y = ny;
      if (--it.life <= 0 || it.y > BLAST.bottom) w.items = w.items.filter((x) => x !== it);
    }
  }

  // 5. KO hors de l'arène.
  for (const f of w.fighters) {
    if (f.act === Act.Dead) continue;
    if (f.x < BLAST.left || f.x > BLAST.right || f.y < BLAST.top || f.y > BLAST.bottom) {
      ev.push({ e: "ko", v: f.slot, by: f.lastHitter, x: Math.max(0, Math.min(ARENA_W, f.x)), y: Math.max(0, Math.min(ARENA_H, f.y)) });
      const killer = w.fighters[f.lastHitter];
      if (killer && killer !== f && !friendly(killer, f)) killer.kos++;
      f.lives--;
      f.act = Act.Dead;
      f.actT = RESPAWN_TICKS;
      f.vx = f.vy = 0;
      f.item = Item.None;
      f.uses = 0;
      f.charge = 0;
    }
  }

  // 6. Historique (rewind), puis fin de manche.
  w.history[w.tick % HISTORY] = { tick: w.tick, pos: w.fighters.map((f) => ({ x: f.x, y: f.y, alive: f.act !== Act.Dead })) };
  w.tick++;
  const aliveTeams = new Set(w.fighters.filter((f) => f.lives > 0).map((f) => f.team));
  if (aliveTeams.size <= 1 || w.tick >= w.endTick) {
    const score = (f: Fighter) => (w.settings.mode === "teams" ? w.fighters.filter((g) => g.team === f.team).reduce((a, g) => a + g.lives, 0) : f.lives);
    const ranking = [...w.fighters].sort((a, b) => score(b) - score(a) || b.lives - a.lives || a.dmg - b.dmg || b.kos - a.kos).map((f) => f.slot);
    const winner = ranking[0]!;
    w.ended = { winner, ranking, team: w.fighters[winner]!.team };
    ev.push({ e: "end", winner });
  }
  return ev;
}

/** Ramasser l'objet sous ses pieds, ou lancer celui qu'on tient. */
function use(w: World, f: Fighter, ev: BrEvent[]): void {
  if (f.item === Item.None) {
    const it = w.items.find((i) => overlap(bodyRect(f), { x: i.x - 22, y: i.y - 40, w: 44, h: 44 }));
    if (!it) return;
    f.item = it.kind;
    f.uses = ITEM_USES[it.kind] ?? 1;
    w.items = w.items.filter((x) => x !== it);
    ev.push({ e: "pick", p: f.slot, kind: it.kind });
    return;
  }
  const kind = f.item === Item.Banane ? Proj.Banane : f.item === Item.Petard ? Proj.Petard : Proj.Objet;
  const up = f.prevButtons & Btn.Up;
  w.projectiles.push({
    id: w.nextId++,
    kind,
    item: f.item,
    owner: f.slot,
    x: f.x + f.face * 18,
    y: f.y - 60,
    vx: f.face * (up ? 180 : 620) + f.vx * 0.5,
    vy: up ? -900 : -320,
    life: kind === Proj.Petard ? 80 : 240,
    power: 0,
  });
  f.item = Item.None;
  f.uses = 0;
  f.cd = 10;
}

function stepProjectiles(w: World, arena: ArenaDef, ev: BrEvent[]): void {
  for (const p of [...w.projectiles]) {
    const owner = w.fighters[p.owner];
    const gone = () => (w.projectiles = w.projectiles.filter((x) => x !== p));
    if (p.kind === Proj.Pelure) {
      // Pelure posée : le premier qui marche dessus glisse.
      const v = w.fighters.find((f) => f.ground && f.act !== Act.Dead && f.inv === 0 && overlap(bodyRect(f), { x: p.x - 18, y: p.y - 10, w: 36, h: 10 }));
      if (v) {
        v.act = Act.Stun;
        v.actT = 42;
        v.vx = v.face * 520;
        v.vy = -380;
        v.ground = false;
        ev.push({ e: "slip", p: v.slot });
        gone();
      } else if (--p.life <= 0) gone();
      continue;
    }
    const grav = p.kind === Proj.Fleche ? 1700 - 1100 * p.power : 1500;
    p.vy = Math.min(1600, p.vy + grav * DT);
    p.x += p.vx * DT;
    p.y += p.vy * DT;
    p.life--;
    const hitSolid = arena.solids.find((s) => !s.thin && overlap({ x: p.x - 4, y: p.y - 4, w: 8, h: 8 }, s));
    const thinLand = arena.solids.find((s) => s.thin && p.vy > 0 && p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y - p.vy * DT <= s.y);
    const victim = w.fighters.find((f) => f.slot !== p.owner && f.act !== Act.Dead && f.inv === 0 && !(owner && friendly(owner, f)) && overlap(bodyRect(f), { x: p.x - 8, y: p.y - 8, w: 16, h: 16 }));
    if (p.kind === Proj.Petard) {
      if (victim || hitSolid || thinLand || p.life <= 0 || p.y > BLAST.bottom) {
        explode(w, p, ev);
        gone();
      }
      continue;
    }
    if (victim) {
      if (p.kind === Proj.Fleche) {
        const kb = strike(victim, owner ?? null, 4 + 10 * p.power, 120 + 380 * p.power, 6, 20, Math.sign(p.vx) || 1);
        ev.push({ e: "hit", a: p.owner, v: victim.slot, x: p.x, y: p.y, kb: Math.round(kb) });
      } else {
        const kb = strike(victim, owner ?? null, 5, 260, 6, 35, Math.sign(p.vx) || 1);
        ev.push({ e: "hit", a: p.owner, v: victim.slot, x: p.x, y: p.y, kb: Math.round(kb) });
      }
      gone();
      continue;
    }
    if (hitSolid || thinLand) {
      if (p.kind === Proj.Banane) {
        // La banane se pose et devient une pelure piège.
        p.kind = Proj.Pelure;
        p.y = (hitSolid ?? thinLand)!.y;
        p.vx = p.vy = 0;
        p.life = 10 * TICK_RATE;
      } else gone();
      continue;
    }
    if (p.life <= 0 || p.y > BLAST.bottom || p.x < BLAST.left || p.x > BLAST.right) gone();
  }
}

function explode(w: World, p: Projectile, ev: BrEvent[]): void {
  ev.push({ e: "boom", x: Math.round(p.x), y: Math.round(p.y) });
  const owner = w.fighters[p.owner];
  for (const f of w.fighters) {
    if (f.act === Act.Dead || f.inv > 0 || (owner && friendly(owner, f))) continue;
    const dx = f.x - p.x;
    const dy = f.y - 40 - p.y;
    if (Math.hypot(dx, dy) > 120) continue;
    const kb = strike(f, owner ?? null, 12, 380, 8, 55, dx >= 0 ? 1 : -1);
    ev.push({ e: "hit", a: p.owner, v: f.slot, x: Math.round(p.x), y: Math.round(p.y), kb: Math.round(kb) });
  }
}

function respawn(w: World, f: Fighter, arena: ArenaDef): void {
  const sp = arena.spawns[rand(w, arena.spawns.length)]!;
  Object.assign(f, {
    x: sp.x,
    y: sp.y - 160,
    vx: 0,
    vy: 0,
    act: Act.Free,
    actT: 0,
    dmg: 0,
    inv: RESPAWN_INV,
    ground: false,
    jumps: 1,
    hitMask: 0,
    lastHitter: -1,
    charge: 0,
    cd: 0,
  });
}
