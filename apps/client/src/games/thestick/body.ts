import { Act, BOW_MAX, Btn, Item, GRASP, RUN, attackDef, type RenderFighter, type Solid } from "@tripot/shared";

/*
 * Le corps d'un stickman : onze points, dix os, et des muscles. Rien n'est une animation rejouée. À
 * chaque pas de calcul, l'état du combat donne une posture ; chaque muscle tire son point vers elle, plus
 * ou moins fort. Debout, il tient ; touché, il mollit ; assommé ou éjecté, il n'a plus un muscle : c'est un
 * pantin, qui s'enroule, traîne ses membres et s'écrase sur le décor.
 *
 * Tout est décoratif et calculé ici, chez chaque joueur : le réseau n'en sait rien et aucune commande
 * n'attend. Le bassin et le buste restent attachés à la position du combat : ce qu'on voit est ce qui touche
 * (mesuré par body.test.ts).
 *
 * Repère : le monde, en pixels, y vers le bas.
 */

export const Pt = { Head: 0, Neck: 1, Hip: 2, KneeA: 3, FootA: 4, KneeB: 5, FootB: 6, ElbowA: 7, HandA: 8, ElbowB: 9, HandB: 10 } as const;
const N = 11;
/** Os : deux points et une longueur. */
const BONES: readonly (readonly [number, number, number])[] = [
  [0, 1, 11.5], [1, 2, 25], [2, 3, 17.5], [3, 4, 17.5], [2, 5, 17.5], [5, 6, 17.5], [1, 7, 14.5], [7, 8, 14.5], [1, 9, 14.5], [9, 10, 14.5],
];
/** Les mêmes os, dans l'ordre du bassin vers les extrémités. */
const OUTWARD: readonly (readonly [number, number, number])[] = [[2, 1, 25], [1, 0, 11.5], [2, 3, 17.5], [3, 4, 17.5], [2, 5, 17.5], [5, 6, 17.5], [1, 7, 14.5], [7, 8, 14.5], [1, 9, 14.5], [9, 10, 14.5]];
/** Paires qui se repoussent en deçà d'une distance. */
const APART: readonly (readonly [number, number, number])[] = [
  [3, 5, 11], [4, 6, 12], [7, 9, 15], [8, 10, 12], [7, 2, 17], [9, 2, 17], [8, 2, 11], [10, 2, 11], [3, 1, 21], [5, 1, 21], [4, 2, 13], [6, 2, 13], [8, 0, 13], [10, 0, 13],
];
/** Masse inverse : la tête et le tronc pèsent, les mains suivent. */
const LIGHT = [0.7, 0.5, 0.4, 1, 1.1, 1, 1.1, 1.2, 1.5, 1.2, 1.5];
/** Force des muscles : jambes fermes, bras plus lâches. */
const GRIP = [0.55, 0.62, 0.7, 0.34, 0.62, 0.34, 0.62, 0.16, 0.26, 0.16, 0.26];
/** Part du déplacement du corps transmise d'office ; le reste, le point le rattrape : il traîne. */
const CARRY = [0.95, 0.98, 1, 0.94, 0.95, 0.94, 0.95, 0.86, 0.8, 0.86, 0.8];
const RADIUS = 2.6;
/** Hauteur du milieu du corps au-dessus des pieds. */
export const CORE = 39;
const STEP = 1 / 120;
const GRAVITY = 2600;

export const TRAIL = 28;
const TRAIL_MS = 95;

export interface Around {
  /** Vide juste devant (1) ou derrière (-1) ses pieds, dans le sens du monde ; 0 : bien posé. */
  edge: number;
  /** Hauteur de chute avant le prochain appui (px). */
  gap: number;
  /** Fin de manche : 1 il a gagné, -1 il a perdu, 0 on joue. */
  outcome: number;
  solids: readonly Solid[];
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ease = (t: number) => t * t * (3 - 2 * t);

export class Body {
  /** Points à dessiner : x puis y. */
  readonly pts = new Float32Array(N * 2);
  private readonly px = new Float64Array(N);
  private readonly py = new Float64Array(N);
  private readonly ox = new Float64Array(N);
  private readonly oy = new Float64Array(N);
  /** Posture visée, dans le monde. */
  private readonly tx = new Float64Array(N);
  private readonly ty = new Float64Array(N);
  /** Fermeté de chaque point pour ce geste (1 : normale). */
  private readonly firm = new Float64Array(N);
  /** Tonus : 1 il se tient, 0 c'est un pantin. */
  tone = 1;
  turn = 1;
  /** Angle de l'outil dans le monde. */
  tool = 0;
  private toolV = 0;
  /** Sortie du ressort du gant (0 à 1). */
  reach = 0;
  /** À ramasser par les effets, une fois. */
  landed = 0;
  leapt = 0;
  swung = 0;
  started = 0;
  skidding = 0;
  /** Frappe en cours : 0 non, 1 armement, 2 coup porté, 3 retour. */
  phase = 0;
  /** Touché : éclair blanc sur tout le corps, le temps de deux ou trois images (0 à 1). */
  flash = 0;
  /** Allongement voulu à cette image, au départ d'un vol ou au bout d'un coup (1 : aucun). */
  long = 1;
  /** Objet tout juste ramassé : ce qu'il lui reste de chemin jusqu'à la main, et d'où il vient. */
  lift = 0;
  liftX = 0;
  liftY = 0;
  /** Traînée de l'arme et du corps projeté. */
  readonly tipX = new Float32Array(TRAIL);
  readonly tipY = new Float32Array(TRAIL);
  readonly midX = new Float32Array(TRAIL);
  readonly midY = new Float32Array(TRAIL);
  private readonly tipT = new Float64Array(TRAIL);
  tipFrom = 0;
  tipCount = 0;
  readonly bodyX = new Float32Array(TRAIL);
  readonly bodyY = new Float32Array(TRAIL);
  private readonly bodyT = new Float64Array(TRAIL);
  bodyFrom = 0;
  bodyCount = 0;

  private fresh = true;
  private time = 0;
  private left = 0;
  private rx = 0;
  private ry = 0;
  private stride = 0;
  private side = 0;
  private lean = 0;
  private wasGround = false;
  private wasAct = 0;
  private wasActT = 0;
  private wasPhase = 0;
  private wasJumps = 1;
  private fall = 0;
  private runFor = 0;
  private landFor = 1;
  private throwFor = 1;
  private wasTool = 0;
  private wasHandX = 0;
  private wasHandY = 0;
  /** Arrêt sur l'impact : depuis quand, force (0 à 1), et hauteur touchée. */
  private held = 0;
  private shiver = 0;
  private blow = 0;
  private spot = 0;
  /** Depuis que le coup l'a lâché : le corps s'étire dans le sens du vol, puis reprend sa taille. */
  private loose = 1;
  private pull = 0;
  private wasFrozen = false;
  private aimX = 0;
  private aimY = 0;

  x(p: number): number {
    return this.pts[p * 2]!;
  }
  y(p: number): number {
    return this.pts[p * 2 + 1]!;
  }

  /** Il encaisse un coup de direction (dx, dy), à la hauteur `y` du monde. L'endroit touché part le premier. */
  struck(dx: number, dy: number, blow: number, y: number): void {
    const l = Math.hypot(dx, dy) || 1;
    this.blow = Math.max(0.12, blow);
    this.shiver = 0;
    this.spot = y;
    this.aimX = dx / l;
    this.aimY = dy / l;
    this.tone = Math.min(this.tone, 0.45 - blow * 0.45);
    for (let i = 0; i < N; i++) {
      const near = Math.exp(-(((this.py[i]! - y) / 17) ** 2));
      const v = (120 + 900 * blow) * near * (0.6 + LIGHT[i]! * 0.5);
      this.push(i, this.aimX * v, this.aimY * v - v * 0.12);
    }
  }

  /**
   * Le corps se plie autour du poing : le point touché part, la tête et les pieds restent en arrière. C'est la
   * pose que l'œil lit pendant l'arrêt. `keep` : dans le corps lui-même, pour que le vol parte de là.
   */
  private bend(i: number, k: number, keep: boolean): void {
    const deep = (9 + 21 * this.blow) * k;
    const near = Math.exp(-(((this.py[i]! - this.spot) / 24) ** 2));
    const by = deep * (near * 1.25 - 0.3);
    // Cueilli par-dessous, il ne peut pas se plier vers le haut : il décolle, le ventre en avant, la tête rejetée.
    const rise = this.aimY < -0.7 ? 1 : 0;
    const x = this.aimX * by - rise * this.turn * by * 1.25;
    const y = this.aimY * by * (rise ? 0.25 : 0.8) - rise * deep * 0.75;
    if (keep) {
      this.px[i] = this.px[i]! + x;
      this.ox[i] = this.ox[i]! + x;
      this.py[i] = this.py[i]! + y;
      this.oy[i] = this.oy[i]! + y;
    } else {
      this.pts[i * 2] = this.pts[i * 2]! + x;
      this.pts[i * 2 + 1] = this.pts[i * 2 + 1]! + y;
    }
  }

  /** Celui qui frappe n'est jamais tout à fait figé : son buste et son poing continuent de pousser, de moins en moins. */
  private drive(f: RenderFighter): void {
    const k = 1 - Math.exp(-this.shiver / 0.07);
    const far = (5 + 8 * this.held) * k;
    const up = f.actDir === 1;
    this.long = 1 + (far * 0.25) / 14.5;
    for (let i = 0; i < N; i++) {
      const share = i === Pt.HandA || i === Pt.HandB ? 1 : i === Pt.ElbowA || i === Pt.ElbowB ? 0.8 : i === Pt.Head || i === Pt.Neck ? 0.6 : i === Pt.Hip ? 0.25 : 0;
      if (up) this.pts[i * 2 + 1] = this.pts[i * 2 + 1]! - far * share;
      else this.pts[i * 2] = this.pts[i * 2]! + f.face * far * share;
    }
  }

  /** Écrasé contre le coup, il tremble ; lâché, il s'allonge comme un élastique. */
  private strain(f: RenderFighter, folded: boolean): void {
    let long = 1;
    let [ux, uy] = [this.aimX, this.aimY];
    if (folded) long = 1 - 0.2 * this.blow * Math.exp(-this.shiver / 0.05);
    else if (this.loose < 0.3 && f.act === Act.Stun) {
      const v = Math.hypot(f.vx, f.vy) || 1;
      [ux, uy] = [f.vx / v, f.vy / v];
      long = 1 + (0.12 + 0.55 * this.pull) * Math.exp(-this.loose / 0.07);
    }
    if (Math.abs(long - 1) > 0.01) {
      const thin = 1 / Math.sqrt(long);
      this.long = Math.max(long, thin);
      const cx = (this.pts[Pt.Neck * 2]! + this.pts[Pt.Hip * 2]!) / 2;
      const cy = (this.pts[Pt.Neck * 2 + 1]! + this.pts[Pt.Hip * 2 + 1]!) / 2;
      for (let i = 0; i < N; i++) {
        const [x, y] = [this.pts[i * 2]! - cx, this.pts[i * 2 + 1]! - cy];
        const along = x * ux + y * uy;
        const side = y * ux - x * uy;
        this.pts[i * 2] = cx + ux * along * long - uy * side * thin;
        this.pts[i * 2 + 1] = cy + uy * along * long + ux * side * thin;
      }
    }
    if (!folded) return;
    // Au sol il tremble de gauche à droite, en l'air de haut en bas ; fort, puis de moins en moins.
    const by = Math.sin(this.shiver * 190) * (2 + 6 * this.blow) * Math.exp(-this.shiver / 0.11);
    for (let i = 0; i < N; i++) this.pts[i * 2 + (f.ground ? 0 : 1)] = this.pts[i * 2 + (f.ground ? 0 : 1)]! + by;
  }

  /** Le coup était plus fort qu'annoncé : il se plie davantage. */
  press(blow: number): void {
    this.blow = Math.max(this.blow, blow);
  }

  private push(i: number, vx: number, vy: number): void {
    this.ox[i] = this.ox[i]! - vx * STEP;
    this.oy[i] = this.oy[i]! - vy * STEP;
  }

  /** Il part en vol : le corps se met à tourner sur lui-même. */
  private spin(rate: number): void {
    const cx = (this.px[1]! + this.px[2]!) / 2;
    const cy = (this.py[1]! + this.py[2]!) / 2;
    for (let i = 0; i < N; i++) this.push(i, -(this.py[i]! - cy) * rate, (this.px[i]! - cx) * rate);
  }

  fling(): void {
    this.throwFor = 0;
  }

  pick(x: number, y: number): void {
    this.lift = 1;
    this.liftX = x - this.x(Pt.HandA);
    this.liftY = y - this.y(Pt.HandA);
  }

  /** `calm` : animations réduites (le pantin tourne peu, rien ne vibre). */
  update(f: RenderFighter, ms: number, around: Around, calm = false): void {
    const real = Math.min(0.1, ms / 1000);
    const frozen = f.stop > 0;
    const dt = real * (frozen ? 0.05 : 1);
    this.time += dt;
    this.landed = this.leapt = this.swung = this.started = this.skidding = 0;
    if (this.fresh) this.reset(f);
    this.watch(f, dt, calm);
    this.muscles(f, dt);

    // Il suit la position du combat, répartie sur les pas de calcul.
    let mx = f.x - this.rx;
    let my = f.y - this.ry;
    if (Math.abs(mx) > 170 || Math.abs(my) > 260) {
      // Porte, échange de places, réapparition : tout le corps y va d'un bloc.
      this.shift(mx, my, true);
      this.tipCount = this.bodyCount = 0;
      mx = my = 0;
    }
    this.left = Math.min(0.1, this.left + dt);
    const steps = frozen && dt < STEP ? 0 : Math.floor(this.left / STEP);
    if (steps) {
      this.left -= steps * STEP;
      for (let k = 0; k < steps; k++) {
        this.rx += mx / steps;
        this.ry += my / steps;
        this.shift(mx / steps, my / steps, false);
        this.pose(f, around, dt / steps);
        this.integrate(f, around);
      }
    } else this.shift(mx, my, true);
    this.rx = f.x;
    this.ry = f.y;

    if (frozen && !this.wasFrozen) {
      this.held = clamp((f.stop - 5) / 11, 0.1, 1);
      this.shiver = 0;
      // Le coup porte avant que le bras soit arrivé : la pose tendue se prend pendant l'arrêt, pas après.
      if (f.act === Act.Attack) this.pose(f, around, 0);
    }
    if (frozen) this.shiver += real;
    else if (this.wasFrozen && f.act === Act.Stun) {
      // Il part : le corps garde le pli du coup, et s'étire dans le sens du vol.
      this.loose = 0;
      this.pull = this.blow;
      for (let i = 0; i < N; i++) this.bend(i, 1, true);
      this.blow = 0;
    }
    this.loose += real;
    this.wasFrozen = frozen;
    if (frozen && f.act === Act.Attack) {
      const k = 1 - Math.exp(-real / 0.012);
      for (let i = 0; i < N; i++) {
        const [x, y] = [(this.tx[i]! - this.px[i]!) * k, (this.ty[i]! - this.py[i]!) * k];
        this.px[i] = this.px[i]! + x;
        this.ox[i] = this.ox[i]! + x;
        this.py[i] = this.py[i]! + y;
        this.oy[i] = this.oy[i]! + y;
      }
    }
    this.flash = frozen && f.act === Act.Stun && this.shiver < 0.036 ? 1 : 0;
    const folded = frozen && f.act === Act.Stun && this.blow > 0;
    // Le pli se prend en deux images ; il ne revient pas tant que le coup le tient.
    const fold = folded ? 1 - Math.exp(-this.shiver / 0.02) : 0;
    for (let i = 0; i < N; i++) {
      this.pts[i * 2] = this.px[i]!;
      this.pts[i * 2 + 1] = this.py[i]!;
      if (folded) this.bend(i, fold, false);
    }
    // Un os ne s'allonge pas à l'image, même quand le choc dépasse le calcul : du bassin vers les bouts.
    for (const [a, b, l] of OUTWARD) {
      const dx = this.pts[b * 2]! - this.pts[a * 2]!;
      const dy = this.pts[b * 2 + 1]! - this.pts[a * 2 + 1]!;
      const n = Math.sqrt(dx * dx + dy * dy) || 1;
      const k = Math.min(1, (l * 1.06) / n);
      this.pts[b * 2] = this.pts[a * 2]! + dx * k;
      this.pts[b * 2 + 1] = this.pts[a * 2 + 1]! + dy * k;
    }
    this.long = 1;
    if (frozen && f.act === Act.Attack) this.drive(f);
    if (!calm) this.strain(f, folded);
    this.swing(f, dt);
    this.trails(f, f.act === Act.Stun && Math.hypot(f.vx, f.vy) > 420);
    this.wasPhase = this.phase;
    this.wasGround = f.ground;
    this.wasAct = f.act;
    this.wasActT = f.actT;
    this.wasJumps = f.jumps;
    this.fall = Math.max(0, f.vy);
  }

  private shift(dx: number, dy: number, whole: boolean): void {
    for (let i = 0; i < N; i++) {
      const c = whole ? 1 : lerp(0.97, CARRY[i]!, this.tone);
      this.px[i] = this.px[i]! + dx * c;
      this.ox[i] = this.ox[i]! + dx * c;
      this.py[i] = this.py[i]! + dy * c;
      this.oy[i] = this.oy[i]! + dy * c;
    }
    if (whole) {
      this.rx += dx;
      this.ry += dy;
    }
  }

  private reset(f: RenderFighter): void {
    this.fresh = false;
    this.rx = f.x;
    this.ry = f.y;
    this.turn = f.face;
    this.tone = 1;
    this.lean = this.left = this.toolV = this.blow = this.pull = 0;
    this.loose = 1;
    this.wasFrozen = false;
    this.tool = f.face > 0 ? -0.8 : Math.PI + 0.8;
    this.landFor = this.throwFor = 1;
    this.wasGround = f.ground;
    this.wasAct = f.act;
    this.wasJumps = f.jumps;
    this.pose(f, { edge: 0, gap: 0, outcome: 0, solids: [] }, 0);
    for (let i = 0; i < N; i++) {
      this.px[i] = this.ox[i] = this.tx[i]!;
      this.py[i] = this.oy[i] = this.ty[i]!;
    }
  }

  /** Ce qui vient de se passer, pour les effets et les élans. */
  private watch(f: RenderFighter, dt: number, calm: boolean): void {
    this.landFor += dt;
    this.throwFor += dt;
    this.lift = this.lift < 0.02 ? 0 : this.lift * Math.exp(-dt * 26);
    const push = (f.prevButtons & Btn.Right ? 1 : 0) - (f.prevButtons & Btn.Left ? 1 : 0);
    const speed = Math.abs(f.vx);
    if (f.ground && !this.wasGround) {
      this.landed = clamp(this.fall / 1400, 0.1, 1);
      this.landFor = 0;
      // Les jambes encaissent : le haut du corps continue de tomber.
      for (const i of [0, 1, 2, 7, 8, 9, 10]) this.push(i, 0, this.fall * 0.34);
    }
    if (!f.ground && this.wasGround && f.vy < -300) {
      this.leapt = 1;
      for (const i of [Pt.FootA, Pt.FootB]) this.push(i, 0, 420);
    }
    if (!f.ground && !this.wasGround && f.jumps < this.wasJumps && f.vy < 0) {
      this.leapt = 2;
      if (!calm) this.spin(f.face * 11);
    }
    if (f.act === Act.Attack && (this.wasAct !== Act.Attack || f.actT < this.wasActT)) this.side ^= 1;
    if (f.act === Act.Stun && f.stop === 0 && this.blow > 0) {
      // Libéré de l'arrêt : il part, et il tourne d'autant plus que c'était fort.
      if (!calm) this.spin(Math.sign(f.vx || 1) * (3 + 13 * this.blow) * (this.aimY < -0.8 ? 0.5 : 1));
    }
    this.runFor = f.ground && push && speed > 40 && f.vx * push > 0 ? this.runFor + dt : 0;
    if (this.runFor > 0 && this.runFor <= dt * 1.5 && speed < 330) this.started = 1;
    if (f.ground && f.act === Act.Free && speed > 150 && (push === 0 || Math.sign(f.vx) !== push)) this.skidding = clamp(speed / RUN, 0, 1);
  }

  /** Le tonus suit l'état : il lâche d'un coup, il revient en se relevant. */
  private muscles(f: RenderFighter, dt: number): void {
    const gone = f.act === Act.Dead || f.lives <= 0;
    let want = 1;
    if (gone) want = 0;
    else if (f.act === Act.Stun) {
      const v = Math.hypot(f.vx, f.vy);
      // Les derniers instants, il ramène déjà ses jambes sous lui.
      want = f.actT < 9 ? 0.4 : v > 520 || f.actT > 26 ? 0 : 0.16;
    } else if (f.act === Act.Attack) want = 1.25;
    this.tone += (want - this.tone) * (1 - Math.exp(-dt * (want < this.tone ? 34 : 9)));
  }

  // --- Posture ------------------------------------------------------------------------------------------

  private aim(i: number, x: number, y: number, firm = 1): void {
    this.tx[i] = x;
    this.ty[i] = y;
    this.firm[i] = firm;
  }

  /** Où chaque point voudrait être. `d` : le sens où il regarde ; tout se décrit depuis ses pieds. */
  private pose(f: RenderFighter, around: Around, dt: number): void {
    const { rx: X, ry: Y } = this;
    this.turn += (f.face - this.turn) * (1 - Math.exp(-dt * 30));
    const d = f.face;
    const speed = f.vx;
    const fast = clamp(Math.abs(speed) / RUN, 0, 1.3);
    const push = (f.prevButtons & Btn.Right ? 1 : 0) - (f.prevButtons & Btn.Left ? 1 : 0);
    const t = this.time + f.slot * 1.7;
    // Il se penche dans la course, en arrière quand il freine : comme si le sol le tirait.
    let lean = f.ground ? speed * 0.00085 + (push * (1 - Math.min(1, fast)) * 0.42 + (push === 0 ? speed * -0.0013 : 0)) : clamp(speed * 0.0005, -0.35, 0.35);
    let crouch = 0;
    this.phase = 0;
    if (f.ground && this.landFor < 0.16) crouch = 13 * (1 - this.landFor / 0.16) * clamp(this.landed || 0.7, 0.3, 1);
    if (around.edge && f.ground && Math.abs(speed) < 30) lean = Math.sin(t * 9) * 0.3 - around.edge * 0.15;
    if (f.ground && !push && Math.abs(speed) < 26) lean += Math.sin(t * 1.1 + 0.9) * 0.06;
    if (f.act === Act.Attack) lean = d * this.strikeLean(f);
    this.lean += (lean - this.lean) * (1 - Math.exp(-dt * 16));
    const tilt = this.lean;
    const running = f.ground && Math.abs(speed) > 26;
    let hipY = 34.5 - crouch;
    let hipX = 0;
    if (running) {
      this.stride += (speed * dt) / 118;
      hipY -= 2.6 * Math.min(1, fast) * (1 + Math.cos(this.stride * Math.PI * 4));
      hipX = d * 2 * fast;
    } else if (f.ground) {
      // Au repos il respire et passe son poids d'une jambe sur l'autre : jamais planté.
      hipY += Math.sin(t * 3.4) * 1.3 - 1;
      hipX = Math.sin(t * 1.1) * 3.2;
    }
    const hx = X + hipX;
    const hy = Y - hipY;
    const nx = hx + Math.sin(tilt) * 25;
    const ny = hy - Math.cos(tilt) * 25;
    this.aim(Pt.Hip, hx, hy);
    this.aim(Pt.Neck, nx, ny);
    this.aim(Pt.Head, nx + Math.sin(tilt * 1.25) * 11.5 + d * 1.2, ny - Math.cos(tilt * 1.25) * 11.5);
    this.legs(f, X, Y, hx, hy, d, fast, running, t);
    this.arms(f, nx, ny, d, fast, running, t, around);
  }

  private legs(f: RenderFighter, X: number, Y: number, hx: number, hy: number, d: number, fast: number, running: boolean, t: number): void {
    for (let k = 0; k < 2; k++) {
      const foot = k ? Pt.FootB : Pt.FootA;
      let x: number;
      let y: number;
      let firm = 1;
      if (running) {
        // Foulée : le pied posé recule avec le sol, puis repasse devant, talon haut.
        const p = (((this.stride + k * 0.5) % 1) + 1) % 1;
        const s = Math.sign(f.vx);
        const reach = 23 * Math.min(1, 0.45 + fast * 0.6);
        if (p < 0.42) {
          x = X + s * reach * (1 - (2 * p) / 0.42);
          y = Y;
        } else {
          const u = (p - 0.42) / 0.58;
          x = X + s * (-reach + 2 * reach * ease(u) - Math.sin(u * Math.PI) * (1 - u) * 10);
          y = Y - Math.sin(Math.pow(u, 0.8) * Math.PI) * (7 + 15 * fast);
        }
        firm = 1.3;
      } else if (f.ground) {
        x = X + (k ? -10 : 10) * d;
        y = Y;
      } else {
        // En l'air les jambes pendent et traînent ; elles s'ouvrent pour se recevoir.
        const up = clamp(-f.vy / 900, -1, 1);
        x = hx + (k ? -13 : 9) * d - f.vx * 0.018;
        y = hy + (up > 0 ? (k ? 25 : 17) : 31) + Math.sin(t * 9 + k * 2.4) * 2.5;
        firm = 0.34;
      }
      if (f.act === Act.Attack && this.phase !== 0) {
        if (!f.item && !f.ground && f.actDir === 0 && !k && this.phase === 2) {
          // En l'air, c'est un coup de pied.
          x = hx + d * 34;
          y = hy - 6;
          firm = 2.4;
        } else if (f.ground) {
          x = X + d * (k ? -19 : 16);
          y = Y;
        }
      }
      this.aim(foot, x, y, firm);
      // Le genou plie vers l'avant.
      const knee = k ? Pt.KneeB : Pt.KneeA;
      const dx = x - hx;
      const dy = y - hy;
      const l = Math.min(34.5, Math.hypot(dx, dy)) || 1;
      const bend = Math.sqrt(Math.max(0, 17.5 * 17.5 - (l * l) / 4));
      this.aim(knee, hx + dx / 2 + (dy / l) * bend * d, hy + dy / 2 - (dx / l) * bend * d, firm);
    }
  }

  private hand(i: 0 | 1, nx: number, ny: number, x: number, y: number, firm: number, bend: number): void {
    this.aim(i ? Pt.HandB : Pt.HandA, nx + x, ny + y, firm);
    const l = Math.min(28.5, Math.hypot(x, y)) || 1;
    const h = Math.sqrt(Math.max(0, 14.5 * 14.5 - (l * l) / 4)) * bend;
    this.aim(i ? Pt.ElbowB : Pt.ElbowA, nx + x / 2 - (y / l) * h, ny + y / 2 + (x / l) * h, firm);
  }

  private arms(f: RenderFighter, nx: number, ny: number, d: number, fast: number, running: boolean, t: number, around: Around): void {
    // Au repos ils pendent ; en courant ils balancent mollement, en retard sur le buste ; en l'air ils flottent.
    const beat = running ? Math.sin(this.stride * Math.PI * 2) * 21 * Math.min(1, fast) : 0;
    const drift = -f.vx * 0.016;
    const loose = f.ground ? 0.5 : 0.3;
    const up = f.ground ? 0 : clamp(f.vy / 700, -0.4, 1.3);
    const wide = f.ground ? (running ? 5 : 10) : 21;
    this.hand(0, nx, ny, d * wide + beat + drift, (f.ground ? 25 : 12) - up * 26 + Math.sin(t * 2.6) * 0.8, loose, d);
    this.hand(1, nx, ny, d * -wide - beat + drift, (f.ground ? 25 : 14) - up * 28, loose, running ? d : -d);
    if (f.act === Act.Hang) {
      // Les deux mains sur l'appui, tout le reste pend et balance.
      const reach = f.actDir ? 0 : d * 13;
      const top = this.ry - GRASP - ny;
      this.hand(0, nx, ny, this.rx + reach - nx, top, 2.6, d);
      this.hand(1, nx, ny, this.rx + reach - d * 7 - nx, top + (f.actDir ? 9 : 0), 2.6, d);
      return;
    }
    if (around.outcome > 0 && f.act === Act.Free && f.ground) {
      const pump = Math.sin(t * 11) * 5;
      this.hand(0, nx, ny, d * 13, -24 - pump, 1.2, d);
      this.hand(1, nx, ny, d * -13, -24 + pump, 1.2, -d);
      return;
    }
    if (f.item) this.hold(f, nx, ny, d, running, t);
    if (this.throwFor < 0.2) this.hand(0, nx, ny, d * 28, lerp(-6, 8, this.throwFor / 0.2), 2.2, d);
    if (f.act === Act.Attack) this.strike(f, nx, ny, d);
    else if (f.act === Act.Charge) {
      const c = f.charge / BOW_MAX;
      const high = f.actDir === 1;
      this.hand(0, nx, ny, high ? d * 6 : d * 28, high ? -27 : 0, 2, d);
      this.hand(1, nx, ny, high ? d * 4 : d * (20 - 24 * c), high ? -20 + 22 * c : 0, 1.6, d);
      this.toolGoal = high ? this.facing(-Math.PI / 2, d) : this.facing(0, d);
    }
  }

  private toolGoal = 0;
  private facing(a: number, d: number): number {
    return d > 0 ? a : Math.PI - a;
  }

  private hold(f: RenderFighter, nx: number, ny: number, d: number, running: boolean, t: number): void {
    const sway = running ? Math.sin(this.stride * Math.PI * 4) * 3 : Math.sin(t * 2.6);
    const set = (x: number, y: number, a: number, firm = 1) => {
      this.hand(0, nx, ny, d * x, y + sway, firm, d);
      this.toolGoal = this.facing(a, d);
    };
    switch (f.item) {
      case Item.Epee:
        return set(running ? 9 : 14, 14, running ? -2.3 : -0.8);
      case Item.Poele:
        return set(15, 15, -0.5);
      case Item.Poisson:
        return set(14, 12, -1.1);
      case Item.Arc:
        return set(15, 13, 0.4);
      case Item.Gant:
        return set(16, 10, 0);
      case Item.Parapluie:
        if (!f.ground && f.vy > 0 && f.vy < 200) {
          this.hand(1, nx, ny, d * 2, -25, 1.6, d);
          return set(3, -28, -Math.PI / 2, 2);
        }
        return set(17, 8, 0);
      case Item.Canon:
      case Item.Grappin:
        this.hand(1, nx, ny, d * 19, 12, 1, d);
        // Le recul : l'arme se cabre, puis revient.
        return set(f.cd > 20 && f.item === Item.Canon ? 6 : 13, 11, f.actDir === 1 && f.cd > 12 ? -Math.PI / 2 : f.actDir === 2 && f.cd > 12 ? Math.PI / 2 : f.cd > 20 && f.item === Item.Canon ? -0.7 : 0, 1.3);
      case Item.Pogo:
        this.hand(1, nx, ny, d * 12, 13, 1.4, d);
        return set(14, 12, 0, 1.4);
      case Item.Enclume:
        this.hand(1, nx, ny, d * 6, 26, 1.4, d);
        return set(14, 25, 0, 1.4);
      default:
        return set(-9, -4, -1.2);
    }
  }

  private strikeLean(f: RenderFighter): number {
    const a = attackDef(f);
    if (f.actDir === 1) return f.actT < a.startup ? 0.22 : -0.12;
    if (f.actT < a.startup - 1) return -0.42 * (f.actT / a.startup);
    return !f.item && !f.ground ? -0.55 : 0.5;
  }

  /** Une frappe : il arme, il lance tout le bras, il revient. L'instant du coup est celui du combat. */
  private strike(f: RenderFighter, nx: number, ny: number, d: number): void {
    const a = attackDef(f);
    const hit = f.actT >= a.startup - 1 && f.actT < a.startup + a.active;
    this.phase = hit ? 2 : f.actT >= a.startup ? 3 : 1;
    const back = this.phase === 3 ? ease(clamp((f.actT - a.startup - a.active) / Math.max(1, a.total - a.startup - a.active), 0, 1)) : 0;
    const main: 0 | 1 = f.item || !this.side ? 0 : 1;
    const other: 0 | 1 = main ? 0 : 1;
    const high = f.actDir === 1;
    const blade = f.item === Item.Epee || f.item === Item.Poele || f.item === Item.Poisson;
    if (this.phase === 1) {
      const w = clamp(f.actT / a.startup, 0, 1);
      if (high) this.hand(main, nx, ny, d * 9, 24, 2.4, d);
      else this.hand(main, nx, ny, blade ? d * -12 * w : d * -15 * w, blade ? -24 * w : 6, 2.4, d);
      if (blade) this.toolGoal = this.facing(high ? 0.8 : -2.7, d);
      return;
    }
    if (high) this.hand(main, nx, ny, lerp(d * 7, d * 10, back), lerp(-28, 12, back), 3 - back * 2, d);
    else this.hand(main, nx, ny, d * lerp(29, 13, back), lerp(blade ? 6 : -1, 12, back), 3 - back * 2, d);
    if (f.item) this.toolGoal = this.facing(high ? -Math.PI / 2 : blade ? lerp(0.35, -0.6, back) : 0, d);
    this.hand(other, nx, ny, d * -14, 10, 1, d);
  }

  // --- Physique ----------------------------------------------------------------------------------------------

  private integrate(f: RenderFighter, around: Around): void {
    const { px, py, ox, oy } = this;
    const tone = this.tone;
    const limp = clamp(1 - tone * 1.6, 0, 1);
    const floor = f.ground;
    const drag = Math.exp(-STEP * lerp(1.1, 15, Math.min(1, tone)) * (limp > 0.5 && floor ? 3 : 1));
    // Son vol, c'est le combat qui le calcule : la pesanteur ne le plie que lorsqu'il touche le sol.
    const g = (floor ? GRAVITY * Math.max(limp, 0.12) : 260) * STEP * STEP;
    for (let i = 0; i < N; i++) {
      const vx = (px[i]! - ox[i]!) * drag;
      const vy = (py[i]! - oy[i]!) * drag;
      ox[i] = px[i]!;
      oy[i] = py[i]!;
      px[i] = px[i]! + vx;
      py[i] = py[i]! + vy + g;
      const pull = Math.min(0.85, GRIP[i]! * this.firm[i]!) * Math.min(1.3, tone) * 0.62;
      if (pull > 0.002) {
        px[i] = px[i]! + (this.tx[i]! - px[i]!) * pull;
        py[i] = py[i]! + (this.ty[i]! - py[i]!) * pull;
      }
    }
    for (let q = 0; q < 5; q++) {
      for (const [a, b, l] of BONES) this.bone(a, b, l, 1);
      // Rien ne se confond : genoux, coudes et mains gardent un peu d'air entre eux, même recroquevillé.
      for (const [a, b, l] of APART) this.bone(a, b, l, 0.3, true);
      // La nuque tient la tête loin du bassin ; un pantin la laisse tomber.
      this.bone(0, 2, 36.5, 0.08 + 0.5 * tone, true);
    }
    // Attache au combat : le milieu du corps reste sur sa position. Affalé, il n'en garde que l'aplomb.
    const cx = (px[1]! + px[2]!) / 2;
    const cy = (py[1]! + py[2]!) / 2;
    const hold = 0.34;
    const dx = (this.rx - cx) * hold * (limp > 0.05 ? 1 : 0);
    const dy = (floor ? 0 : (this.ry - CORE - cy) * hold) * limp;
    if (dx || dy)
      for (let i = 0; i < N; i++) {
        px[i] = px[i]! + dx * limp;
        ox[i] = ox[i]! + dx * limp;
        py[i] = py[i]! + dy;
        oy[i] = oy[i]! + dy;
      }
    this.collide(f, around, limp);
  }

  private bone(a: number, b: number, l: number, k: number, least = false): void {
    const { px, py } = this;
    const dx = px[b]! - px[a]!;
    const dy = py[b]! - py[a]!;
    const n = Math.sqrt(dx * dx + dy * dy) || 0.001;
    if (least && n > l) return;
    const w = LIGHT[a]! + LIGHT[b]!;
    const s = ((n - l) / n / w) * k;
    px[a] = px[a]! + dx * s * LIGHT[a]!;
    py[a] = py[a]! + dy * s * LIGHT[a]!;
    px[b] = px[b]! - dx * s * LIGHT[b]!;
    py[b] = py[b]! - dy * s * LIGHT[b]!;
  }

  /** Le corps s'écrase sur le décor : il s'y pose, il frotte, un bras peut pendre dans le vide. */
  private collide(f: RenderFighter, around: Around, limp: number): void {
    const { px, py, ox, oy } = this;
    for (const s of around.solids) {
      if (Math.abs(s.x + s.w / 2 - f.x) > s.w / 2 + 70 || s.y > f.y + 60 || s.y + s.h < f.y - 130) continue;
      const under = f.ground && Math.abs(s.y - f.y) < 4;
      if (s.thin && !under) continue;
      if (!under && limp < 0.3) continue;
      for (let i = 0; i < N; i++) {
        const r = i === Pt.Head ? 7.6 : RADIUS;
        const x = px[i]!;
        const y = py[i]!;
        if (x < s.x - r || x > s.x + s.w + r || y < s.y - r || y > s.y + s.h + r) continue;
        const top = y - (s.y - r);
        const west = x - (s.x - r);
        const east = s.x + s.w + r - x;
        if (under || top <= Math.min(west, east) + 4) {
          if (y > s.y + 30 && !under) continue;
          py[i] = s.y - r;
          // Frottement : couché, il glisse puis s'arrête.
          const grip = limp > 0.3 ? 0.16 : 0.5;
          ox[i] = ox[i]! + (px[i]! - ox[i]!) * grip;
          oy[i] = Math.min(oy[i]!, py[i]!) * 1;
          if (oy[i]! < py[i]!) oy[i] = py[i]! + (py[i]! - oy[i]!) * 0.22;
        } else if (west < east) {
          px[i] = s.x - r;
          ox[i] = px[i]! + (px[i]! - ox[i]!) * 0.3;
        } else {
          px[i] = s.x + s.w + r;
          ox[i] = px[i]! + (px[i]! - ox[i]!) * 0.3;
        }
      }
    }
  }

  // --- Arme et traînées ----------------------------------------------------------------------------------------

  /** L'arme a son poids : elle suit la main avec un retard, dépasse un peu, revient. Lâche, elle pend. */
  private swing(f: RenderFighter, dt: number): void {
    if (this.phase === 2 && this.wasPhase !== 2) this.swung = 1;
    const goal = this.tone > 0.4 ? this.toolGoal : Math.PI / 2;
    let off = goal - this.tool;
    off -= Math.round(off / (Math.PI * 2)) * Math.PI * 2;
    const w = f.act === Act.Attack ? 62 : 17;
    const e = Math.exp(-w * 0.72 * dt);
    this.toolV = (this.toolV + off * w * w * dt) * e;
    const turn = this.toolV * dt;
    this.tool += Math.abs(turn) > Math.abs(off) && f.act === Act.Attack ? off : turn;
    this.reach += ((f.act === Act.Attack && f.item === Item.Gant && this.phase === 2 ? 1 : 0) - this.reach) * (1 - Math.exp(-dt * (this.phase === 2 ? 70 : 12)));
  }

  private trails(f: RenderFighter, flung: boolean): void {
    const kick = !f.item && !f.ground && f.actDir === 0;
    const hand = kick ? Pt.FootA : f.item || !this.side ? Pt.HandA : Pt.HandB;
    const len = f.item === Item.Epee ? 58 : f.item === Item.Poele ? 50 : f.item === Item.Parapluie ? 47 : f.item === Item.Poisson ? 52 : 0;
    const hx = this.x(hand);
    const hy = this.y(hand);
    const now = this.time * 1000;
    while (this.tipCount && now - this.tipT[this.tipFrom]! > TRAIL_MS) (this.tipFrom = (this.tipFrom + 1) % TRAIL), this.tipCount--;
    while (this.bodyCount && now - this.bodyT[this.bodyFrom]! > TRAIL_MS * 2) (this.bodyFrom = (this.bodyFrom + 1) % TRAIL), this.bodyCount--;
    if (this.phase === 2 && len) {
      const steps = this.tipCount ? 5 : 1;
      let turn = this.tool - this.wasTool;
      turn -= Math.round(turn / (Math.PI * 2)) * Math.PI * 2;
      for (let k = 1; k <= steps; k++) {
        const q = k / steps;
        const a = this.wasTool + turn * q;
        const x = lerp(this.wasHandX, hx, q);
        const y = lerp(this.wasHandY, hy, q);
        if (this.tipCount === TRAIL) (this.tipFrom = (this.tipFrom + 1) % TRAIL), this.tipCount--;
        const i = (this.tipFrom + this.tipCount++) % TRAIL;
        this.midX[i] = x + Math.cos(a) * len * 0.72;
        this.midY[i] = y + Math.sin(a) * len * 0.72;
        this.tipX[i] = x + Math.cos(a) * len;
        this.tipY[i] = y + Math.sin(a) * len;
        this.tipT[i] = now;
      }
    }
    this.wasTool = this.tool;
    this.wasHandX = hx;
    this.wasHandY = hy;
    const last = (this.bodyFrom + this.bodyCount - 1) % TRAIL;
    if (flung && (!this.bodyCount || now - this.bodyT[last]! > 18)) {
      if (this.bodyCount === TRAIL) (this.bodyFrom = (this.bodyFrom + 1) % TRAIL), this.bodyCount--;
      const i = (this.bodyFrom + this.bodyCount++) % TRAIL;
      this.bodyX[i] = f.x;
      this.bodyY[i] = f.y - CORE;
      this.bodyT[i] = now;
    }
  }

  /** Réapparition : il repart d'un corps neuf. */
  renew(): void {
    this.fresh = true;
    this.tipCount = this.bodyCount = 0;
  }
}
