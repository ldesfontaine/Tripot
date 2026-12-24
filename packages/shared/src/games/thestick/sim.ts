import { Btn } from "../../binary.js";
import { ARENA_H, ARENA_W, BLAST, arenaOf, clocked, type ArenaDef, type Rect, type Solid } from "./arenas.js";
import { CRACK, GONE, HAZARD_KINDS, Hz, WARN, dangersAt, envAt, hazardPhase, wheelAt, wheelRate, type Env, type Hazard } from "./hazards.js";
import { HEAVY, ITEMS, ITEM_KINDS, Item, PUNCH, PUNCH_UP, Proj, SHAPES, THROWN, WEAPONS, type AttackDef } from "./items.js";

/*
 * Simulation de TheStick : brawler 2D de profil, uniquement des bonshommes bâtons.
 * Pas fixe de 60 Hz, déterministe à graine égale. Le serveur l'exécute pour tout le monde ;
 * le client exécute stepFighter() pour prédire son propre bonhomme.
 * Unités : pixels, y vers le bas, vitesses en px/s.
 */

export const TICK_RATE = 60;
export const DT = 1 / TICK_RATE;
/** Durée du pas en cours : plus courte quand tout va au ralenti. Posée à l'entrée de chaque calcul de mouvement. */
let dt = DT;

export const BODY_W = 34;
export const BODY_H = 78;
const GRAVITY = 3100;
const MAX_FALL = 1450;
const FAST_FALL = 2300;
/** Course : pleine vitesse en 4 ticks, arrêt en 5, demi-tour en 6. */
export const RUN = 480;
const GROUND_ACCEL = 7600;
const FRICTION = 6200;
/** En l'air : on dirige bien, et relâcher freine un peu. */
const AIR_ACCEL = 3400;
const AIR_DRAG = 900;
/** Adhérence sur la glace, et par verglas. */
const ICE = 0.34;
const GLAZE = 0.09;
const JUMP_V = 1145;
const AIR_JUMP_V = 985;
/** Sauter reste possible juste après avoir quitté un bord (ticks). */
const COYOTE = 6;
/** Saut ou coup demandé un peu trop tôt : gardé en mémoire (ticks). */
const BUFFER = 7;
/** Hauteur de rebord rattrapée quand on arrive juste un peu trop bas (px). */
const LEDGE = 18;
/** Durée pendant laquelle on traverse les plateformes fines après Bas (ticks). */
const DROP = 11;
/** Force avec laquelle on résiste à une projection (px/s²). */
const DRIFT = 950;
/** Intouchable en se relevant (ticks). */
export const RISING = 16;
/** Toile de trampoline. */
const BOUNCE_V = 1285;
const BOUNCE_HIGH = 1615;
const RESPAWN_TICKS = 66;
const RESPAWN_INV = 100;
/** Objets au sol en même temps, au plus. */
const MAX_ITEMS = 3;
const ITEM_LIFE = 14 * TICK_RATE;
/** Mèche de la bombe une fois collée, et portée du grappin (ticks). */
export const FUSE = 66;
export const PLUNGE = 22;
/** Arc : charge maximale (1,5 s). */
export const BOW_MAX = 90;
/**
 * Compensation de latence : on ne remonte jamais plus loin que 530 ms. À 300 ms d'aller-retour, l'affichage
 * et la gigue comptés, il en faut autant ; à 400 ms, un coup vu à l'écran sur deux ne comptait pas.
 */
export const MAX_REWIND_TICKS = 32;
const HISTORY = 64;

export const Act = { Free: 0, Attack: 1, Charge: 2, Stun: 3, Dead: 4, Hang: 6 } as const;
export type ActKind = (typeof Act)[keyof typeof Act];

/** Origine d'un coup ou d'un KO : 0 poing, 1 à 99 objet, 100 et plus événement (100 + son numéro). */
export const HAZARD_SRC = 100;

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
  /** Mémoires de contrôle (ticks restants) : bord quitté, saut et coup demandés, plateforme à traverser. */
  coyote: number;
  jumpBuf: number;
  hitBuf: number;
  drop: number;
  /** Il monte encore sur l'élan d'un saut : relâcher la touche l'écourte. */
  rising: boolean;
  /** Arrêt à l'impact : tout se fige quelques ticks. */
  stop: number;
  /** Coups encaissés sans avoir repris la main. */
  combo: number;
  /** L'attaque en cours a déjà touché ces slots (bitmask). */
  hitMask: number;
  /** Dernier qui l'a frappé (pour l'attribution des KO). */
  lastHitter: number;
  /** Avec quoi (voir HAZARD_SRC). */
  lastSrc: number;
  /** Dernier input traité (u16). */
  lastSeq: number;
  /** Tick que le joueur voyait à l'écran pour les autres (compensation de latence) ; -1 = inconnu. */
  viewTick: number;
  kos: number;
}

/** Objet libre : un solide posé, en l'air ou lancé (voir SHAPES). x, y : son milieu. */
export interface Loose {
  id: number;
  kind: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Angle et vitesse de rotation (radians). */
  a: number;
  va: number;
  life: number;
  uses: number;
  /** Qui l'a lancé ou frappé, tant qu'il file ; -1 sinon. */
  owner: number;
  /** Ticks passés immobile. */
  rest: number;
  /** Déjà touchés par cet élan (un bit par joueur). */
  hits: number;
}

/** Un objet libre, tout juste lâché. */
export const loosen = (kind: number, x: number, y: number, over: Partial<Loose> = {}): Loose => ({ id: 0, kind, x, y, vx: 0, vy: 0, a: 0, va: 0, life: ITEM_LIFE, uses: ITEMS[kind]?.uses ?? 1, owner: -1, rest: 0, hits: 0, ...over });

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
  /** Puissance (charge de l'arc normalisée 0..1) ; boomerang : 1 s'il est parti vers la droite. */
  power: number;
  /** Déjà touchés dans ce sens (un bit par joueur). */
  hits: number;
  /** Bombe collée : à qui ; -1 au décor. */
  on: number;
}

export type BrEvent =
  /** `fatal` : 1 il ne peut plus éviter le KO, 2 et la manche se termine là. */
  | { e: "hit"; a: number; v: number; x: number; y: number; kb: number; fatal: 0 | 1 | 2 }
  | { e: "ko"; v: number; by: number; src: number; x: number; y: number }
  /** Coup sans effet, et pourquoi on le voit : la cible est encore protégée, ou le parapluie a paré. */
  | { e: "clang"; x: number; y: number }
  /** Chapeau d'échange : a et v ont changé de place. */
  | { e: "swap"; a: number; v: number }
  /** Un objet a été lâché de force. */
  | { e: "disarm"; v: number; kind: number }
  /** Rebond (trampoline, échasse). */
  | { e: "bounce"; p: number }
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
  /** Événements : aucun, quelques-uns, beaucoup. */
  events?: "aucun" | "normal" | "beaucoup";
  /** Dernier événement de la manche précédente, pour ne pas le revoir tout de suite. */
  lastHazard?: number;
  arena: string;
  /** Manches à gagner pour remporter le match (1 par défaut : une seule manche). */
  rounds?: number;
  /** Terrains tirés à la graine : "" toutes les familles, sinon celle-là. Absent : toujours `arena`. */
  terrains?: string;
}

export interface World {
  tick: number;
  arena: string;
  settings: BrSettings;
  fighters: Fighter[];
  items: Loose[];
  projectiles: Projectile[];
  nextId: number;
  nextItemTick: number;
  hazard: Hazard | null;
  nextHazardTick: number;
  lastHazard: number;
  /** Joueurs déjà touchés par chaque danger de l'événement en cours. */
  hazardHits: number[];
  /** Compteur de la grande roue. */
  wheel: number;
  /** Dalles fragiles : tick où chacune s'est fissurée (0 : entière). */
  cracks: number[];
  rng: number;
  /** Positions passées (rewind des boîtes de coups). */
  history: { tick: number; pos: Past[] }[];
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
  const arena = arenaOf(settings);
  const w: World = {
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
        coyote: 0,
        jumpBuf: 0,
        hitBuf: 0,
        drop: 0,
        rising: false,
        stop: 0,
        combo: 0,
        hitMask: 0,
        lastHitter: -1,
        lastSrc: 0,
        lastSeq: 0,
        viewTick: -1,
        kos: 0,
      };
    }),
    items: (arena.loose ?? []).map((o, k) => loosen(o.kind, o.x, o.y, { id: k + 1, life: 1e9 })),
    projectiles: [],
    nextId: 1 + (arena.loose?.length ?? 0),
    nextItemTick: 5 * TICK_RATE,
    hazard: null,
    nextHazardTick: (settings.events === "beaucoup" ? 2 : 6) * TICK_RATE,
    lastHazard: settings.lastHazard ?? 0,
    hazardHits: [],
    wheel: 0,
    cracks: (arena.fragile ?? []).map(() => 0),
    rng: seed >>> 0,
    history: [],
    ended: null,
    endTick: settings.roundSec * TICK_RATE,
  };
  // Côté de départ tiré au sort : une arène qui tourne avantage un peu l'un des deux.
  if (rand(w, 2))
    for (const f of w.fighters) {
      // Le dernier d'un nombre impair n'a personne avec qui échanger.
      const sp = arena.spawns[((f.slot ^ 1) < w.fighters.length ? f.slot ^ 1 : f.slot) % arena.spawns.length]!;
      Object.assign(f, { x: sp.x, y: sp.y, face: sp.x < ARENA_W / 2 ? 1 : -1 });
    }
  return w;
}

export const overlap = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

export function bodyRect(f: { x: number; y: number }): Rect {
  return { x: f.x - BODY_W / 2, y: f.y - BODY_H, w: BODY_W, h: BODY_H };
}

/**
 * Là où un coup le touche : ce qu'on voit de lui. Debout, un corps droit ; projeté, il se ramasse et
 * tourne ; affalé, il est couché et les coups hauts passent au-dessus.
 */
export function hurtRect(f: { x: number; y: number; act: number; ground: boolean }): Rect {
  if (f.act !== Act.Stun) return bodyRect(f);
  return f.ground ? { x: f.x - 32, y: f.y - 56, w: 64, h: 56 } : { x: f.x - 28, y: f.y - BODY_H + 6, w: 56, h: 62 };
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
  /** Coup de canon. */
  shot: boolean;
  bounced: boolean;
}

/** L'objet tenu change la façon de bouger. */
const heavy = (f: Pick<Fighter, "item">): boolean => f.item === Item.Enclume;

/**
 * Un pas de contrôle + physique pour un bonhomme. Partagé par le serveur et par la prédiction
 * du client : ne dépend que du bonhomme, de son input et du décor à ce tick.
 */
export function stepFighter(f: Fighter, buttons: number, env: Env): StepOut {
  const out: StepOut = { jumped: false, fired: -1, used: false, shot: false, bounced: false };
  const pressed = buttons & ~f.prevButtons;
  dt = DT * env.pace;
  // Au ralenti, ramasser et lancer attendent le prochain temps fort : l'appui n'est pas perdu.
  f.prevButtons = env.beat ? buttons : buttons & ~(pressed & Btn.Use);
  // Une touche pressée trop tôt n'est jamais perdue : elle attend quelques ticks son moment.
  const tick = env.beat ? 1 : 0;
  f.jumpBuf = pressed & Btn.Jump ? BUFFER : Math.max(0, f.jumpBuf - tick);
  f.hitBuf = pressed & Btn.Attack ? BUFFER : Math.max(0, f.hitBuf - tick);
  if (f.act === Act.Dead) return out;
  if (f.stop > 0) {
    f.stop -= tick;
    if (f.ground) carry(f, BODY_W / 2, env);
    return out;
  }
  if (f.inv > 0) f.inv -= tick;
  if (f.cd > 0) f.cd -= tick;
  if (f.drop > 0) f.drop -= tick;
  f.coyote = f.ground ? COYOTE : Math.max(0, f.coyote - tick);

  const dir = (buttons & Btn.Right ? 1 : 0) - (buttons & Btn.Left ? 1 : 0);
  if (f.act === Act.Hang && hang(f, buttons, dir, env, out)) return out;
  if (env.beat) act(f, buttons, pressed, dir, out);
  if (f.act === Act.Stun) {
    if (f.ground) f.vx *= 0.94 ** env.pace;
    else {
      // L'air freine d'autant plus qu'on va vite, mais jamais au point de retenir qui doit sortir.
      const v = Math.hypot(f.vx, f.vy);
      const hold = 1 / (1 + (BRAKE * v * dt) / (1 + v / EASE));
      f.vx *= hold;
      if (f.vy < 0) f.vy *= hold;
    }
    // Projeté, on n'est pas tout à fait passager : pousser vers l'arène raccourcit le vol.
    if (!f.ground && dir && Math.sign(f.vx) !== dir) f.vx += dir * DRIFT * dt;
  }
  else {
    run(f, dir, env);
    jump(f, buttons, env, out);
  }

  // Chute : plus vite avec Bas, plus lente sous un parapluie, brutale avec une enclume.
  const free = f.act !== Act.Stun;
  const down = free && !!(buttons & Btn.Down);
  const fast = !f.ground && down && f.vy > 0;
  const glide = f.item === Item.Parapluie && free && !!(buttons & Btn.Jump) && f.vy > 0;
  const pull = GRAVITY * env.gravity * (heavy(f) ? 1.5 : fast ? 1.6 : 1);
  const limit = glide ? 170 : heavy(f) ? 1750 : fast ? FAST_FALL : env.gravity < 1 ? MAX_FALL * 0.5 : MAX_FALL;
  f.vy = Math.min(limit, f.vy + pull * dt);
  // Le vent porte surtout ceux qui sont en l'air, et un parapluie deux fois plus.
  if (env.wind) f.vx += env.wind * (f.ground ? 0.25 : heavy(f) ? 0.2 : f.item === Item.Parapluie ? 2 : 1) * dt;
  moveAndCollide(f, env, buttons, down, out);
  if (f.act === Act.Free && !f.ground && f.cd === 0 && !heavy(f)) grip(f, buttons, dir, env);
  return out;
}

/** Hauteur des mains au-dessus des pieds quand il est suspendu. */
export const GRASP = 84;

/** Au bord du vide, il s'agrippe : à un rebord s'il va vers lui, à une chaîne si l'on tient Haut. */
function grip(f: Fighter, buttons: number, dir: number, env: Env): void {
  if (buttons & Btn.Down) return;
  const hands = f.y - GRASP;
  const want = dir || f.face;
  if (f.vy > -80)
    for (let k = 0; k < env.solids.length; k++) {
      const s = env.solids[k]!;
      if (s.drag || s.bounce || s.hill || hands < s.y - 12 || hands > s.y + 10 + f.vy * dt) continue;
      const edge = want > 0 ? s.x - BODY_W / 2 : s.x + s.w + BODY_W / 2;
      if (Math.abs(f.x - edge) > 15) continue;
      return hold(f, 0, k, want as 1 | -1);
    }
  if (!(buttons & Btn.Up) || f.vy < -420) return;
  for (let k = 0; k < (env.ropes?.length ?? 0); k++) {
    const r = env.ropes![k]!;
    const q = (hands - r.y0) / (r.y1 - r.y0);
    if (q < 0.1 || q > 0.97 || Math.abs(f.x - (r.x0 + (r.x1 - r.x0) * q)) > 15) continue;
    return hold(f, 1, k * 1000 + Math.round(q * 900), f.face);
  }
}

/** `where` : quel appui, et pour une chaîne à quelle hauteur (rangé dans `charge`, donc prédit comme le reste). */
function hold(f: Fighter, kind: number, where: number, face: 1 | -1): void {
  Object.assign(f, { act: Act.Hang, actT: 0, actDir: kind, charge: where, face, vx: 0, vy: 0, jumps: 1, rising: false, jumpBuf: 0, hitBuf: 0 });
}

/** Suspendu : il suit son appui. Sauter le fait remonter, Bas le lâche ; il finit par fatiguer. */
function hang(f: Fighter, buttons: number, dir: number, env: Env, out: StepOut): boolean {
  let x: number;
  let y: number;
  let vx = 0;
  if (f.actDir === 0) {
    const s = env.solids[f.charge];
    if (!s) return drop(f, 0);
    x = f.face > 0 ? s.x - BODY_W / 2 : s.x + s.w + BODY_W / 2;
    y = s.y;
    vx = (s.dx ?? 0) / dt;
  } else {
    const r = env.ropes?.[Math.floor(f.charge / 1000)];
    if (!r) return drop(f, 0);
    const q = (f.charge % 1000) / 900;
    x = r.x0 + (r.x1 - r.x0) * q;
    y = r.y0 + (r.y1 - r.y0) * q;
    vx = (r.dx / dt) * q;
    if (dir) f.face = dir as 1 | -1;
  }
  // La plateforme a filé, ou n'est plus là où il la tenait.
  if (f.actT > 0 && Math.hypot(x - f.x, y + GRASP - f.y) > 40) return drop(f, 0);
  f.x = x;
  f.y = y + GRASP;
  f.vx = f.vy = 0;
  f.ground = false;
  if (f.jumpBuf > 0) {
    drop(f, vx + (f.actDir === 0 ? f.face * 120 : dir * RUN * 0.8));
    f.vy = -JUMP_V * (f.actDir === 0 ? 1 : 0.86);
    f.jumpBuf = 0;
    f.rising = true;
    out.jumped = true;
    return true;
  }
  if (buttons & Btn.Down || ++f.actT > (f.actDir ? 200 : 110)) return drop(f, vx);
  return true;
}

function drop(f: Fighter, vx: number): boolean {
  Object.assign(f, { act: Act.Free, actT: 0, charge: 0, vx, cd: 16 });
  return false;
}

/** Actions en cours et nouvelles actions. */
function act(f: Fighter, buttons: number, pressed: number, dir: number, out: StepOut): void {
  const held = !!(buttons & Btn.Attack);
  if (f.act === Act.Stun) {
    if (--f.actT <= 0) {
      f.act = Act.Free;
      // Il se relève : intouchable le temps que son corps soit vraiment debout.
      if (f.ground) f.inv = Math.max(f.inv, RISING);
      f.combo = 0;
    }
  } else if (f.act === Act.Attack) {
    f.actT++;
    if (f.actT >= attackDef(f).total) f.act = Act.Free;
  } else if (f.act === Act.Charge) {
    // Arc : on charge tant que le bouton est tenu, on tire en le relâchant.
    f.charge = Math.min(BOW_MAX, f.charge + 1);
    if (!held) {
      out.fired = f.charge / BOW_MAX;
      spend(f);
      f.act = Act.Free;
      f.charge = 0;
      f.cd = 12;
    }
  }
  if (f.act !== Act.Free || f.cd > 0) return;
  // L'arc se tient : un appui bref gardé en mémoire ne le bande pas.
  const holds = f.item === Item.Arc;
  if (f.hitBuf > 0 && (!holds || held)) {
    f.hitBuf = 0;
    if (THROWN[f.item]) {
      out.used = true; // ces objets s'utilisent en les lançant
      if (dir) f.face = dir as 1 | -1;
      return;
    }
    // On frappe du côté où l'on pousse, même en se retournant au même instant.
    if (dir) f.face = dir as 1 | -1;
    if (f.item === Item.Canon) {
      // Le recul est la moitié de l'arme : vers le bas, le boulet sert de saut.
      f.actDir = buttons & Btn.Up ? 1 : buttons & Btn.Down && !f.ground ? 2 : 0;
      out.shot = true;
      if (f.actDir === 0) (f.vx = -f.face * 820), (f.vy = Math.min(f.vy, -210));
      else f.vy = f.actDir === 1 ? Math.max(f.vy, 520) : -1120;
      f.ground = f.rising = false;
      f.cd = 34;
      return;
    }
    f.act = f.item === Item.Arc ? Act.Charge : Act.Attack;
    f.actT = 0;
    f.charge = 0;
    f.hitMask = 0;
    f.actDir = buttons & Btn.Up ? 1 : 0;
    // Il se jette dans son coup : un pas en avant, plus long s'il pousse dans ce sens.
    if (f.act === Act.Attack && f.ground && f.actDir === 0) f.vx = f.face * Math.max(f.vx * f.face, dir ? 400 : 170);
  } else if (pressed & Btn.Use) {
    out.used = true;
    if (dir) f.face = dir as 1 | -1;
  }
}

/** Une utilisation de moins ; à zéro, l'objet disparaît. */
function spend(f: Fighter): void {
  if (--f.uses <= 0) {
    f.item = Item.None;
    f.uses = 0;
  }
}

/** Déplacement horizontal : contrôle réduit pendant une attaque. */
function run(f: Fighter, dir: number, env: Env): void {
  const busy = f.act !== Act.Free;
  const grip = !f.ground || !env.ice ? 1 : env.ice === "partout" ? GLAZE : standingOn(f, env)?.ice ? ICE : 1;
  const speed = RUN * (f.act === Act.Charge ? 0.45 : 1) * (heavy(f) ? 0.55 : 1);
  if (dir === 0) {
    const dec = (f.ground ? FRICTION * grip : Math.abs(f.vx) > RUN * 1.1 ? AIR_DRAG * 0.4 : AIR_DRAG) * dt;
    f.vx = Math.abs(f.vx) <= dec ? 0 : f.vx - Math.sign(f.vx) * dec;
    return;
  }
  if (f.act === Act.Free || f.act === Act.Charge) f.face = dir as 1 | -1;
  const control = (busy ? 0.6 : 1) * (grip < 1 ? grip * 1.9 : 1);
  if (Math.sign(f.vx) !== dir) f.vx += dir * (f.ground ? GROUND_ACCEL + FRICTION * 0.5 : AIR_ACCEL * 1.3) * control * dt;
  else if (Math.abs(f.vx) < speed) f.vx = dir * Math.min(speed, Math.abs(f.vx) + (f.ground ? GROUND_ACCEL : AIR_ACCEL) * control * dt);
  // Plus vite que la course (éjection) : on freine doucement.
  else f.vx = dir * Math.max(speed, Math.abs(f.vx) - (f.ground ? FRICTION * 0.6 * grip : AIR_DRAG) * dt);
}

function jump(f: Fighter, buttons: number, env: Env, out: StepOut): void {
  const under = f.ground && pressedDown(f, buttons) ? standingOn(f, env) : null;
  if (under?.thin) {
    f.drop = DROP;
    f.ground = false;
    f.coyote = 0;
    f.vy = Math.max(f.vy, 90);
  }
  if (f.jumpBuf > 0 && f.act !== Act.Attack) {
    const floor = f.ground || f.coyote > 0;
    if (floor || (f.jumps > 0 && !heavy(f))) {
      if (!floor) f.jumps--;
      f.vy = -(floor ? JUMP_V : AIR_JUMP_V) * (heavy(f) ? 0.8 : 1);
      f.ground = false;
      f.coyote = f.jumpBuf = f.drop = 0;
      f.rising = true;
      out.jumped = true;
    }
  }
  // Hauteur au choix : relâcher tôt écourte la montée (jamais moins d'un petit saut).
  if (f.rising) {
    if (f.vy >= 0) f.rising = false;
    else if (!(buttons & Btn.Jump) && f.vy > -JUMP_V * 0.86) {
      f.vy *= 0.45;
      f.rising = false;
    }
  }
}

/** Bas vient d'être pressé, ou l'est depuis l'atterrissage : dans les deux cas, on veut descendre. */
const pressedDown = (f: Fighter, buttons: number): boolean => !!(buttons & Btn.Down) && f.drop === 0;

const standingOn = (f: { x: number; y: number }, env: Env): Solid | null => env.solids.find((s) => Math.abs(f.y - s.y) < 1.5 && f.x + BODY_W / 2 > s.x && f.x - BODY_W / 2 < s.x + s.w) ?? null;

/** Un solide qui bouge emporte ce qui est posé dessus. */
function carry(f: { x: number; y: number }, half: number, env: Env): void {
  const s = env.solids.find((o) => {
    const x = o.x - (o.dx ?? 0);
    return Math.abs(f.y - (o.y - (o.dy ?? 0))) < 1.5 && f.x + half > x && f.x - half < x + o.w;
  });
  if (!s) return;
  f.x += (s.dx ?? 0) + (s.slide ?? 0) * dt;
  f.y += s.dy ?? 0;
}

/** Le corps touche-t-il ce solide ? Appelé des milliers de fois par seconde : aucun objet créé. */
const within = (f: { x: number; y: number }, s: Rect): boolean => f.x - BODY_W / 2 < s.x + s.w && f.x + BODY_W / 2 > s.x && f.y - BODY_H < s.y + s.h && f.y > s.y;

/** Un tronçon de poutre : une marche qui ne descend pas jusqu'au sol. */
const beam = (s: Solid): boolean => !!s.hill && s.h < 100;

function moveAndCollide(f: Fighter, env: Env, buttons: number, down: boolean, out: StepOut): void {
  const wasGround = f.ground;
  if (wasGround) carry(f, BODY_W / 2, env);
  const prevBottom = f.y;
  f.x += f.vx * dt;
  for (const s of env.solids) {
    if (s.thin || s.bounce || beam(s) || !within(f, s)) continue;
    // Raté de peu : les pieds accrochent le rebord.
    if (f.act !== Act.Stun && f.vy > -260 && f.y - s.y < LEDGE) {
      f.y = s.y;
      f.vy = 0;
      continue;
    }
    if (f.vx > 0) f.x = s.x - BODY_W / 2;
    else if (f.vx < 0) f.x = s.x + s.w + BODY_W / 2;
    // Projeté contre un mur, on ricoche.
    f.vx = f.act === Act.Stun ? -f.vx * 0.72 : 0;
  }
  if (env.doors) cross(f, env.doors);
  f.y += f.vy * dt;
  f.ground = false;
  // Tenir Bas en l'air traverse tout ; au sol, un appui suffit à descendre d'une plateforme.
  const through = f.drop > 0 || (down && !wasGround);
  for (const s of env.solids) {
    if (!within(f, s)) continue;
    const fromAbove = f.vy >= 0 && prevBottom <= Math.max(s.y, s.y - (s.dy ?? 0)) + 1;
    if (s.drag) {
      if (fromAbove) scrape(f, s.y, s.drag, out);
    } else if (s.bounce) {
      if (fromAbove) spring(f, s.y, buttons & Btn.Jump ? BOUNCE_HIGH : BOUNCE_V, out);
    } else if (s.thin) {
      // Plateforme fine : on ne s'y pose qu'en tombant d'au-dessus.
      if (fromAbove && !through) land(f, s.y);
    } else if (fromAbove) land(f, s.y);
    else if (beam(s)) {
      // Une poutre qui bascule : on monte dessus, ou elle pousse vers le bas. Jamais de côté, tronçon après tronçon.
      if (f.y - s.y < s.h && f.vy > -260) land(f, s.y);
      else {
        // Peu à peu : dessous, on est repoussé, pas téléporté.
        f.y = Math.min(f.y + 16, Math.max(f.y, s.y + s.h + BODY_H));
        f.vy = Math.max(f.vy, f.act === Act.Stun ? -f.vy * 0.45 : 0);
      }
    } else if (f.vy < 0 && prevBottom - BODY_H >= s.y + s.h - 1) {
      f.y = s.y + s.h + BODY_H;
      // Projeté au plafond, on en redescend plus vite.
      f.vy = f.act === Act.Stun ? -f.vy * 0.45 : 0;
    } else f.x = f.x < s.x + s.w / 2 ? s.x - BODY_W / 2 : s.x + s.w + BODY_W / 2;
  }
  // Une pente se descend les pieds au sol.
  if (wasGround && !f.ground && f.vy >= 0 && f.vy < 160 && f.act !== Act.Stun && !through) {
    let y = Infinity;
    for (const s of env.solids) if (s.hill && s.y >= f.y - 1 && s.y - f.y < 26 && s.y < y && f.x + BODY_W / 2 > s.x && f.x - BODY_W / 2 < s.x + s.w) y = s.y;
    if (y < Infinity) land(f, y);
  }
  if (!f.ground) return;
  f.jumps = 1;
  // Le sol rebondit : plus haut si l'on tient Sauter.
  if (env.hop && f.act !== Act.Stun) return spring(f, f.y, buttons & Btn.Jump ? 1330 : 700, out);
  // Échasse à ressort : chaque pas est un bond.
  if (f.item === Item.Pogo && f.act !== Act.Stun) {
    spring(f, f.y, buttons & Btn.Jump ? 1450 : 830, out);
    spend(f);
  }
}

/** Une porte franchie mène à l'autre, avec le même élan. */
function cross(o: { x: number; y: number }, d: NonNullable<Env["doors"]>): void {
  if (o.y <= d.top || o.y > d.bottom) return;
  if (o.x < d.left) o.x += d.right - d.left;
  else if (o.x > d.right) o.x -= d.right - d.left;
}

function spring(f: Fighter, y: number, v: number, out: StepOut): void {
  f.y = y;
  f.vy = -v;
  f.ground = f.rising = false;
  f.jumps = 1;
  out.bounced = true;
}

/** Toucher un sol qui file à toute allure : ça râpe, et ça renvoie en arrière. Joué aussi par la prédiction. */
function scrape(f: Fighter, y: number, speed: number, out: StepOut): void {
  // Assez haut pour repasser le bord d'un wagon : entre deux voitures, on ne reste pas prisonnier.
  spring(f, y, 1420, out);
  // D'autant plus loin qu'on est amoché : on ne rebondit pas indéfiniment derrière le train.
  f.vx = speed * (0.88 + f.dmg * 0.016);
  f.act = Act.Stun;
  f.actT = 22;
  f.charge = 0;
  if (f.inv === 0) f.dmg = Math.min(999, f.dmg + 24);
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

interface Past {
  x: number;
  y: number;
  alive: boolean;
  act: number;
  ground: boolean;
}

/** Un bonhomme tel que le montrait l'image du tick `w.tick - back` : elle est prise après le pas, notée au tick d'avant. */
function pastPos(w: World, slot: number, back: number): Past | null {
  const t = w.tick - back - 1;
  const h = w.history[((t % HISTORY) + HISTORY) % HISTORY];
  return h && h.tick === t ? (h.pos[slot] ?? null) : null;
}

interface Blow {
  dmg: number;
  base: number;
  growth: number;
  angle: number;
}

/** Manches d'une vie : on part loin, vite. */
const POWER = 1;

/** Force d'un coup (px/s), avant les séries : de base, puis proportionnelle aux dégâts accumulés. */
export const force = (v: { dmg: number; item: number }, b: Pick<Blow, "dmg" | "base" | "growth">): number => (b.base + b.growth * Math.min(999, v.dmg + b.dmg)) * POWER * (v.item === Item.Enclume ? 0.35 : 1);

/**
 * Arrêt à l'impact (ticks), pour les deux : 7 pour le premier coup d'une manche, 16 pour celui qui éjecte. C'est lui
 * qui donne son poids au coup, et le temps au serveur de le confirmer (voir docs/playtests, « frappe »).
 */
export const stopFor = (kb: number): number => Math.round(Math.max(6, Math.min(16, 3.2 + kb / 108)));

/** Projeté, on part bien plus vite que la force ne le dit, puis l'air freine : même distance, tout autre départ. */
const BURST = 1.6;
const BRAKE = 0.0036;
const EASE = 2200;

/** Sous cette force, un coup faible ; au-dessus de la seconde, un coup qui éjecte. */
export const HARD = 760;
export const HUGE = 1200;

/** Ce qui l'attend, s'il ne reprend pas la main avant de sortir de l'arène : 1 KO certain, 2 KO qui finit la manche. */
function doomed(w: World, v: Fighter, env: Env): 0 | 1 | 2 {
  const g = { ...v, stop: 0 };
  for (let k = v.actT; k > 0; k--) {
    stepFighter(g, 0, env);
    // Encore sonné, déjà trop loin pour revenir : c'est joué.
    const lost = k === 1 && g.vy > 0 && (g.x < BLAST.left + 110 || g.x > BLAST.right - 110);
    if (!lost && g.x > BLAST.left && g.x < BLAST.right && g.y > BLAST.top && g.y < BLAST.bottom) continue;
    const left = new Set(w.fighters.filter((f) => f.lives > (f === v ? 1 : 0)).map((f) => f.team));
    return left.size > 1 ? 1 : 2;
  }
  return 0;
}

/** Le coup est porté : l'annoncer. S'il est fatal, la victime reste suspendue un instant avant de partir. */
function tell(w: World, ev: BrEvent[], a: number, v: Fighter, x: number, y: number, kb: number): void {
  const arena = arenaOf(w);
  const fatal = kb < HARD ? 0 : doomed(w, v, envAt(arena, w.hazard, w.tick, w.wheel, w.cracks));
  if (fatal) v.stop = fatal === 2 ? 32 : 22;
  ev.push({ e: "hit", a, v: v.slot, x, y, kb: Math.round(kb), fatal });
}

/** Applique un coup à une victime : dégâts, éjection proportionnelle aux dégâts accumulés, court arrêt à l'impact. */
function strike(v: Fighter, from: Fighter | null, src: number, b: Blow, dirX: number): number {
  const raw = force(v, b);
  v.dmg = Math.min(999, v.dmg + b.dmg);
  // Personne ne reste enfermé dans une série : dès le troisième coup, il part plus loin et se reprend plus vite.
  v.combo++;
  const spree = Math.max(0, v.combo - 2);
  const kb = raw + spree * 150 * (heavy(v) ? 0.35 : 1);
  const rad = (b.angle * Math.PI) / 180;
  v.vx = Math.cos(rad) * kb * dirX * BURST;
  v.vy = -Math.sin(rad) * kb * BURST;
  v.ground = v.rising = false;
  v.coyote = v.drop = 0;
  v.act = Act.Stun;
  v.actT = Math.round(Math.min(46, 8 + kb / 38) / (1 + spree * 0.8));
  v.charge = 0;
  // Un peu moins que celui qui frappe : à l'écran, l'autre est déjà figé depuis que le coup l'a touché.
  v.stop = stopFor(kb) - 1;
  if (from) v.lastHitter = from.slot;
  v.lastSrc = src;
  return kb;
}

const friendly = (a: Fighter, b: Fighter) => a.team === b.team && a !== b;

/**
 * Ce que joue un bonhomme à ce tick : des boutons tenus, ou la liste des boutons à rejouer d'un coup
 * quand ses paquets arrivent en retard (vide : rien reçu, il attend). undefined : comme avant.
 */
export type Played = number | undefined | readonly number[];

/** Un tick du monde. played[slot] : voir Played ; late[slot] : pas qu'il a encore de retard après ce tick ; views[slot] : pour chaque pas joué, le tick que montrait son écran. */
export function stepWorld(w: World, played: Played[], late: readonly number[] = [], views: readonly (readonly number[])[] = []): BrEvent[] {
  // La manche gagnée, le monde continue de vivre le temps du mot de la fin : on ne fige rien.
  const ev: BrEvent[] = [];
  const arena = arenaOf(w);
  if (!w.ended) scheduleHazard(w);
  if (w.hazard?.kind === Hz.Averse && !w.ended) downpour(w);
  const env = envAt(arena, w.hazard, w.tick, w.wheel, w.cracks);

  // 1. Contrôle + physique, puis coups. Un retardataire rattrape ses pas un par un, chacun avec le décor
  // de son propre tick : il obtient exactement ce que son écran lui a montré, coups compris.
  const plans = w.fighters.map((f) => {
    const b = played[f.slot];
    return typeof b === "object" ? b : [b ?? f.prevButtons];
  });
  const rounds = Math.max(1, ...plans.map((p) => p.length));
  // La protection dure un temps, pas un nombre de pas : se taire ne la prolonge pas, rattraper ne la raccourcit pas.
  const safe = new Map(w.fighters.map((f) => [f, f.inv]));
  const shield = (f: Fighter): void => {
    const was = safe.get(f)!;
    if (was && f.inv <= was) f.inv = was - (env.beat ? 1 : 0);
  };
  for (const f of w.fighters) if (!plans[f.slot]!.length) shield(f);
  for (let r = 0; r < rounds; r++) {
    const moved = w.fighters.filter((f) => {
      const b = plans[f.slot]![r - (rounds - plans[f.slot]!.length)];
      if (b === undefined) return false;
      const view = views[f.slot]?.[r - (rounds - plans[f.slot]!.length)];
      if (view !== undefined) f.viewTick = Math.min(w.tick, Math.max(w.tick - HISTORY + 4, view));
      if (f.act === Act.Dead) f.prevButtons = b;
      else {
        const back = rounds - 1 - r + (late[f.slot] ?? 0);
        control(w, f, b, back ? envAt(arena, w.hazard, w.tick - back, clocked(arena) ? wheelAt(w.hazard, w.tick, w.wheel, w.tick - back) : 0, w.cracks) : env, ev);
        if (plans[f.slot]!.length > 1) shield(f);
      }
      return true;
    });
    melee(w, moved, ev);
    stomps(w, moved, ev);
  }
  for (const f of w.fighters) {
    if (f.act !== Act.Dead || f.lives <= 0 || --f.actT > 0) continue;
    respawn(w, f, arena);
    ev.push({ e: "respawn", p: f.slot });
  }

  // Une dalle fragile se fissure dès qu'on y pose le pied ; elle revient plus tard.
  arena.fragile?.forEach((i, k) => {
    const c = w.cracks[k]!;
    const s = env.solids[i]!;
    if (c && w.tick >= c + CRACK + GONE) w.cracks[k] = 0;
    else if (!c && w.fighters.some((f) => f.ground && f.act !== Act.Dead && Math.abs(f.y - s.y) < 2 && f.x > s.x - 14 && f.x < s.x + s.w + 14)) w.cracks[k] = Math.max(1, w.tick);
  });

  // 2. Dangers du lieu et de l'événement.
  shove(w, arena, env, ev);
  hazards(w, arena, ev);

  // 3. Projectiles et pièges.
  stepProjectiles(w, env, ev);

  // 4. Objets au sol : apparition, chute.
  {
    if (w.settings.items && w.tick >= w.nextItemTick) {
      w.nextItemTick = w.tick + (4 + rand(w, 3)) * TICK_RATE;
      if (w.items.filter((i) => i.kind < HEAVY).length < MAX_ITEMS) {
        const sp = arena.itemSpawns[rand(w, arena.itemSpawns.length)]!;
        w.items.push(loosen(1 + rand(w, ITEM_KINDS), sp.x, sp.y - 260, { id: w.nextId++, a: rand(w, 628) / 100, va: rand(w, 9) - 4, vx: rand(w, 121) - 60 }));
      }
    }
    for (const it of [...w.items]) {
      tumble(it, env);
      bump(w, it, ev);
      if (--it.life <= 0 || it.y > BLAST.bottom) w.items = w.items.filter((x) => x !== it);
    }
  }

  // 5. KO hors de l'arène.
  for (const f of w.fighters) {
    if (f.act === Act.Dead) continue;
    if (f.x < BLAST.left || f.x > BLAST.right || f.y < BLAST.top || f.y > BLAST.bottom) {
      ev.push({ e: "ko", v: f.slot, by: f.lastHitter, src: f.lastSrc, x: Math.max(0, Math.min(ARENA_W, f.x)), y: Math.max(0, Math.min(ARENA_H, f.y)) });
      const killer = w.fighters[f.lastHitter];
      if (killer && killer !== f && !friendly(killer, f)) killer.kos++;
      f.lives--;
      f.act = Act.Dead;
      f.actT = RESPAWN_TICKS;
      f.vx = f.vy = f.stop = 0;
      f.item = Item.None;
      f.uses = 0;
      f.charge = 0;
    }
  }

  // 6. Historique (rewind), puis fin de manche.
  w.history[w.tick % HISTORY] = { tick: w.tick, pos: w.fighters.map((f) => ({ x: f.x, y: f.y, alive: f.act !== Act.Dead, act: f.act, ground: f.ground })) };
  if (clocked(arena)) w.wheel += wheelRate(w.hazard, w.tick);
  w.tick++;
  if (w.ended) return ev;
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

/** Un pas d'un bonhomme, et ses intentions (tirer, ramasser, lancer). */
function control(w: World, f: Fighter, buttons: number, env: Env, ev: BrEvent[]): void {
  const back = f.viewTick < 0 ? 0 : Math.max(0, Math.min(MAX_REWIND_TICKS, w.tick - f.viewTick));
  const side = aimAt(f, buttons, w.fighters.filter((o) => o !== f && !friendly(f, o) && o.act !== Act.Dead).map((o) => (back ? pastPos(w, o.slot, back) : null) ?? o));
  if (side) f.face = side;
  const it = wantsItem(f, buttons) ? w.items.find((i) => i.kind < HEAVY && reaches(f, i)) : undefined;
  const out = stepFighter(f, it ? buttons & ~Btn.Attack : buttons, env);
  if (it) {
    f.prevButtons = buttons;
    take(w, f, it, ev);
  }
  if (out.jumped) ev.push({ e: "jump", p: f.slot });
  if (out.bounced) ev.push({ e: "bounce", p: f.slot });
  if (out.fired >= 0) {
    const p = loose(f, out.fired);
    w.projectiles.push({ ...p, id: w.nextId++ });
    ev.push({ e: "fire", p: f.slot, power: Math.round(p.power * 100) });
  }
  if (out.shot) {
    w.projectiles.push({ ...ball(f), id: w.nextId++ });
    ev.push({ e: "fire", p: f.slot, power: 200 });
  }
  if (out.used) use(w, f, ev);
}

/** Tire un événement de temps en temps : jamais deux à la fois, jamais deux fois le même de suite. */
function scheduleHazard(w: World): void {
  const often = w.settings.events === "beaucoup";
  if (w.hazard && hazardPhase(w.hazard, w.tick).over) {
    w.lastHazard = w.hazard.kind;
    w.hazard = null;
    w.nextHazardTick = w.tick + Math.round((often ? 1.5 + rand(w, 3) : 5 + rand(w, 5)) * TICK_RATE);
  }
  if (!w.settings.events || w.settings.events === "aucun" || w.hazard || w.tick < w.nextHazardTick) return;
  const list = HAZARD_KINDS.filter((k) => k !== w.lastHazard && (k !== Hz.Verglas || !arenaOf(w).solids.some((s) => s.ice)) && !arenaOf(w).without?.includes(k));
  w.hazard = { kind: list[rand(w, list.length)]!, from: w.tick, roll: rand(w, 65_536) };
  w.hazardHits = [];
}

/** Il pleut des objets : de quoi s'armer, et de quoi se faire assommer. */
function downpour(w: World): void {
  const { t, on } = hazardPhase(w.hazard, w.tick);
  if (!on || (t - WARN) % 18 !== 0) return;
  const heavyOne = rand(w, 10) < 4;
  const kind = heavyOne ? [Item.Poutre, Item.Caisse, Item.Tonneau][rand(w, 3)]! : 1 + rand(w, ITEM_KINDS);
  w.items.push(loosen(kind, 260 + rand(w, 1081), -220, { id: w.nextId++, a: rand(w, 628) / 100, va: rand(w, 11) - 5, vx: rand(w, 161) - 80, vy: 260, life: 9 * TICK_RATE }));
}

/**
 * Corps à corps, avec compensation de latence (là où l'attaquant voyait la victime). Tous les coups du
 * tick sont relevés avant d'être appliqués : deux poings qui partent ensemble portent tous les deux.
 */
function melee(w: World, attackers: Fighter[], ev: BrEvent[]): void {
  const landed: { a: Fighter; v: Fighter; def: AttackDef; box: Rect }[] = [];
  for (const a of attackers) {
    const box = attackRect(a);
    if (!box) continue;
    whack(w, a, box);
    const back = a.viewTick < 0 ? 0 : Math.max(0, Math.min(MAX_REWIND_TICKS, w.tick - a.viewTick));
    for (const v of w.fighters) {
      if (v === a || friendly(a, v) || v.act === Act.Dead || a.hitMask & (1 << v.slot)) continue;
      const seen = (back > 0 ? pastPos(w, v.slot, back) : null) ?? { x: v.x, y: v.y, alive: true, act: v.act, ground: v.ground };
      if (!seen.alive || !overlap(box, hurtRect(seen))) continue;
      a.hitMask |= 1 << v.slot;
      // Encore protégé après sa réapparition : le coup ne fait rien, et ça se voit.
      if (v.inv > 0) ev.push({ e: "clang", x: box.x + box.w / 2, y: box.y + box.h / 2 });
      else landed.push({ a, v, def: attackDef(a), box });
    }
  }
  const pause = new Map<Fighter, number>();
  for (const { a, v, def, box } of landed) {
    const kb = strike(v, a, a.item, def, a.actDir === 1 ? (v.x >= a.x ? 0.3 : -0.3) : a.face);
    tell(w, ev, a.slot, v, box.x + box.w / 2, box.y + box.h / 2, kb);
    pause.set(a, Math.max(pause.get(a) ?? 0, stopFor(force({ dmg: v.dmg - def.dmg, item: v.item }, def))));
    if (a.item === Item.Poisson && v.item) dropItem(w, v, ev);
  }
  for (const a of new Set(landed.map((l) => l.a))) {
    if (a.act === Act.Attack) a.stop = pause.get(a)!;
    if (WEAPONS[a.item]) spend(a);
  }
}

/** Ce qu'un objet lancé, ou une poutre qui tombe, fait à qui il cogne : selon son poids et sa vitesse. */
function bump(w: World, o: Loose, ev: BrEvent[]): void {
  const speed = Math.hypot(o.vx, o.vy) + Math.abs(o.va) * 6;
  const heavyOne = o.kind >= HEAVY;
  if (speed < (heavyOne ? 330 : 420)) {
    if (speed < 200) o.owner = -1;
    if (o.rest > 0) (o.owner = -1), (o.hits = 0);
    return;
  }
  // Un objet qui tombe tout seul ne blesse que s'il est lourd.
  if (o.owner < 0 && !heavyOne) return;
  const { l, t, mass } = SHAPES[o.kind]!;
  const owner = w.fighters[o.owner] ?? null;
  for (const f of w.fighters) {
    if (o.hits & (1 << f.slot) || f.act === Act.Dead || f.inv > 0 || (owner && friendly(owner, f))) continue;
    const body = hurtRect(f);
    let hit = false;
    for (let k = -1; k <= 1 && !hit; k += 0.5) hit = overlap(body, { x: o.x + Math.cos(o.a) * l * k - t, y: o.y + Math.sin(o.a) * l * k - t, w: t * 2, h: t * 2 });
    if (!hit) continue;
    o.hits |= 1 << f.slot;
    const push = Math.sign(o.vx) || (f.x >= o.x ? 1 : -1);
    const kb = strike(f, owner, o.kind, { dmg: 6 + mass * 4, base: 260 + Math.min(900, speed) * 0.22 * (0.6 + mass * 0.4), growth: 7, angle: 36 }, push);
    tell(w, ev, owner ? owner.slot : f.slot, f, o.x, o.y, kb);
    o.vx *= heavyOne ? 0.7 : -0.28;
    o.vy = heavyOne ? o.vy * 0.8 : -230;
    o.va *= -0.6;
  }
}

/** Les coups portent aussi sur les objets : ils partent dans le sens du poing, et deviennent dangereux. */
function whack(w: World, a: Fighter, box: Rect): boolean {
  let any = false;
  for (const o of w.items) {
    const { l, mass } = SHAPES[o.kind]!;
    if (o.hits & (256 << a.slot) || !overlap(box, { x: o.x - l * 0.8, y: o.y - 14, w: l * 1.6, h: 28 })) continue;
    const v = 980 / (0.5 + mass * 0.5);
    o.vx = a.actDir === 1 ? o.vx * 0.3 : a.face * v;
    o.vy = a.actDir === 1 ? -v : -v * 0.42;
    o.va = a.face * (13 / (0.6 + mass * 0.4));
    o.rest = 0;
    o.owner = a.slot;
    o.hits = (1 << a.slot) | (256 << a.slot);
    any = true;
  }
  return any;
}

/** Giflé par un poisson, on lâche ce qu'on tient. */
function dropItem(w: World, v: Fighter, ev: BrEvent[]): void {
  ev.push({ e: "disarm", v: v.slot, kind: v.item });
  w.items.push(loosen(v.item, v.x, v.y - 44, { id: w.nextId++, vx: v.vx * 0.5, vy: -330, va: v.face * -9, uses: v.uses, hits: 0x3f00 }));
  v.item = Item.None;
  v.uses = 0;
}

/** Tomber sur une tête, avec une échasse ou une enclume. */
function stomps(w: World, movers: Fighter[], ev: BrEvent[]): void {
  for (const a of movers) {
    const anvil = heavy(a);
    if ((a.item !== Item.Pogo && !anvil) || a.act === Act.Dead || a.stop > 0 || a.vy < (anvil ? 650 : 120)) continue;
    const feet = { x: a.x - 24, y: a.y - 14, w: 48, h: 26 };
    const v = w.fighters.find((o) => o !== a && !friendly(a, o) && o.act !== Act.Dead && o.inv === 0 && overlap(feet, { x: o.x - BODY_W / 2, y: o.y - BODY_H - 4, w: BODY_W, h: 34 }));
    if (!v) continue;
    const side = v.x >= a.x ? 1 : -1;
    const kb = strike(v, a, a.item, anvil ? { dmg: 16, base: 540, growth: 9.5, angle: 35 } : { dmg: 6, base: 270, growth: 5.5, angle: 44 }, side);
    tell(w, ev, a.slot, v, v.x, v.y - BODY_H, kb);
    a.vy = anvil ? -460 : -1070;
    a.stop = 3;
    a.jumps = 1;
    spend(a);
  }
}

/** Une poutrelle suspendue qui balance bouscule qui se trouve sur sa route ; dessus, elle porte. */
function shove(w: World, arena: ArenaDef, env: Env, ev: BrEvent[]): void {
  arena.movers?.forEach((m, k) => {
    const s = env.solids[arena.solids.length + k];
    const speed = (s?.dx ?? 0) / DT;
    if (m.kind !== "swing" || !s || Math.abs(speed) < 130) return;
    // Seul le bout qui avance cogne : sur le côté, pas par-dessous.
    const tip = { x: speed > 0 ? s.x + s.w - 14 : s.x - 6, y: s.y - 2, w: 20, h: 22 };
    for (const f of w.fighters) {
      if (f.act === Act.Dead || f.act === Act.Stun || f.inv > 0 || f.y <= s.y + 4 || !overlap(tip, hurtRect(f))) continue;
      const kb = strike(f, null, Item.Poutre, { dmg: 5, base: 240 + Math.abs(speed), growth: 4, angle: 28 }, Math.sign(speed));
      tell(w, ev, f.slot, f, speed > 0 ? s.x + s.w : s.x, s.y + 8, kb);
    }
  });
}

function hazards(w: World, arena: ArenaDef, ev: BrEvent[]): void {
  for (const d of dangersAt(arena, w.hazard, w.tick)) {
    for (const f of w.fighters) {
      if (f.act === Act.Dead || f.inv > 0 || (w.hazardHits[d.id] ?? 0) & (1 << f.slot) || !overlap(d, bodyRect(f))) continue;
      w.hazardHits[d.id] = (w.hazardHits[d.id] ?? 0) | (1 << f.slot);
      const kb = strike(f, null, HAZARD_SRC + w.hazard!.kind, d, d.dir || (f.x >= d.x + d.w / 2 ? 1 : -1));
      tell(w, ev, f.slot, f, f.x, f.y - 40, kb);
    }
  }
}

/** Cet objet est-il à portée de main ? */
export const reaches = (f: { x: number; y: number }, i: { x: number; y: number }): boolean => Math.abs(i.x - f.x) < 42 && i.y > f.y - BODY_H - 14 && i.y < f.y + 16;

/** Frapper, les mains vides, devant un objet : il le ramasse. Une seule touche suffit pour s'armer et se battre. */
export const wantsItem = (f: Fighter, buttons: number): boolean => f.item === Item.None && !!(buttons & ~f.prevButtons & Btn.Attack) && f.act === Act.Free && f.cd <= 1 && f.stop === 0;

/**
 * Frapper sans pousser de côté vise l'adversaire au contact, même s'il vient de passer dans son dos : on
 * tapait trop souvent dans le vide. Rend le sens à prendre, ou 0.
 */
export function aimAt(f: Fighter, buttons: number, foes: Iterable<{ x: number; y: number }>): -1 | 0 | 1 {
  if (!(buttons & ~f.prevButtons & Btn.Attack) || buttons & (Btn.Left | Btn.Right | Btn.Up) || f.act !== Act.Free) return 0;
  let best = 76;
  let side: -1 | 0 | 1 = 0;
  for (const o of foes) {
    const d = Math.abs(o.x - f.x);
    if (d >= best || d < 3 || Math.abs(o.y - f.y) > 70) continue;
    best = d;
    side = o.x > f.x ? 1 : -1;
  }
  return side === f.face ? 0 : side;
}

/** Il prend l'objet en main, avec ce qu'il lui reste d'usages. */
export function grab(f: Fighter, kind: number, uses = ITEMS[kind]?.uses ?? 1): void {
  f.item = kind;
  f.uses = uses;
}

/** Une arme lancée redevient un objet libre : elle tournoie, cogne, retombe, et se ramasse encore. */
export function hurl(f: Fighter): Loose {
  const up = f.prevButtons & Btn.Up;
  const heft = SHAPES[f.item]!.mass;
  const speed = 1120 / (0.75 + heft * 0.25);
  const o = loosen(f.item, f.x + f.face * 20, f.y - 58, { vx: f.face * (up ? speed * 0.28 : speed) + f.vx * 0.45, vy: up ? -speed * 0.95 : -190, a: f.face > 0 ? 0 : Math.PI, va: f.face * 17, uses: f.uses, owner: f.slot, hits: 1 << f.slot });
  f.item = Item.None;
  f.uses = 0;
  f.cd = 8;
  return o;
}

/** Il lance ce qu'il tient. Joué aussi par le client, qui voit son lancer partir à l'image suivante. */
export function toss(f: Fighter): Projectile {
  const kind = THROWN[f.item]!;
  const up = f.prevButtons & Btn.Up;
  const flat = kind === Proj.Grappin || kind === Proj.Boomerang;
  const p: Projectile = {
    id: 0,
    kind,
    item: f.item,
    owner: f.slot,
    x: f.x + f.face * 18,
    y: f.y - 60,
    vx: f.face * (kind === Proj.Boomerang ? 1250 : flat ? (up ? 900 : 1700) : up ? 200 : 780) + f.vx * (flat ? 0 : 0.5),
    vy: kind === Proj.Boomerang ? (up ? -420 : 0) : flat ? (up ? -1350 : -60) : up ? -980 : -300,
    life: kind === Proj.Grappin ? PLUNGE : 240,
    // Le boomerang retient de quel côté il est parti.
    power: kind === Proj.Boomerang && f.face > 0 ? 1 : 0,
    hits: 0,
    on: -1,
  };
  if (kind === Proj.Boomerang) p.life = f.uses;
  // L'enclume ne se lance pas, elle se lâche.
  if (kind === Proj.Enclume) Object.assign(p, { x: f.x + f.face * 26, y: f.y - 30, vx: f.vx * 0.3, vy: 120 });
  if (kind === Proj.Grappin && f.uses > 1) f.uses--;
  else {
    f.item = Item.None;
    f.uses = 0;
  }
  f.cd = kind === Proj.Grappin ? 22 : 8;
  return p;
}

/** Flèche : sans charge elle pique du nez tout de suite ; chargée longtemps, elle file. */
export function loose(f: Fighter, charge: number): Projectile {
  const p = Math.round(charge * 100) / 100;
  const speed = 220 + 1450 * p * p;
  const ang = f.actDir === 1 ? (-75 * Math.PI) / 180 : (-6 * Math.PI) / 180;
  return { id: 0, kind: Proj.Fleche, item: Item.Arc, owner: f.slot, x: f.x + f.face * 20, y: f.y - 58, vx: Math.cos(ang) * speed * (f.actDir === 1 ? 0.25 * f.face : f.face), vy: Math.sin(ang) * speed, life: 180, power: p, hits: 0, on: -1 };
}

/** Le boulet, et une charge de moins. */
export function ball(f: Fighter): Projectile {
  const d = f.actDir;
  const p: Projectile = { id: 0, kind: Proj.Boulet, item: Item.Canon, owner: f.slot, x: f.x + (d ? 0 : f.face * 34), y: f.y - (d === 1 ? 96 : d === 2 ? -6 : 46), vx: d ? 0 : f.face * 1500, vy: d === 1 ? -1450 : d === 2 ? 1300 : -90, life: 120, power: 0, hits: 0, on: -1 };
  spend(f);
  return p;
}

/** Le grappin a mordu en (x, y) : il s'y tire. */
export function reel(f: Fighter, x: number, y: number): void {
  const [dx, dy] = [x - f.x, y - (f.y - 50)];
  const l = Math.hypot(dx, dy) || 1;
  f.vx = (dx / l) * 1080;
  f.vy = Math.min(-160, (dy / l) * 1180 - 120);
  Object.assign(f, { ground: false, jumps: 1, coyote: 0, rising: false });
}

const corner = { x: 0, y: 0 };

/**
 * Un pas d'un objet libre : pesanteur, rotation, chocs par ses quatre coins, frottement, puis repos. Joué
 * par le serveur et rejoué chez chaque joueur : même départ, même trajectoire.
 */
export function tumble(o: Pick<Loose, "kind" | "x" | "y" | "vx" | "vy" | "a" | "va" | "rest">, env: Env): void {
  dt = DT * env.pace;
  const { l, t, bounce } = SHAPES[o.kind] ?? SHAPES[Item.Epee]!;
  if (o.rest > 12) {
    // Couché : il suit ce qui le porte, tant que quelque chose le porte.
    const foot = { x: o.x, y: o.y + t };
    const s = env.solids.find((q) => !q.drag && Math.abs(foot.y - (q.y - (q.dy ?? 0))) < 2.5 && o.x > q.x - (q.dx ?? 0) - 2 && o.x < q.x - (q.dx ?? 0) + q.w + 2);
    if (s) {
      o.x += (s.dx ?? 0) + (s.slide ?? 0) * dt;
      o.y = s.y - t;
      return;
    }
    o.rest = 0;
  }
  o.vy = Math.min(1500, o.vy + 2300 * env.gravity * dt);
  o.x += o.vx * dt;
  o.y += o.vy * dt;
  o.a += o.va * dt;
  if (env.doors) cross(o, env.doors);
  const c = Math.cos(o.a);
  const n = Math.sin(o.a);
  const inertia = (l * l + t * t) / 2.4;
  let touching = false;
  for (const s of env.solids) {
    if (o.x + l + t < s.x || o.x - l - t > s.x + s.w || o.y + l + t < s.y || o.y - l - t > s.y + s.h) continue;
    for (let k = 0; k < 4; k++) {
      const [u, v] = [k & 1 ? l : -l, k & 2 ? t : -t];
      const rx = u * c - v * n;
      const ry = u * n + v * c;
      corner.x = o.x + rx;
      corner.y = o.y + ry;
      if (corner.x < s.x || corner.x > s.x + s.w || corner.y < s.y || corner.y > s.y + s.h) continue;
      const vx = o.vx - o.va * ry;
      const vy = o.vy + o.va * rx;
      const up = corner.y - s.y;
      let [nx, ny, deep] = [0, -1, up];
      if (s.thin) {
        if (vy < 0 || up > vy * dt + 9) continue;
      } else {
        const west = corner.x - s.x;
        const east = s.x + s.w - corner.x;
        const down = s.y + s.h - corner.y;
        if (west < deep && west < east) [nx, ny, deep] = [-1, 0, west];
        else if (east < deep) [nx, ny, deep] = [1, 0, east];
        if (down < deep) [nx, ny, deep] = [0, 1, down];
      }
      o.x += nx * deep * 0.8;
      o.y += ny * deep * 0.8;
      if (ny === -1) touching = true;
      const [sx, sy] = [(s.dx ?? 0) / dt + (s.slide ?? 0) + (s.drag ?? 0) * 0.6, (s.dy ?? 0) / dt];
      const vn = (vx - sx) * nx + (vy - sy) * ny;
      if (vn >= 0) continue;
      const arm = rx * ny - ry * nx;
      const j = (-(1 + (vn < -170 ? bounce : 0)) * vn) / (1 + (arm * arm) / inertia);
      // Frottement : au plus la moitié de l'appui.
      const vt = (vx - sx) * -ny + (vy - sy) * nx;
      const grip = rx * nx + ry * ny;
      const f = Math.max(-0.5 * j, Math.min(0.5 * j, -vt / (1 + (grip * grip) / inertia)));
      const [ix, iy] = [nx * j - ny * f, ny * j + nx * f];
      o.vx += ix;
      o.vy += iy;
      o.va += (rx * iy - ry * ix) / inertia;
    }
  }
  o.va = Math.max(-22, Math.min(22, o.va * (touching ? 0.93 : 0.999)));
  if (!touching || Math.abs(o.vx) + Math.abs(o.vy) > 70 || Math.abs(o.va) > 1.6) {
    o.rest = 0;
    return;
  }
  // Presque arrêté : il finit de se coucher à plat.
  const flat = Math.round(o.a / Math.PI) * Math.PI;
  o.a += (flat - o.a) * 0.25;
  o.vx *= 0.8;
  if (++o.rest <= 12) return;
  o.a = flat;
  o.vx = o.vy = o.va = 0;
}

/** Un pas de vol. Renvoie la surface touchée, s'il y en a une. */
export function fly(p: Pick<Projectile, "kind" | "x" | "y" | "vx" | "vy" | "power">, env: Env): Solid | null {
  dt = DT * env.pace;
  const grav = (p.kind === Proj.Fleche ? 1700 - 1100 * p.power : p.kind === Proj.Grappin || p.kind === Proj.Boomerang ? 0 : p.kind === Proj.Boulet ? 500 : p.kind === Proj.Enclume ? 3000 : 1600) * env.gravity;
  // Il freine, s'arrête, revient.
  if (p.kind === Proj.Boomerang) p.vx += (p.power > 0.5 ? -1 : 1) * 2100 * dt;
  p.vy = Math.min(1600, p.vy + grav * dt);
  p.x += p.vx * dt;
  if (env.doors) cross(p, env.doors);
  p.y += p.vy * dt;
  for (const s of env.solids) if (!s.thin && p.x + 4 > s.x && p.x - 4 < s.x + s.w && p.y + 4 > s.y && p.y - 4 < s.y + s.h) return s;
  if (p.vy > 0) for (const s of env.solids) if (s.thin && p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y - p.vy * dt <= s.y) return s;
  return null;
}

/** La banane se pose et devient une pelure ; la bombe colle là où elle touche. */
export function settle(p: Pick<Projectile, "kind" | "y" | "vx" | "vy">, s: Solid): void {
  if (p.kind === Proj.Banane) p.y = s.y;
  p.kind = p.kind === Proj.Banane ? Proj.Pelure : Proj.Collee;
  p.vx = p.vy = 0;
}
/** Ces deux-là restent où elles touchent. */
export const settles = (kind: number): boolean => kind === Proj.Banane || kind === Proj.Bombe;

/** Posée, la pelure suit ce qui la porte. */
export const rest = (p: { x: number; y: number }, env: Env): void => carry(p, 10, env);

/** Ramasser l'objet sous ses pieds, ou lancer celui qu'on tient. */
function use(w: World, f: Fighter, ev: BrEvent[]): void {
  if (f.item !== Item.None) {
    if (THROWN[f.item]) w.projectiles.push({ ...toss(f), id: w.nextId++ });
    else w.items.push({ ...hurl(f), id: w.nextId++ });
    return;
  }
  const it = w.items.find((i) => i.kind < HEAVY && reaches(f, i));
  if (it) take(w, f, it, ev);
}

function take(w: World, f: Fighter, it: Loose, ev: BrEvent[]): void {
  grab(f, it.kind, it.uses);
  w.items = w.items.filter((x) => x !== it);
  ev.push({ e: "pick", p: f.slot, kind: it.kind });
}

function stepProjectiles(w: World, env: Env, ev: BrEvent[]): void {
  for (const p of [...w.projectiles]) {
    const owner = w.fighters[p.owner];
    const gone = () => (w.projectiles = w.projectiles.filter((x) => x !== p));
    if (p.kind === Proj.Collee) {
      const f = p.on >= 0 ? w.fighters[p.on] : undefined;
      if (f && f.act !== Act.Dead) (p.x = f.x), (p.y = f.y - 46);
      else rest(p, env);
      if (env.beat && --p.life <= 0) {
        explode(w, p, ev);
        gone();
      }
      continue;
    }
    if (p.kind === Proj.Pelure) {
      rest(p, env);
      // Pelure posée : le premier qui marche dessus glisse.
      const v = w.fighters.find((f) => f.ground && f.act !== Act.Dead && f.inv === 0 && overlap(bodyRect(f), { x: p.x - 18, y: p.y - 10, w: 36, h: 10 }));
      if (v) {
        v.act = Act.Stun;
        v.actT = 34;
        v.vx = v.face * 520;
        v.vy = -380;
        v.ground = false;
        v.lastSrc = Item.Banane;
        if (p.owner !== v.slot) v.lastHitter = p.owner;
        ev.push({ e: "slip", p: v.slot });
        gone();
      } else if (--p.life <= 0) gone();
      continue;
    }
    const hitSolid = fly(p, env);
    if (p.kind !== Proj.Boomerang) p.life--;
    const victim = w.fighters.find((f) => f.slot !== p.owner && f.act !== Act.Dead && f.inv === 0 && !(owner && friendly(owner, f)) && overlap(hurtRect(f), { x: p.x - 8, y: p.y - 8, w: 16, h: 16 }));
    if (p.kind === Proj.Boomerang) {
      // Au demi-tour il peut toucher à nouveau ; et qui l'a lancé le rattrape au vol.
      if ((p.vx > 0) !== p.power > 0.5 && !(p.hits & 256)) p.hits = 256;
      if (p.hits & 256 && owner && owner.act !== Act.Dead && owner.item === Item.None && reaches(owner, p)) {
        grab(owner, Item.Boomerang, p.life);
        gone();
        continue;
      }
      if (hitSolid || p.x < BLAST.left || p.x > BLAST.right) {
        if (hitSolid && p.life > 1) w.items.push(loosen(Item.Boomerang, p.x - p.vx * DT, p.y, { id: w.nextId++, vx: -p.vx * 0.2, vy: -200, va: 9, uses: p.life - 1 }));
        gone();
        continue;
      }
      if (victim && !(p.hits & (1 << victim.slot))) {
        p.hits |= 1 << victim.slot;
        const kb = strike(victim, owner ?? null, Item.Boomerang, { dmg: 7, base: 290, growth: 7, angle: 34 }, Math.sign(p.vx) || 1);
        tell(w, ev, p.owner, victim, p.x, p.y, kb);
      }
      continue;
    }
    if (p.kind === Proj.Bombe) {
      if (victim) Object.assign(p, { kind: Proj.Collee, on: victim.slot, vx: 0, vy: 0, life: FUSE });
      else if (hitSolid) (settle(p, hitSolid), (p.life = FUSE));
      else if (p.y > BLAST.bottom) gone();
      continue;
    }
    if (p.kind === Proj.Grappin && hitSolid && !victim) {
      if (owner && owner.act !== Act.Dead && owner.act !== Act.Stun) reel(owner, p.x, p.y);
      ev.push({ e: "clang", x: Math.round(p.x), y: Math.round(p.y) });
      gone();
      continue;
    }
    if (victim?.item === Item.Parapluie && victim.act === Act.Free && Math.sign(p.vx) === -victim.face && p.kind !== Proj.Enclume) {
      // Parapluie ouvert face au tir : il repart d'où il vient.
      p.vx *= -0.8;
      p.vy = Math.min(p.vy, -140);
      p.owner = victim.slot;
      p.life = Math.max(p.life, 30);
      spend(victim);
      ev.push({ e: "clang", x: p.x, y: p.y });
      continue;
    }
    if (victim) {
      const toward = Math.sign(p.vx) || 1;
      if (p.kind === Proj.Chapeau) {
        if (owner && owner.act !== Act.Dead) swap(owner, victim, ev);
      } else {
        const [blow, dirX]: [Blow, number] =
          p.kind === Proj.Fleche
            ? [{ dmg: 5 + 14 * p.power, base: 170 + 520 * p.power, growth: 8.5, angle: 20 }, toward]
            : p.kind === Proj.Boulet
              ? [{ dmg: 14, base: 520, growth: 9.5, angle: 24 }, toward]
            : p.kind === Proj.Grappin && owner
              ? // Tiré vers le lanceur, d'autant plus fort qu'il est loin ; toujours pareil, blessé ou non.
                [{ dmg: 3, base: 260 + Math.min(620, Math.abs(owner.x - victim.x) * 1.35), growth: 0, angle: 22 }, owner.x >= victim.x ? 1 : -1]
              : p.kind === Proj.Enclume
                ? [{ dmg: 14, base: 500, growth: 9.5, angle: 35 }, victim.x >= p.x ? 1 : -1]
                : [{ dmg: 7, base: 340, growth: 7, angle: 35 }, toward];
        const kb = strike(victim, owner ?? null, p.item, blow, dirX);
        tell(w, ev, p.owner, victim, p.x, p.y, kb);
      }
      gone();
      continue;
    }
    if (hitSolid) {
      if (settles(p.kind)) {
        settle(p, hitSolid);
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
    const kb = strike(f, owner && owner !== f ? owner : null, Item.Bombe, { dmg: 11, base: 380, growth: 7.5, angle: 55 }, dx >= 0 ? 1 : -1);
    tell(w, ev, p.owner, f, p.x, p.y, kb);
  }
}

/** Chapeau : chacun se retrouve à la place, et dans l'élan, de l'autre. */
function swap(a: Fighter, v: Fighter, ev: BrEvent[]): void {
  const keep = { x: a.x, y: a.y, vx: a.vx, vy: a.vy, ground: a.ground };
  Object.assign(a, { x: v.x, y: v.y, vx: v.vx * 0.5, vy: Math.min(0, v.vy), ground: v.ground, coyote: 0, rising: false, jumps: 1 });
  Object.assign(v, keep, { coyote: 0, rising: false, act: Act.Stun, actT: 12, charge: 0, lastHitter: a.slot, lastSrc: Item.Chapeau });
  a.stop = v.stop = 5;
  ev.push({ e: "swap", a: a.slot, v: v.slot });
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
    lastSrc: 0,
    charge: 0,
    cd: 0,
    stop: 0,
    combo: 0,
    drop: 0,
    coyote: 0,
    rising: false,
  });
}
