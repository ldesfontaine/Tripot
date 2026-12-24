import { ALLURE } from "./allure.js";
import { Key, St, Team, eyeOf } from "./body.js";
import { PROPS, propRadius } from "./props.js";
import type { Space } from "./space.js";

/*
 * La caméra d'épaule. Une seule, pour l'écran qui la montre et pour le serveur qui décide de ce qu'elle voit : sans cela, on regarde par-dessus
 * un paravent un sol que le serveur croit caché, et quelqu'un en sort de nulle part.
 *  - `goalOf` : où elle se pose, une fois calme ; `cameraOf` : le point lui-même ;
 *  - `Chase` : la même, qui y va en douceur, image après image.
 */

export interface CamBody {
  x: number;
  y: number;
  z: number;
  k: number;
  duck: boolean | number;
  st: number;
  /** En l'air : la caméra ne suit pas tout le saut. */
  air?: boolean;
}
export interface P3 {
  x: number;
  y: number;
  z: number;
}
/** Autre chose qui l'arrête, à l'image seulement (une enseigne) : distance le long de ce regard. */
export type Stop = (x: number, y: number, z: number, u: P3) => number;

/** Écarts de part et d'autre du regard où rien ne doit s'interposer (m). */
const WHISKERS = [0.34, -0.34] as const;
const NEAREST = 0.25;
/** En levant les yeux, elle se rapproche plutôt que de descendre sous cette hauteur ; jamais plus près que ce recul. */
const KNEE = 1.1;
/** Sous un plancher qui commence derrière lui (une échelle dans son trou, la sortie d'une bouche) : elle reste dessous tant qu'il y a cette place (m). */
const UNDER = 0.9;
/** Collée au dos par un meuble bas : elle peut le survoler d'autant, si elle y gagne ce recul. */
const PERCH = [0.2, 0.4, 0.6] as const;
const TIGHT = 0.9;
const ROOMY = 1.6;
const CLOSE = 1.3;

interface Rig {
  lift: number;
  side: number;
  want: number;
  /** Hauteur que le plafond permet, au-dessus des pieds. */
  top: number;
  crawl: boolean;
}
/** Hauteur, écart et recul voulus, sans regarder les murs. */
function rigOf(space: Space, b: CamBody, team: number, yaw: number): Rig {
  const roof = space.ray(b.x, b.y, b.z + 0.4, b.x, b.y, b.z + 4.4, false) + 0.4;
  const top = Math.max(0.5, roof - 0.2);
  if (b.k >= 0) return { lift: Math.min(1.75, PROPS[b.k]!.h + 0.35), side: 0.25, want: 2.5 + propRadius(b.k) * 1.6, top, crawl: false };
  // Dans un conduit ou sous la scène : elle descend avec le corps, juste derrière lui.
  if (roof < 1.35) return { lift: 0.72, side: 0.16, want: 1.5, top, crawl: true };
  let lift = b.duck || b.st === St.Slide ? 1.05 : 1.62;
  const back = space.ray(b.x - Math.cos(yaw) * 0.9, b.y - Math.sin(yaw) * 0.9, b.z + 0.4, b.x - Math.cos(yaw) * 0.9, b.y - Math.sin(yaw) * 0.9, b.z + 4.4, false);
  // Zéro : ce point est dans un mur, il ne dit rien du plafond.
  if (back > 0.01 && back + 0.4 >= UNDER) lift = Math.min(lift, Math.max(0.6, back + 0.1));
  return { lift, side: 0.6, want: team === Team.Guard ? 3.2 : 3.4, top, crawl: false };
}

/**
 * Première personne : par les yeux du personnage. Déguisé, assommé ou sonné, il faut se voir : l'épaule reprend. Le serveur et l'écran posent la
 * même question, avec les mêmes touches.
 */
export const throughEyes = (keys: number, b: Pick<CamBody, "k" | "st">): boolean => (keys & Key.Eyes) !== 0 && b.k < 0 && b.st !== St.Down && b.st !== St.Stun;

const toward = (yaw: number, pitch: number): P3 => ({ x: Math.cos(yaw) * Math.cos(pitch), y: Math.sin(yaw) * Math.cos(pitch), z: Math.sin(pitch) });

/** L'épaule d'où elle recule : à droite du regard, sans entrer dans le mur. */
function shoulder(space: Space, b: CamBody, lift: number, side: number, yaw: number): P3 {
  const [rx, ry] = [Math.sin(yaw), -Math.cos(yaw)];
  const z = b.z + lift;
  const k = Math.min(side, Math.max(0, space.ray(b.x, b.y, z, b.x + rx, b.y + ry, z, false) - 0.22));
  return { x: b.x + rx * k, y: b.y + ry * k, z };
}

interface Room {
  /** Recul qui ne traverse rien. */
  hard: number;
  /** Recul où aucun montant, tout près du regard, ne mange l'image ; et de combien de côtés il y en a. */
  open: number;
  posts: number;
}
function roomBehind(space: Space, s: P3, yaw: number, u: P3, want: number, stop?: Stop): Room {
  const far = want + 0.3;
  const wall = space.ray(s.x, s.y, s.z, s.x - u.x * far, s.y - u.y * far, s.z - u.z * far, false);
  // Un mur collé au dos : on reste devant lui, même tout contre la nuque.
  const least = Math.min(NEAREST, wall / 2);
  let hard = wall - 0.28;
  if (stop) hard = Math.min(hard, stop(s.x, s.y, s.z, { x: -u.x, y: -u.y, z: -u.z }) - 0.06);
  hard = Math.max(least, Math.min(want, hard));
  let open = hard;
  let posts = 0;
  for (const k of WHISKERS) {
    const [x, y] = [s.x + Math.sin(yaw) * k, s.y - Math.cos(yaw) * k];
    // Le mur qu'on longe ne gêne pas.
    if (space.ray(s.x, s.y, s.z, x, y, s.z, false) < Math.abs(k) - 0.01) continue;
    const long = want + 0.1;
    const d = space.ray(x, y, s.z, x - u.x * long, y - u.y * long, s.z - u.z * long, false) - 0.1;
    if (d < hard - 0.02) posts++, (open = Math.min(open, d));
  }
  return { hard, open: Math.max(least, open), posts };
}

export interface Goal {
  lift: number;
  /** Ce qu'elle s'élève en plus pour survoler le meuble qui la colle au dos. */
  perch: number;
  side: number;
  dist: number;
  want: number;
  /** Hauteur que le plafond permet. */
  top: number;
  /** Écart de repos. */
  home: number;
}
/**
 * Où elle se pose. Un mur ne change que son recul : ni sa hauteur, ni son écart, sauf s'il touche l'épaule. `tuck` : épaule encore rentrée, au
 * plus à cet écart ; `reach` : recul choisi par le joueur, 1 pour le serveur.
 */
export function goalOf(space: Space, b: CamBody, team: number, yaw: number, pitch: number, stop?: Stop, tuck = Infinity, reach = 1): Goal {
  const rig = rigOf(space, b, team, yaw);
  // Dans un conduit, il n'y a pas la place de choisir.
  if (!rig.crawl) rig.want *= reach;
  const side = Math.min(rig.side, tuck);
  const lift = Math.min(rig.lift, rig.top);
  const u = toward(yaw, pitch);
  const want = !rig.crawl && b.k < 0 && u.z > 0 ? Math.min(rig.want, Math.max(CLOSE, (rig.lift - KNEE) / u.z)) : rig.want;
  let dist = roomBehind(space, shoulder(space, b, lift, side, yaw), yaw, u, want, stop).open;
  let perch = 0;
  if (dist < TIGHT && !rig.crawl && b.k < 0)
    for (const up of PERCH) {
      if (lift + up > rig.top) break;
      const from = shoulder(space, b, lift + up, side, yaw);
      const r = roomBehind(space, from, yaw, u, want, stop);
      if (r.open < ROOMY) continue;
      // Si le meuble lui cache aussi la tête, elle reste tout près : on regarde alors par ses yeux.
      const [cx, cy, cz] = [from.x - u.x * r.open, from.y - u.y * r.open, from.z - u.z * r.open];
      const head = b.z + (b.duck || b.st === St.Slide ? 0.85 : 1.6);
      if (space.ray(cx, cy, cz, b.x, b.y, head, false) < Math.hypot(cx - b.x, cy - b.y, cz - head) - 0.05) continue;
      (perch = up), (dist = r.open);
      break;
    }
  return { lift, perch, side, dist, want, top: rig.top, home: rig.side };
}

/** Le point où elle est, une fois son recul connu. */
const behind = (s: P3, b: CamBody, u: P3, dist: number, ceiling: number): P3 => ({ x: s.x - u.x * dist, y: s.y - u.y * dist, z: Math.min(ceiling - 0.45, Math.max(b.z + 0.16, s.z - u.z * dist)) });

export function cameraOf(space: Space, ceiling: number, b: CamBody, team: number, yaw: number, pitch: number): P3 {
  const g = goalOf(space, b, team, yaw, pitch);
  return behind(shoulder(space, b, g.lift + g.perch, g.side, yaw), b, toward(yaw, pitch), g.dist, ceiling);
}

/**
 * Le regard de la caméra, retrouvé depuis la visée. Un client envoie la direction des yeux vers ce que touche son viseur : on cherche ce point, puis
 * d'où l'épaule le regarde. `eye` : hauteur des yeux ; `aim` : direction unitaire.
 */
export function lookFrom(space: Space, b: CamBody, team: number, eye: number, aim: P3): { yaw: number; pitch: number } {
  const rig = rigOf(space, b, team, Math.atan2(aim.y, aim.x));
  const hit = (from: number): number => from + space.ray(b.x + aim.x * from, b.y + aim.y * from, eye + aim.z * from, b.x + aim.x * SIGHT, b.y + aim.y * SIGHT, eye + aim.z * SIGHT, true);
  const z = b.z + Math.min(rig.lift, rig.top);
  /** Contre un mur, l'épaule se serre : la caméra de l'écran aussi. */
  const aside = (yaw: number): number => Math.min(rig.side, Math.max(0, space.ray(b.x, b.y, z, b.x + Math.sin(yaw), b.y - Math.cos(yaw), z, false) - 0.22));
  /** Si le viseur touchait le point à `d` des yeux : le regard qu'il fallait, et ce que voit l'épaule, de ce point ou d'un obstacle devant lui. */
  const from = (d: number): { yaw: number; pitch: number; short: number } => {
    const p = { x: b.x + aim.x * d, y: b.y + aim.y * d, z: eye + aim.z * d };
    let yaw = Math.atan2(aim.y, aim.x);
    let pitch = 0;
    let far = 0;
    let side = 0;
    for (let i = 0; i < 3; i++) {
      side = aside(yaw);
      const [dx, dy] = [p.x - b.x - Math.sin(yaw) * side, p.y - b.y + Math.cos(yaw) * side];
      yaw = Math.atan2(dy, dx);
      far = Math.hypot(dx, dy);
      pitch = Math.atan2(p.z - z, far);
    }
    const seen = space.ray(b.x + Math.sin(yaw) * side, b.y - Math.cos(yaw) * side, z, p.x, p.y, p.z, true);
    return { yaw, pitch: Math.max(-1.15, Math.min(0.85, pitch)), short: Math.hypot(far, p.z - z) - seen };
  };
  let d = Math.max(Math.hypot(TOUCH, aside(Math.atan2(aim.y, aim.x))), hit(0));
  let best = from(d);
  // Un montant devant les yeux seuls : le viseur touchait ce qui est derrière. On garde le premier point que l'épaule voit.
  for (let k = 0; k < 2 && best.short > 0.12 && d < SIGHT - 0.5; k++) {
    const next = from((d = hit(d + 0.25)));
    if (next.short <= 0.12) best = next;
  }
  return best;
}
/** Le plus près que vise un client collé à un mur, compté de l'épaule (aim.ts). */
const TOUCH = 0.6;
/** Portée du viseur (aim.ts). */
const SIGHT = 24;

/** Avant de reculer, elle attend (s), puis y va lentement (par seconde, et m/s au plus) ; pour avancer, elle est vive. */
const PATIENCE = 0.2;
const OUT = 4;
const OUT_MOST = 4;
const IN = 14;
/** Un montant d'un seul côté : on ne s'en écarte qu'à l'arrêt, et après ce temps (s). En marche, il file tout seul. */
const BRUSH = 0.12;
const STILL = 1.5;
/** Elle regarde le mur qui vient, en marchant comme en tournant, à ces avances (s). */
const AHEAD = [0.12, 0.24, 0.36] as const;
/** Un coup de tête ne se prolonge pas : elle ne regarde pas plus loin que ce tour (rad). */
const SWEEP = 0.6;
/** Plus près du dos, elle garde sa hauteur : elle n'y revient qu'à ce rythme (par seconde). */
const LEVEL = 2;
/** Un montant arrive sur l'épaule : elle rentre jusque-là, et ne ressort que lentement, une fois la caméra passée à son tour. */
const TUCK = 0.3;
const UNTUCK = 1;
/** Écart en hauteur qu'elle ne dépasse jamais (m). */
const LAG = 0.6;
/** Elle ne survole un meuble qu'à l'arrêt, après ce temps (s), et à ce rythme (par seconde) : en marche, sa hauteur ne bouge pas. */
const SETTLE = 0.35;
const CLIMB = 2.5;

/** La caméra de l'écran : elle rejoint sa place en douceur, sans jamais entrer dans un mur, et ne bouge pas sans raison. */
export class Chase {
  dist = 3;
  lift = 1.5;
  side = 0.6;
  /** Recul choisi par le joueur. */
  reach = 1;
  /** Écart permis en ce moment : rentré au passage d'une porte. */
  private tuck = 0.6;
  private last: P3 | null = null;
  /** Hauteur des pieds telle qu'elle la suit, et dernier appui. */
  private feet = 0;
  private floor = 0;
  private wait = 0;
  private brush = 0;
  private yaw = 0;
  /** Recul qui donne sa hauteur : il suit l'autre de loin. */
  private long = 3;
  /** Au-dessus d'un meuble : de combien, jusqu'où, et depuis quand on s'est arrêté. */
  private perch = 0;
  private perchTo = 0;
  private still = 0;
  /** Le corps tel qu'elle le suit : un rien en retard sur le vrai. */
  private readonly seat: CamBody = { x: 0, y: 0, z: 0, k: -1, duck: false, st: 0, air: false };
  /** Hauteur des yeux telle qu'elle la suit. */
  private head = 0;

  /** Par les yeux : à la place du corps, sans retard ; seuls une marche ou le fait de se baisser passent en douceur. */
  eyes(b: CamBody, sec: number): P3 {
    const z = eyeOf({ z: b.z, k: b.k, duck: b.duck ? 1 : 0, st: b.st } as Parameters<typeof eyeOf>[0]);
    const { last } = this;
    if (!last || Math.hypot(b.x - last.x, b.y - last.y) > 2 || Math.abs(z - this.head) > 1.2) this.head = z;
    this.last = { x: b.x, y: b.y, z: b.z };
    this.head += (z - this.head) * (1 - Math.exp(-sec / (b.air ? 0.02 : ALLURE.yeux.accroupi)));
    this.dist = 0;
    // De retour à l'épaule, elle repart de là.
    (this.seat.x = b.x), (this.seat.y = b.y);
    (this.feet = this.floor = b.z), (this.wait = this.brush = this.perch = this.perchTo = this.still = 0);
    return { x: b.x, y: b.y, z: this.head };
  }

  /** Une image de `sec` secondes. */
  step(space: Space, ceiling: number, body: CamBody, team: number, yaw: number, pitch: number, sec: number, stop?: Stop): P3 {
    const { last } = this;
    // Retour en jeu, nouveau lieu : rien à suivre depuis l'ancienne place.
    const cut = !last || Math.hypot(body.x - last.x, body.y - last.y) > 2 || Math.abs(body.z - last.z) > 3;
    const k = cut || sec <= 0 ? 0 : 1 / sec;
    const [vx, vy] = [(body.x - (last?.x ?? 0)) * k, (body.y - (last?.y ?? 0)) * k];
    const speed = Math.hypot(vx, vy);
    this.last = { x: body.x, y: body.y, z: body.z };
    const spin = cut || sec <= 0 ? 0 : Math.max(-6, Math.min(6, Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)) / sec));
    this.yaw = yaw;
    if (cut) (this.feet = body.z), (this.wait = this.brush = this.perch = this.perchTo = this.still = 0);
    if (cut || !body.air) this.floor = body.z;
    const to = body.air && body.z > this.floor ? this.floor + (body.z - this.floor) * ALLURE.camera.suitSaut : body.z;
    this.feet += (to - this.feet) * (1 - Math.exp(-sec / ALLURE.camera.hauteur));
    this.feet = Math.max(body.z - LAG, Math.min(body.z + LAG, this.feet));

    const b = Object.assign(this.seat, { z: body.z, k: body.k, duck: body.duck, st: body.st, air: body.air });
    const near = cut ? 1 : 1 - Math.exp(-sec / ALLURE.camera.retard);
    b.x += (body.x - b.x) * near;
    b.y += (body.y - b.y) * near;
    // Un angle de mur entre eux deux : elle rejoint le corps.
    const off = Math.hypot(body.x - b.x, body.y - b.y);
    if (off > 0.01 && space.ray(body.x, body.y, body.z + 0.6, b.x, b.y, body.z + 0.6, false) < off) (b.x = body.x), (b.y = body.y);

    const g = goalOf(space, b, team, yaw, pitch, stop, cut ? Infinity : this.tuck, this.reach);
    const u = toward(yaw, pitch);
    this.tuck = cut ? g.home : this.tuck + (g.home - this.tuck) * Math.min(1, sec * (g.home > this.tuck ? UNTUCK : 8));
    this.lift += (g.lift - this.lift) * (1 - Math.exp(-sec / ALLURE.camera.accroupi));
    this.side += (g.side - this.side) * Math.min(1, sec * 8);
    this.still = speed < STILL ? this.still + sec : 0;
    // L'épaule un instant rentrée n'a plus besoin de survoler le meuble, mais elle va ressortir : sans cela, elle monterait et descendrait sans fin.
    if (!g.perch && !(this.perchTo && goalOf(space, b, team, yaw, pitch, stop, Infinity, this.reach).perch)) this.perchTo = 0;
    else if (this.still > SETTLE || this.perchTo) this.perchTo = Math.max(this.perchTo, g.perch);
    this.perch += (this.perchTo - this.perch) * Math.min(1, sec * CLIMB);
    const lift = Math.max(0.4, Math.min(g.top, this.lift + this.perch + this.feet - b.z));
    const s = shoulder(space, b, lift, this.side, yaw);
    const out = Math.hypot(s.x - b.x, s.y - b.y);
    if (out < this.side - 1e-3) (this.side = out), (this.tuck = Math.min(this.tuck, out));
    const { hard, open, posts } = roomBehind(space, s, yaw, u, g.want, stop);
    this.brush = posts === 1 && speed < STILL ? this.brush + sec : 0;
    let d = posts === 1 && this.brush < BRUSH ? hard : open;
    // Vitesse qu'il faut pour être devant le mur juste quand il arrive (m/s).
    let pull = 0;
    if (speed > 0.5 || Math.abs(spin) > 0.3)
      for (const t of AHEAD) {
        const soon = { ...b, x: b.x + vx * t, y: b.y + vy * t };
        const way = speed * t;
        if (way > 0.01 && space.ray(b.x, b.y, s.z, soon.x, soon.y, s.z, false) < way - 0.01) break;
        const turn = yaw + Math.max(-SWEEP, Math.min(SWEEP, spin * t));
        const next = shoulder(space, soon, lift, this.side, turn);
        // Un montant entre l'épaule et sa prochaine place : elle rentre, au lieu de se retrouver derrière lui.
        if (space.ray(s.x, s.y, s.z, next.x, next.y, next.z, false) < Math.hypot(next.x - s.x, next.y - s.y) - 0.01) {
          this.tuck += (Math.min(this.tuck, TUCK) - this.tuck) * Math.min(1, sec * IN);
          break;
        }
        pull = Math.max(pull, (this.dist - roomBehind(space, next, turn, toward(turn, pitch), g.want, stop).hard) / t);
      }
    if (d < this.dist || pull > 0) {
      if (d < this.dist - 0.02 || pull > 0) this.wait = 0;
      this.dist -= Math.max((this.dist - d) * Math.min(1, sec * IN), Math.min(this.dist - NEAREST, pull * sec));
    } else if ((this.wait += sec) > PATIENCE) this.dist += Math.min((d - this.dist) * Math.min(1, sec * OUT), sec * OUT_MOST);
    // Le dernier recours : jamais dans un mur, même s'il faut sauter.
    this.dist = Math.min(hard, this.dist);
    this.long = cut ? this.dist : this.long + (this.dist - this.long) * Math.min(1, sec * LEVEL);
    const at = behind(s, b, u, this.dist, ceiling);
    const z = Math.min(ceiling - 0.45, Math.max(at.z, b.z + g.top), Math.max(b.z + 0.16, s.z - u.z * this.long));
    // À sa hauteur d'avant, si rien ne l'en sépare.
    if (Math.abs(z - at.z) > 0.005 && space.ray(at.x, at.y, at.z, at.x, at.y, z + Math.sign(z - at.z) * 0.25, false) >= Math.abs(z - at.z) + 0.24) at.z = z;
    return at;
  }
}
