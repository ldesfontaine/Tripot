import type { Env } from "./hazards.js";
import { HEAVY, Proj } from "./items.js";
import { PLUNGE, fly, hurtRect, rest, settle, settles, tumble, type Loose, type Projectile } from "./sim.js";

/*
 * Objets et projectiles côté client. Le serveur n'envoie que des états, trente fois par seconde ; les
 * afficher tels quels donnait une image figée sur deux, quatre sur cinq à 144 Hz. Or une chute et un vol
 * se calculent : chaque objet est donc rejoué ici, avec la physique du serveur, et montré à l'instant
 * exact de l'image. Les états reçus ne servent plus qu'à vérifier.
 *
 * Chaque objet a sa propre horloge. Un objet qui apparaît part de son vrai point de départ, puis rattrape
 * en douceur le présent de mon bonhomme : à 300 ms aussi, on le voit quitter la main.
 */

/** Objet visible : objet libre (kind = Item) ou projectile (kind = 100 + Proj, sub = objet lancé). */
export interface SnapItem {
  id: number;
  kind: number;
  /** Projectile : objet lancé, ou puissance de la flèche (0 à 100). */
  sub: number;
  /** Projectile : qui l'a lancé (numéro + 1). */
  by: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Objet libre : angle et vitesse de rotation (radians). */
  a: number;
  va: number;
}

/** Ce que l'écran dessine. */
export interface ShownItem {
  id: number;
  kind: number;
  sub: number;
  by: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  a: number;
  /** Depuis quand il est là, et depuis quand il est posé (ticks, à l'horloge de l'objet). */
  age: number;
  rest: number;
}

const RING = 96;
const FLESH = 100 + Proj.Pelure;
const ARROW = 100 + Proj.Fleche;
const HOOK = 100 + Proj.Grappin;
const STUCK = 100 + Proj.Collee;
const RETURNING = 100 + Proj.Boomerang;

/** Part du chemin gardée pour le lissage d'une correction, par tick. */
const EASE = 0.84;

class Track {
  id = 0;
  /** Numéro propre à l'écran : il ne change pas quand le serveur confirme un lancer. */
  uid = 0;
  kind = 0;
  sub = 0;
  by = 0;
  /** Commande qui l'a créé, tant que le serveur ne l'a pas confirmé ; -1 ensuite. */
  seq = -1;
  /** Commande qui vient de le ramasser à l'écran ; -1 : personne. */
  taken = -1;
  /** Dernière relecture qui l'a vu naître. */
  replay = 0;
  /** État calculé le plus loin, et son tick. */
  tick = 0;
  readonly now = { kind: 0, x: 0, y: 0, vx: 0, vy: 0, power: 0, a: 0, va: 0, rest: 0 };
  /** Premier tick connu ; tick où il s'est écrasé. */
  first = 0;
  end = Infinity;
  /** Le grappin a mordu quelque chose, au bout de sa course (`end`). */
  bit = false;
  /** Portée du grappin : tick où il s'arrête quoi qu'il arrive. */
  private limit = Infinity;
  private readonly xs = new Float32Array(RING);
  private readonly ys = new Float32Array(RING);
  private readonly as = new Float32Array(RING);
  /** Instant affiché, naissance, et tick où il s'est posé. */
  shown = 0;
  born = 0;
  down = -1;
  /** Écart d'une correction, qui se résorbe. */
  ox = 0;
  oy = 0;
  /** Contact vu à l'écran : l'objet attend là le verdict du serveur. */
  halted = false;
  passed = 0;

  start(kind: number, sub: number, by: number, x: number, y: number, vx: number, vy: number, tick: number, a = 0, va = 0): void {
    this.seq = this.taken = -1;
    this.born = this.shown = tick;
    this.ox = this.oy = 0;
    this.halted = false;
    this.passed = 0;
    this.sub = sub;
    this.by = by;
    this.limit = kind === HOOK ? tick + PLUNGE : Infinity;
    this.bit = false;
    this.set(kind, x, y, vx, vy, tick, a, va);
  }

  /** Repart d'un état connu ; les ticks d'avant sont oubliés. */
  set(kind: number, x: number, y: number, vx: number, vy: number, tick: number, a = 0, va = 0): void {
    this.kind = kind;
    const n = this.now;
    n.kind = kind < 100 ? kind : kind - 100;
    n.a = a;
    n.va = va;
    // Un état sans élan est celui d'un objet couché.
    n.rest = kind < 100 && !vx && !vy && !va ? 99 : 0;
    n.x = x;
    n.y = y;
    n.vx = vx;
    n.vy = vy;
    n.power = kind === ARROW ? this.sub / 100 : kind === RETURNING ? this.sub : 0;
    this.tick = this.first = tick;
    this.end = Infinity;
    this.down = -1;
    this.note();
  }

  private note(): void {
    const i = this.tick % RING;
    this.xs[i] = this.now.x;
    this.ys[i] = this.now.y;
    this.as[i] = this.now.a;
    this.first = Math.max(this.first, this.tick - RING + 1);
  }

  /** Calcule jusqu'à ce tick. */
  reach(tick: number, env: (tick: number) => Env): void {
    // Onglet resté caché : inutile de rejouer tout ce temps, le prochain état remettra les choses en place.
    if (tick - this.tick > 240) this.tick = this.first = tick;
    while (this.tick < tick) {
      const n = this.now;
      if (this.tick < this.end) {
        const e = env(this.tick);
        if (this.kind < 100) {
          tumble(n, e);
          if (n.rest > 12) this.down = this.down < 0 ? this.tick : this.down;
          else this.down = -1;
        } else if (this.kind === FLESH || this.kind === STUCK) rest(n, e);
        else {
          const s = fly(n, e);
          if (s && settles(n.kind)) {
            settle(n, s);
            this.kind = 100 + n.kind;
            this.sub = 0;
            this.down = this.tick;
          } else if (s || this.tick + 1 >= this.limit) (this.end = this.tick + 1), (this.bit = !!s);
        }
      }
      this.tick++;
      this.note();
    }
  }

  x(tick: number): number {
    return this.xs[Math.max(this.first, Math.min(this.tick, tick)) % RING]!;
  }
  y(tick: number): number {
    return this.ys[Math.max(this.first, Math.min(this.tick, tick)) % RING]!;
  }

  angle(t: number): number {
    const k = t - Math.floor(t);
    const a = this.as[Math.max(this.first, Math.min(this.tick, Math.floor(t))) % RING]!;
    return a + (this.as[Math.max(this.first, Math.min(this.tick, Math.floor(t) + 1)) % RING]! - a) * k;
  }

  /** Position entre deux ticks. Une porte franchie ne se traverse pas au ralenti. */
  at(t: number, out: { x: number; y: number }): void {
    const a = Math.floor(t);
    const k = t - a;
    const x0 = this.x(a);
    const x1 = this.x(a + 1);
    const y0 = this.y(a);
    const y1 = this.y(a + 1);
    out.x = Math.abs(x1 - x0) > 300 ? x0 : x0 + (x1 - x0) * k;
    out.y = y0 + (y1 - y0) * k;
  }
}

/** Un bonhomme tel qu'il est dessiné, pour savoir ce qu'un projectile touche à l'écran. */
interface Body {
  slot: number;
  x: number;
  y: number;
  lives: number;
  act: number;
  ground: boolean;
  inv: number;
}

/** Ce que l'écran doit savoir d'un projectile, en un octet. */
export const subOf = (p: Projectile): number => (p.kind === Proj.Fleche ? Math.round(p.power * 100) : p.kind === Proj.Boomerang ? p.power : p.kind === Proj.Collee ? p.on + 1 : p.item);

export class Objects {
  private readonly tracks: Track[] = [];
  private readonly spare: Track[] = [];
  private readonly out: ShownItem[] = [];
  private readonly pool: ShownItem[] = [];
  private readonly p = { x: 0, y: 0 };
  private readonly q = { x: 0, y: 0 };
  private replay = 0;
  private count = 0;
  private last = -1;

  constructor(
    private readonly me: number,
    private readonly env: (tick: number) => Env,
  ) {}

  private open(): Track {
    const t = this.spare.pop() ?? new Track();
    this.tracks.push(t);
    t.uid = ++this.count;
    return t;
  }

  private close(k: number): void {
    this.spare.push(...this.tracks.splice(k, 1));
  }

  // --- Ce que dit le serveur --------------------------------------------------------------------

  /** `done(seq)` : le serveur a-t-il déjà joué cette commande ? */
  receive(items: readonly SnapItem[], tick: number, done: (seq: number) => boolean): void {
    for (const it of items) {
      let t = this.tracks.find((x) => x.seq < 0 && x.id === it.id);
      if (!t) {
        // Mon lancer, déjà parti à l'écran : le vrai objet prend sa suite.
        t = this.tracks.find((x) => x.seq >= 0 && done(x.seq) && it.by === this.me + 1 && it.sub === x.sub && it.kind === x.kind);
        if (t) t.seq = -1;
        else (t = this.open()).start(it.kind, it.sub, it.by, it.x, it.y, it.vx, it.vy, tick, it.a, it.va);
        t.id = it.id;
      }
      t.taken = -1;
      this.check(t, it, tick);
    }
    for (let k = this.tracks.length - 1; k >= 0; k--) {
      const t = this.tracks[k]!;
      if (t.seq < 0 ? !items.some((it) => it.id === t.id) : done(t.seq)) this.close(k);
    }
  }

  /** L'état reçu confirme-t-il ce que j'ai calculé ? Sinon je repars de lui, sans saut à l'image. */
  private check(t: Track, it: SnapItem, tick: number): void {
    t.reach(tick, this.env);
    t.by = it.by;
    const alive = t.end > tick;
    if (alive && t.kind === it.kind && tick >= t.first && Math.abs(t.x(tick) - it.x) < 2.5 && Math.abs(t.y(tick) - it.y) < 2.5) return;
    t.at(t.shown, this.p);
    // Lancer joué un peu plus tard par le serveur : même trajectoire, décalée dans le temps.
    if (t.kind === it.kind && (it.kind >= 100 || it.by) && it.kind !== FLESH && it.kind !== STUCK) {
      let [best, near] = [tick, 10];
      for (let k = t.first; k <= t.tick; k++) {
        const d = Math.abs(t.x(k) - it.x) + Math.abs(t.y(k) - it.y);
        if (d < near) [best, near] = [k, d];
      }
      t.shown += tick - best;
    }
    t.sub = it.sub;
    t.set(it.kind, it.x, it.y, it.vx, it.vy, tick, it.a, it.va);
    t.shown = Math.max(tick, t.shown);
    t.reach(Math.ceil(t.shown) + 1, this.env);
    t.at(t.shown, this.q);
    t.ox += this.p.x - this.q.x;
    t.oy += this.p.y - this.q.y;
    if (Math.abs(t.ox) + Math.abs(t.oy) > 260) t.ox = t.oy = 0;
  }

  // --- Mes commandes, sans attendre ------------------------------------------------------------

  /** Avant de rejouer mes commandes en attente. */
  rewind(): void {
    this.replay++;
    for (const t of this.tracks) t.taken = -1;
  }

  /** Après : un lancer que la relecture n'a pas refait n'a jamais eu lieu. */
  settle(): void {
    for (let k = this.tracks.length - 1; k >= 0; k--) if (this.tracks[k]!.seq >= 0 && this.tracks[k]!.replay !== this.replay) this.close(k);
  }

  /** L'objet au sol que cette commande ramasse, s'il y en a un. */
  take(f: { x: number; y: number }, tick: number, seq: number, reaches: (f: { x: number; y: number }, i: { x: number; y: number }) => boolean): number {
    for (const t of this.tracks) {
      if (t.kind >= HEAVY || t.taken >= 0 || tick < t.first) continue;
      t.reach(tick, this.env);
      this.p.x = t.x(tick);
      this.p.y = t.y(tick);
      if (!reaches(f, this.p)) continue;
      t.taken = seq;
      return t.kind;
    }
    return 0;
  }

  /** Mon lancer part. `tick` : celui où le serveur jouera la commande. */
  launch(p: Projectile | Loose, tick: number, seq: number): void {
    const free = "va" in p;
    const kind = free ? p.kind : 100 + p.kind;
    const sub = free ? 0 : subOf(p);
    const [a, va] = free ? [p.a, p.va] : [0, 0];
    let t = this.tracks.find((x) => x.seq === seq);
    if (!t) {
      t = this.open();
      t.start(kind, sub, this.me + 1, p.x, p.y, p.vx, p.vy, tick, a, va);
      t.seq = seq;
    } else if (t.first > tick || Math.abs(t.x(tick) - p.x) + Math.abs(t.y(tick) - p.y) > 3) {
      t.at(t.shown, this.p);
      t.set(kind, p.x, p.y, p.vx, p.vy, tick, a, va);
      t.reach(Math.ceil(t.shown) + 1, this.env);
      t.at(t.shown, this.q);
      t.ox += this.p.x - this.q.x;
      t.oy += this.p.y - this.q.y;
    }
    t.replay = this.replay;
  }

  /** Mon grappin a mordu juste avant ce tick : où ? */
  hooked(tick: number): { x: number; y: number } | null {
    for (const t of this.tracks) {
      if (t.kind !== HOOK || t.by !== this.me + 1) continue;
      t.reach(tick, this.env);
      if (!t.bit || t.end !== tick) continue;
      this.q.x = t.x(tick);
      this.q.y = t.y(tick);
      return this.q;
    }
    return null;
  }

  // --- À l'image ------------------------------------------------------------------------------------

  /** Quelqu'un vient-il de lancer quelque chose ? Sa main est donc déjà vide. */
  threw(slot: number): boolean {
    return this.tracks.some((t) => t.by === slot + 1 && t.shown - t.born < 20);
  }

  /**
   * Objets à dessiner. `now` : instant local (ticks) ; `goal` : tick que vit mon bonhomme ; `known` : tick
   * du dernier état reçu ; `bodies` : bonshommes tels que dessinés.
   */
  show(now: number, goal: number, known: number, bodies: readonly Body[]): ShownItem[] {
    const dt = this.last < 0 ? 0 : Math.max(0, Math.min(30, now - this.last));
    this.last = now;
    const fade = Math.pow(EASE, dt);
    this.out.length = 0;
    for (const t of this.tracks) {
      const gap = goal - t.shown;
      if (Math.abs(gap) > 90) t.shown = Math.max(t.first, goal);
      else if (!t.halted) t.shown += dt * (1 + Math.max(-0.5, Math.min(0.7, gap / 16)));
      t.reach(Math.ceil(t.shown) + 1, this.env);
      t.ox *= fade;
      t.oy *= fade;
      if (t.taken >= 0) continue;
      const flying = t.kind >= 100 ? t.kind !== FLESH && t.kind !== STUCK && t.kind !== RETURNING : t.by > 0 && t.down < 0;
      // Écrasé contre le décor.
      if (t.shown >= t.end) continue;
      t.at(Math.min(t.shown, t.end), this.p);
      if (flying) this.touch(t, known, bodies);
      // Collée à quelqu'un : elle le suit, là où il est dessiné.
      const host = t.kind === STUCK && t.sub ? bodies[t.sub - 1] : undefined;
      if (host) (this.p.x = host.x), (this.p.y = host.y - 46), (t.ox = t.oy = 0);
      const o = (this.out[this.out.length] = this.pool[this.out.length] ??= { id: 0, kind: 0, sub: 0, by: 0, x: 0, y: 0, vx: 0, vy: 0, a: 0, age: 0, rest: 0 });
      const a = Math.min(Math.floor(t.shown), t.end - 1);
      o.id = t.uid;
      o.kind = t.kind;
      o.sub = t.kind === ARROW ? 0 : t.sub;
      o.by = t.by;
      o.x = this.p.x + t.ox;
      o.y = this.p.y + t.oy;
      o.vx = (t.x(a + 1) - t.x(a)) * 60;
      o.vy = (t.y(a + 1) - t.y(a)) * 60;
      o.a = t.kind < 100 ? t.angle(Math.min(t.shown, t.end)) : Math.atan2(o.vy, o.vx);
      o.age = t.shown - t.born;
      o.rest = t.down < 0 ? 0 : Math.max(0, t.shown - t.down);
    }
    return this.out;
  }

  /** Il touche quelqu'un à l'écran : il s'y arrête jusqu'au verdict, au lieu de lui passer au travers. */
  private touch(t: Track, known: number, bodies: readonly Body[]): void {
    if (t.halted) {
      // Le serveur a jugé ce tick et l'objet vole encore : il l'a manqué.
      if (known > t.shown + 1) t.halted = false;
      return;
    }
    for (const f of bodies) {
      if (f.slot === t.by - 1 || t.passed & (1 << f.slot) || f.lives <= 0 || f.act === 4 || f.inv > 0) continue;
      // Les autres entre eux : l'arbitre est déjà passé, inutile de deviner.
      if (t.by !== this.me + 1 && f.slot !== this.me) continue;
      const b = hurtRect(f);
      if (this.p.x + 8 < b.x || this.p.x - 8 > b.x + b.w || this.p.y + 8 < b.y || this.p.y - 8 > b.y + b.h) continue;
      t.passed |= 1 << f.slot;
      t.halted = true;
    }
  }
}
