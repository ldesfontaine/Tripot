import { Act, BOW_MAX, Btn, Item, RUN, attackDef, type RenderFighter } from "@tripot/shared";

/*
 * Le squelette d'un bonhomme bâton. À chaque image, son état (course, chute, frappe, choc…) donne une
 * pose cible ; mains, pieds, bassin et buste la rejoignent chacun par un ressort amorti, calculé sur le
 * temps écoulé. Aucune pose ne saute donc à une autre, quelle que soit la cadence de l'écran.
 *
 * Tout est décoratif : le squelette lit l'état du combat et n'y change rien. Une commande agit tout de
 * suite dans la simulation, la pose la rattrape en quelques centièmes de seconde.
 *
 * Repère : origine aux pieds, x vers l'avant, y vers le bas (en pixels du monde).
 */

const HIP = -37;
const TORSO = 27;
const NECK = 18;
const LEG = 19.5;
const ARM = 17;
/** Centre de rotation quand il culbute. */
export const CORE = -44;
const TAU = Math.PI * 2;

/** Articulations pilotées par ressort. Mains : par rapport à l'épaule. Outil : angle, 0 devant, -π/2 vers le haut. */
const HX = 0, HY = 1, LEAN = 2, NOD = 3, FAX = 4, FAY = 5, FBX = 6, FBY = 7, MAX = 8, MAY = 9, MBX = 10, MBY = 11, TOOL = 12;
const JOINTS = 13;

/** Points du dessin, en pixels du monde : x puis y. */
export const Pt = { Hip: 0, Neck: 1, Head: 2, KneeA: 3, FootA: 4, ToeA: 5, KneeB: 6, FootB: 7, ToeB: 8, ElbowA: 9, HandA: 10, ElbowB: 11, HandB: 12 } as const;
const POINTS = 13;

/** Points gardés pour la traînée d'une arme ou d'un corps projeté. */
export const TRAIL = 28;
const TRAIL_MS = 95;

/** Ce que le décor dit au squelette. */
export interface Around {
  /** Vide juste devant (1) ou derrière (-1) ses pieds, dans le sens du monde ; 0 : bien posé. */
  edge: number;
  /** Hauteur de chute avant le prochain appui (px). */
  gap: number;
  /** Fin de manche : 1 il a gagné, -1 il a perdu, 0 on joue. */
  outcome: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ease = (t: number) => t * t * (3 - 2 * t);

/** Position des points au repos, pour les calculs intermédiaires (évite d'en créer). */
const foot = { x: 0, y: 0 };

/** Pied dans la foulée : au sol il recule avec lui, puis il repasse devant en levant le talon. */
function stride(phase: number, reach: number, lift: number, planted: number): void {
  const p = phase - Math.floor(phase);
  if (p < planted) {
    foot.x = reach * (1 - (2 * p) / planted);
    foot.y = 0;
    return;
  }
  const u = (p - planted) / (1 - planted);
  foot.x = -reach + 2 * reach * ease(u) - Math.sin(u * Math.PI) * (1 - u) * 11;
  foot.y = -lift * Math.sin(Math.pow(u, 0.8) * Math.PI);
}

export class Puppet {
  /** Points du dessin : [x0, y0, x1, y1…]. */
  readonly pts = new Float32Array(POINTS * 2);
  private readonly pos = new Float32Array(JOINTS);
  private readonly vel = new Float32Array(JOINTS);
  private readonly goal = new Float32Array(JOINTS);
  /** Sens du corps : 1 vers la droite, -1 vers la gauche ; il passe par la face en se retournant. */
  turn = 1;
  /** Culbute (radians, sens des aiguilles d'une montre). */
  spin = 0;
  private spinV = 0;
  /** Angle de l'outil dans le monde. */
  tool = 0;
  /** Sortie du ressort du gant (0 à 1), écrasement de l'échasse. */
  reach = 0;
  squash = 0;
  /** Yeux : 0 ouvert, 1 plissé par l'effort, 2 sonné. */
  mood = 0;
  /** À ramasser par les effets, une fois : réception (force), envol (1 du sol, 2 en l'air), coup parti, démarrage, freinage. */
  landed = 0;
  leapt = 0;
  swung = 0;
  started = 0;
  skidding = 0;
  /** Frappe en cours : 0 non, 1 armement, 2 coup porté, 3 retour. */
  phase = 0;

  /** Objet tout juste ramassé : ce qu'il lui reste de chemin jusqu'à la main (1 à 0), et d'où il vient. */
  lift = 0;
  liftX = 0;
  liftY = 0;

  /** Traînée de l'arme (ou du poing) et du corps projeté, avec l'instant de chaque point. */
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

  /** Corps déformé le long d'une direction du monde : négatif écrasé par le coup, positif étiré par le vol. */
  private dent = 0;
  private dentX = 1;
  private dentY = 0;
  private blow = 0;
  /** Tremblement sur place pendant l'arrêt à l'impact (px). */
  private jolt = 0;
  private stretch = 0;
  private fresh = true;
  private time = 0;
  private step = 0;
  private side = 0;
  private wasGround = false;
  private wasAct = 0;
  private wasPhase = 0;
  private wasActT = 0;
  private wasJumps = 1;
  private wasX = 0;
  private wasTool = 0;
  private wasHandX = 0;
  private wasHandY = 0;
  private fall = 0;
  private runFor = 0;
  private landFor = 1;
  private throwFor = 1;
  /** Rebord rattrapé de justesse : temps depuis, et hauteur qu'il reste à monter à l'image. */
  private heaveFor = 1;
  private rise = 0;
  private wasY = 0;
  private hurtFor = 1;
  private kind = 0;
  private kindFor = 1;

  /** `calm` : animations réduites (ni salto, ni culbute, ni danse). */
  update(f: RenderFighter, ms: number, around: Around, calm = false): void {
    // Arrêt à l'impact : la pose se fige presque, comme la simulation.
    const dt = Math.min(0.1, ms / 1000) * (f.stop > 0 ? 0.12 : 1);
    this.time += dt;
    this.landed = this.leapt = this.swung = this.started = this.skidding = 0;
    if (f.act === Act.Dead) {
      this.fresh = true;
      return;
    }
    if (this.fresh) this.reset(f);
    const g = this.goal;
    const t = this.time + f.slot * 1.7;
    const speed = Math.abs(f.vx);
    const fast = clamp(speed / RUN, 0, 1.4);
    const push = (f.prevButtons & Btn.Right ? 1 : 0) - (f.prevButtons & Btn.Left ? 1 : 0);
    /** Avance-t-il dans le sens où il regarde ? */
    const ahead = f.vx * f.face >= 0 ? 1 : -1;
    const free = f.act === Act.Free;

    // --- Ce qui vient de se passer ---------------------------------------------------------------
    this.landFor += dt;
    this.throwFor += dt;
    this.hurtFor += dt;
    this.heaveFor += dt;
    this.rise *= Math.exp(-dt * 24);
    this.lift = this.lift < 0.02 ? 0 : this.lift * Math.exp(-dt * 26);
    if (f.ground && !this.wasGround && this.wasY - f.y > 4 && this.wasY - f.y < 24) {
      // Les pieds ont accroché le rebord : il s'y hisse au lieu d'y apparaître.
      this.heaveFor = 0;
      this.rise = this.wasY - f.y;
    }
    if (f.ground && !this.wasGround) {
      // Réception : le bassin encaisse, d'autant plus que la chute était rapide.
      this.landed = clamp(this.fall / 1300, 0.12, 1);
      this.vel[HY] = this.vel[HY]! + this.landed * 760;
      this.vel[MAY] = this.vel[MAY]! + this.landed * 520;
      this.vel[MBY] = this.vel[MBY]! + this.landed * 520;
      this.vel[LEAN] = this.vel[LEAN]! + this.landed * 3.4;
      this.landFor = 0;
    }
    if (!f.ground && this.wasGround && f.vy < -300) {
      this.leapt = 1;
      this.vel[HY] = this.vel[HY]! - 330;
      this.vel[FAY] = this.vel[FAY]! + 260;
      this.vel[FBY] = this.vel[FBY]! + 320;
    }
    if (!f.ground && !this.wasGround && f.jumps < this.wasJumps && f.vy < 0 && free) {
      this.leapt = 2;
      if (!calm) this.spin -= TAU * f.face;
    }
    if (f.act === Act.Attack && (this.wasAct !== Act.Attack || f.actT < this.wasActT)) this.side ^= 1;
    if (f.act === Act.Stun && (this.wasAct !== Act.Stun || f.actT > this.wasActT + 3)) {
      // Choc : la tête et le buste partent d'abord, les membres suivent.
      const hard = clamp((speed + Math.abs(f.vy)) / 1100, 0.25, 1.2);
      this.vel[LEAN] = this.vel[LEAN]! - ahead * hard * -16;
      this.vel[NOD] = this.vel[NOD]! + ahead * hard * 14;
      this.hurtFor = 0;
    }
    this.runFor = f.ground && push && speed > 40 && ahead > 0 ? this.runFor + dt : 0;
    if (this.runFor > 0 && this.runFor <= dt * 1.5 && speed < 330) this.started = 1;
    const turning = f.ground && push !== 0 && speed > 110 && Math.sign(f.vx) !== push;
    const braking = f.ground && free && speed > 120 && (push === 0 || turning);
    if (braking) this.skidding = fast;

    // --- Pose cible --------------------------------------------------------------------------------
    let body = 26;
    let legs = 34;
    let arms = 30;
    let kind = 0;
    this.mood = 0;
    this.phase = 0;
    const tired = f.dmg > 120 ? 1 : f.dmg > 60 ? 0.4 : 0;
    if (f.ground && (speed > 30 || (free && push !== 0)) && f.act !== Act.Stun) {
      if (braking) {
        kind = 1;
        this.skid(turning, fast, ahead);
        legs = 60;
        body = 40;
      } else {
        kind = 2;
        this.run(f, fast, ahead, dt);
        legs = 95;
        arms = 44;
      }
    } else if (f.ground) {
      kind = 3;
      this.stand(t, tired, around.edge * f.face);
      if (this.landFor < 0.13) {
        g[HY] = g[HY]! + 7;
        g[MAY] = g[MAY]! + 6;
        g[MBY] = g[MBY]! + 6;
      }
    } else {
      kind = 4;
      this.air(f, t, around.gap, fast);
      arms = 24;
      legs = 30;
    }
    if (f.item && f.act !== Act.Stun) this.hold(f, t, kind === 2);
    if (this.heaveFor < 0.16 && f.ground && free) {
      const k = 1 - this.heaveFor / 0.16;
      g[HY] = g[HY]! + 11 * k;
      g[LEAN] = g[LEAN]! + 0.5 * k;
      g[MAX] = lerp(g[MAX]!, 14, k);
      g[MAY] = lerp(g[MAY]!, 25, k);
      g[MBX] = lerp(g[MBX]!, 7, k);
      g[MBY] = lerp(g[MBY]!, 26, k);
      g[FAY] = g[FAY]! - 12 * k;
    }
    if (this.throwFor < 0.24 && free) {
      const k = 1 - this.throwFor / 0.24;
      g[MAX] = lerp(g[MAX]!, 31, k);
      g[MAY] = lerp(g[MAY]!, 2, k);
      g[LEAN] = g[LEAN]! + 0.26 * k;
      arms = 70;
    }
    if (f.act === Act.Attack) {
      kind = 5;
      this.strike(f);
      this.mood = 1;
      arms = 92;
      body = 60;
      legs = f.ground ? 60 : 34;
    } else if (f.act === Act.Charge) {
      kind = 6;
      this.draw(f, t);
      this.mood = 1;
      arms = 48;
    } else if (f.act === Act.Spray) {
      kind = 7;
      this.spray(f);
      this.mood = 1;
      arms = 48;
    } else if (f.act === Act.Stun) {
      kind = 8;
      this.mood = 2;
      this.tumble(f, t, speed, ahead);
      arms = 17;
      legs = 19;
      body = 22;
    } else if (around.outcome) {
      kind = 9;
      if (around.outcome > 0) this.cheer(t, calm);
      else this.sulk(t);
    }
    // Un changement d'attitude se fait en souplesse ; une frappe, elle, part tout de suite.
    if (kind !== this.kind) {
      this.kind = kind;
      this.kindFor = 0;
    }
    this.kindFor += dt;
    const soft = kind === 5 ? 1 : clamp(0.5 + this.kindFor * 4.5, 0, 1);

    // --- Culbute --------------------------------------------------------------------------------------
    const flung = f.act === Act.Stun && !(f.ground && speed < 260) && speed + Math.abs(f.vy) > 330;
    if (flung && !calm) {
      const want = clamp((speed + Math.abs(f.vy) * 0.6) / 75, 4, 15) * (f.vx >= 0 ? 1 : -1);
      this.spinV += (want - this.spinV) * (1 - Math.exp(-dt * 14));
      this.spin += this.spinV * dt;
    } else {
      // Il se remet d'aplomb par le plus court chemin (un salto, lui, se termine).
      if (this.spinV) {
        this.spin -= Math.round(this.spin / TAU) * TAU;
        this.spinV = 0;
      }
      const rate = Math.abs(this.spin) > 1.2 ? 9 : 15;
      this.spin *= Math.exp(-dt * rate);
      if (Math.abs(this.spin) < 0.002) this.spin = 0;
    }
    if (calm) this.spin = 0;

    // --- Déformation : écrasé par l'impact, puis étiré dans le sens du vol ------------------------------
    const real = Math.min(0.1, ms / 1000);
    const pace = Math.hypot(f.vx, f.vy);
    let want = 0;
    if (f.act === Act.Stun && f.stop > 0 && this.blow) {
      want = -0.16 - 0.26 * this.blow;
      this.shiver += real;
      this.jolt = calm ? 0 : Math.sin(this.shiver * 95) * (1.5 + 4.5 * this.blow);
    } else {
      this.jolt = 0;
      if (flung && pace > 420) {
        want = Math.min(0.34, (pace - 420) / 3600);
        this.dentX = f.vx / pace;
        this.dentY = f.vy / pace;
        this.blow = 0;
      }
    }
    if (calm) want *= 0.4;
    this.dent += (want - this.dent) * (1 - Math.exp(-real * (want < 0 ? 90 : 30)));

    // --- Ressorts ---------------------------------------------------------------------------------------
    for (let i = 0; i < JOINTS; i++) this.spring(i, (i < 4 ? body : i < 8 ? legs : i < 12 ? arms : f.act === Act.Attack ? 70 : 24) * soft, dt);
    this.turn += (f.face - this.turn) * (1 - Math.exp(-dt * (f.act === Act.Attack ? 60 : 26)));
    this.reach += ((f.act === Act.Attack && f.item === Item.Gant && this.phase === 2 ? 1 : 0) - this.reach) * (1 - Math.exp(-dt * (this.phase === 2 ? 70 : 12)));
    this.stretch += ((this.phase === 2 && f.item !== Item.Gant ? 1 : 0) - this.stretch) * (1 - Math.exp(-dt * 55));
    const crushed = f.item === Item.Pogo && f.vy < -520 ? 1 : 0;
    this.squash += (crushed - this.squash) * (1 - Math.exp(-dt * 26));

    this.place(f);
    this.trails(f, flung);
    this.wasPhase = this.phase;
    this.wasGround = f.ground;
    this.wasAct = f.act;
    this.wasActT = f.actT;
    this.wasJumps = f.jumps;
    this.wasX = f.x;
    this.wasY = f.y;
    this.fall = Math.max(0, f.vy);
  }

  /** Il vient d'apparaître : directement en pose, sans élastique depuis l'ancienne. */
  private reset(f: RenderFighter): void {
    this.fresh = false;
    this.air(f, 0, 999, 0);
    this.goal[TOOL] = -1;
    this.pos.set(this.goal);
    this.vel.fill(0);
    this.turn = f.face;
    this.spin = this.spinV = this.reach = this.squash = this.stretch = 0;
    this.tipCount = this.bodyCount = 0;
    this.wasGround = f.ground;
    this.wasAct = f.act;
    this.wasActT = f.actT;
    this.wasJumps = f.jumps;
    this.wasX = f.x;
    this.wasY = f.y;
    this.rise = 0;
    this.landFor = this.throwFor = this.hurtFor = this.heaveFor = 1;
  }

  private set(hx: number, hy: number, lean: number, ax: number, ay: number, bx: number, by: number): void {
    const g = this.goal;
    g[HX] = hx;
    g[HY] = HIP + hy;
    g[LEAN] = lean;
    g[NOD] = 0;
    g[FAX] = ax;
    g[FAY] = ay;
    g[FBX] = bx;
    g[FBY] = by;
  }

  private hands(ax: number, ay: number, bx: number, by: number): void {
    const g = this.goal;
    g[MAX] = ax;
    g[MAY] = ay;
    g[MBX] = bx;
    g[MBY] = by;
  }

  // --- Attitudes ------------------------------------------------------------------------------------------

  /** Debout : en garde, il respire. Amoché, il s'affaisse. Au bord du vide, il mouline des bras. */
  private stand(t: number, tired: number, edge: number): void {
    const breath = Math.sin(t * 2.4);
    this.set(Math.sin(t * 1.2) * 1.4, breath * 0.9 + tired * 4, 0.07 + tired * 0.26, 9, 0, -9, 0);
    this.hands(lerp(16, 7, tired), lerp(7, 24, tired) + breath * 1.4, lerp(8, -4, tired), lerp(10, 25, tired) - breath);
    this.goal[NOD] = tired * 0.25;
    if (!edge) return;
    const w = t * 13;
    this.goal[LEAN] = edge * -0.16 + Math.sin(t * 5) * 0.13;
    this.hands(22 + Math.cos(w) * 7, 1 + Math.sin(w) * 15, -22 + Math.cos(w + 2) * 7, 1 + Math.sin(w + 2) * 15);
  }

  /** Course : le pied au sol ne glisse pas, le bassin rebondit, les bras balancent à l'opposé. */
  private run(f: RenderFighter, fast: number, ahead: number, dt: number): void {
    const loaded = f.item === Item.Enclume;
    const length = (loaded ? 54 : 58) + 64 * Math.min(1, fast);
    this.step += (Math.abs(f.vx) * dt * ahead) / length;
    this.step -= Math.floor(this.step);
    const p = this.step;
    const planted = 0.36;
    const reach = (length * planted) / 2;
    const lift = 5 + 15 * Math.min(1, fast);
    stride(p, reach, lift, planted);
    const ax = foot.x;
    const ay = foot.y;
    stride(p + 0.5, reach, lift, planted);
    const bounce = Math.cos((p - planted / 2) * TAU * 2);
    const start = this.runFor > 0 && fast < 0.85 ? 1 - fast : 0;
    this.set(2 * fast + start * 4, 2.5 + bounce * (1 + 1.8 * Math.min(1, fast)) + start * 5, (0.1 + 0.17 * fast + start * 0.34) * (ahead > 0 ? 1 : 0.2), ax + 1, ay, foot.x + 1, foot.y);
    const s = Math.sin((p + 0.04) * TAU);
    const wide = 7 + 11 * Math.min(1, fast);
    // La main qui avance remonte, celle qui recule passe derrière la hanche.
    this.hands(2 - s * wide, 14 - Math.max(0, -s) * 9 * fast, 2 + s * wide, 14 - Math.max(0, s) * 9 * fast);
  }

  /** Il plante les talons ; s'il repart dans l'autre sens, il pousse déjà dessus. */
  private skid(turning: boolean, fast: number, ahead: number): void {
    const k = clamp(fast, 0.25, 1);
    if (turning || ahead < 0) {
      this.set(5 * k, 8 * k, 0.4 * k, 7, 0, -10 - 13 * k, 0);
      this.hands(15, 10, -15, 4);
      return;
    }
    this.set(-9 * k, 9 * k, -0.5 * k, 9 + 19 * k, 0, -5, 0);
    this.goal[NOD] = 0.3 * k;
    this.hands(21, -4, -17, -3);
  }

  /** En l'air : genoux groupés en montant, bras écartés en tombant, jambes tendues juste avant le sol. */
  private air(f: RenderFighter, t: number, gap: number, fast: number): void {
    const k = ease(clamp((f.vy + 520) / 1000, 0, 1));
    const dive = f.act === Act.Free && f.prevButtons & Btn.Down && f.vy > 250 ? 1 : 0;
    const flap = Math.sin(t * 17) * 3.5 * k;
    this.set(1, 0, lerp(0.2, -0.05, k) + 0.12 * fast, lerp(13, 9, k), lerp(-17, -7, k), lerp(-11, -11, k), lerp(-1, -10, k));
    this.hands(lerp(13, 21, k), lerp(-13, -9, k) + flap, lerp(-13, -18, k), lerp(5, -11, k) - flap);
    if (dive) {
      this.set(0, 1, 0.05, 4, -1, -5, -3);
      this.hands(8, -27, -7, -27);
    }
    if (f.vy > 100 && gap < 30 + f.vy * 0.07) {
      this.goal[FAX] = 9;
      this.goal[FBX] = -9;
      this.goal[FAY] = this.goal[FBY] = 0;
    }
  }

  /** Projeté : bras et jambes traînent derrière le mouvement ; sonné au sol, il titube. */
  private tumble(f: RenderFighter, t: number, speed: number, ahead: number): void {
    const total = Math.sqrt((f.vx) ** 2 + (f.vy) ** 2);
    if (total < 330 || (f.ground && speed < 260)) {
      this.set(-6 * ahead, 5, -0.42 * ahead, 13, 0, -9, 0);
      this.goal[NOD] = -0.3 * ahead;
      this.hands(6 + Math.sin(t * 19) * 5, -14, -13, -9 + Math.cos(t * 17) * 5);
      return;
    }
    // Direction opposée au vol, ramenée dans le repère du corps qui tourne.
    const c = Math.cos(this.spin);
    const s = Math.sin(this.spin);
    const ux = -f.vx / total;
    const uy = -f.vy / total;
    const bx = (ux * c + uy * s) * f.face;
    const by = -ux * s + uy * c;
    const shake = Math.sin(t * 23) * 6;
    this.set(0, 0, -0.1, 0, 0, 0, 0);
    const g = this.goal;
    g[FAX] = bx * 24 - by * 11 + shake * 0.5;
    g[FAY] = HIP + by * 24 + bx * 11 + 12;
    g[FBX] = bx * 24 + by * 11 - shake * 0.5;
    g[FBY] = HIP + by * 24 - bx * 11 + 12;
    this.hands(bx * 26 - by * 14, by * 26 + bx * 14 + shake, bx * 26 + by * 14, by * 26 - bx * 14 - shake);
  }

  /** Victoire : il saute sur place, les poings en l'air tour à tour. */
  private cheer(t: number, calm: boolean): void {
    const hop = calm ? 0 : Math.abs(Math.sin(t * 5.2)) * 17;
    const pump = Math.sin(t * 10.4) * (calm ? 2 : 6);
    this.set(0, -hop + (hop < 3 ? 5 : 0), 0, 8, -hop * 0.9, -8, -hop * 1.1);
    this.hands(19, -23 - pump, -19, -23 + pump);
    this.goal[NOD] = -0.12;
  }

  private sulk(t: number): void {
    this.set(0, 5, 0.34, 7, 0, -7, 0);
    this.hands(5, 27, -1, 27);
    this.goal[NOD] = 0.45 + Math.sin(t * 2.2) * 0.12;
  }

  // --- Objets tenus -------------------------------------------------------------------------------------------

  /** Chaque objet se porte à sa façon, à l'arrêt comme en courant. */
  private hold(f: RenderFighter, t: number, running: boolean): void {
    const g = this.goal;
    switch (f.item) {
      case Item.Epee:
        // Sur l'épaule en courant, garde basse sinon.
        g[MAX] = running ? 11 : 13;
        g[MAY] = running ? 5 + Math.sin(this.step * TAU * 2) * 1.5 : 15;
        g[TOOL] = running ? -2.45 : -0.95;
        return;
      case Item.Poele:
        g[MAX] = running ? g[MAX]! * 0.55 + 6 : 14;
        g[MAY] = 15;
        g[TOOL] = running ? 0.5 : -0.45;
        return;
      case Item.Gant:
        this.hands(15, 8, 9, 13);
        g[TOOL] = 0;
        return;
      case Item.Parapluie:
        if (!f.ground && f.vy > 0 && f.vy < 200 && f.act === Act.Free) {
          // Il plane : pendu au manche, les jambes suivent en retard.
          const sway = Math.sin(t * 2.7) * 5 - clamp(f.vx * f.face * 0.018, -7, 7);
          this.set(sway * 0.4, 1, 0.02, 4 + sway, -1, -3 + sway * 1.3, -4);
          this.hands(4, -31, 1, -27);
          g[TOOL] = -Math.PI / 2;
          return;
        }
        g[MAX] = 19;
        g[MAY] = 5;
        g[TOOL] = 0;
        return;
      case Item.Poulet:
        g[MAX] = 13;
        g[MAY] = running ? 9 : 13;
        g[TOOL] = -1.15 + Math.sin(t * (running ? 21 : 3)) * (running ? 0.35 : 0.08);
        return;
      case Item.Pogo:
        // Debout sur les repose-pieds, les deux mains au guidon.
        this.set(-3, -5 + this.squash * 10, 0.06 + clamp(f.vx * f.face * 0.0005, -0.2, 0.3), 7, -19 + this.squash * 8, -4, -19 + this.squash * 8);
        this.hands(15, 11, 12, 13);
        g[TOOL] = 0;
        return;
      case Item.Extincteur:
        this.hands(17, 15, 6, 20);
        g[TOOL] = 0;
        return;
      case Item.Enclume:
        // À bout de bras, le ventre en avant.
        g[HY] = g[HY]! + 5;
        g[LEAN] = -0.2;
        this.hands(14, 23, 7, 25);
        g[TOOL] = 0;
        return;
      case Item.Arc:
        g[MAX] = running ? 9 : 15;
        g[MAY] = 14;
        g[TOOL] = running ? 0.9 : 0.35;
        return;
      case Item.Chapeau:
        g[MAX] = 14;
        g[MAY] = running ? 6 : 11;
        g[TOOL] = 0;
        return;
      case Item.Ventouse:
        g[MAX] = running ? 8 : 14;
        g[MAY] = running ? 3 : 13;
        g[TOOL] = running ? -2.3 : -0.5;
        return;
      default:
        // Banane, pétard : la main déjà en arrière, prête à lancer.
        g[MAX] = running ? 9 : -9;
        g[MAY] = running ? 5 : -7;
        g[TOOL] = -1.2;
    }
  }

  /** Une frappe : armement, coup, retour. L'instant du coup est celui de la simulation. */
  private strike(f: RenderFighter): void {
    const g = this.goal;
    const d = attackDef(f);
    const up = f.actDir === 1;
    const wind = clamp(f.actT / d.startup, 0, 1);
    const hit = f.actT >= d.startup - 1 && f.actT < d.startup + d.active;
    const back = clamp((f.actT - d.startup - d.active) / Math.max(1, d.total - d.startup - d.active), 0, 1);
    this.phase = hit ? 2 : f.actT >= d.startup ? 3 : 1;
    if (hit && this.wasPhase !== 2) this.swung = 1;
    // Au sol on se fend, en l'air les jambes gardent leur chute.
    const floor = f.ground;
    if (this.phase === 1) this.windUp(f.item, up, wind, floor);
    else {
      // Retour : du coup porté vers la garde, sans repasser par l'armement.
      const k = ease(back);
      const rest0 = g[HX]!, rest1 = g[HY]!, rest2 = g[LEAN]!, rest4 = g[FAX]!, rest6 = g[FBX]!;
      const m8 = g[MAX]!, m9 = g[MAY]!, m10 = g[MBX]!, m11 = g[MBY]!, m12 = g[TOOL]!;
      this.followThrough(f.item, up, floor);
      if (k > 0) {
        g[HX] = lerp(g[HX]!, rest0, k);
        g[HY] = lerp(g[HY]!, rest1, k);
        g[LEAN] = lerp(g[LEAN]!, rest2, k);
        g[FAX] = lerp(g[FAX]!, rest4, k);
        g[FBX] = lerp(g[FBX]!, rest6, k);
        g[MAX] = lerp(g[MAX]!, m8, k);
        g[MAY] = lerp(g[MAY]!, m9, k);
        g[MBX] = lerp(g[MBX]!, m10, k);
        g[MBY] = lerp(g[MBY]!, m11, k);
        g[TOOL] = lerp(g[TOOL]!, m12, k);
      }
    }
  }

  private stance(hx: number, hy: number, lean: number, ax: number, bx: number, floor: boolean): void {
    const g = this.goal;
    g[HX] = hx;
    g[HY] = HIP + hy;
    g[LEAN] = lean;
    if (!floor) return;
    g[FAX] = ax;
    g[FBX] = bx;
    g[FAY] = g[FBY] = 0;
  }

  private windUp(item: number, up: boolean, wind: number, floor: boolean): void {
    const g = this.goal;
    const k = ease(wind);
    if (up) {
      // Vers le haut : il se ramasse, l'arme passe en bas.
      this.stance(-1, 10 * k, 0.16 * k, 10, -10, floor);
      if (item === Item.Epee || item === Item.Poele || item === Item.Poulet || item === Item.Parapluie) {
        this.hands(12, 21, 5, 18);
        g[TOOL] = item === Item.Parapluie ? -1.1 : 0.75;
      } else if (item === Item.Gant) {
        this.hands(8, 12, 3, 14);
        g[TOOL] = -Math.PI / 2;
      } else this.hands(6, 23, 13, 0);
      return;
    }
    switch (item) {
      case Item.Epee:
        // À deux mains, loin derrière la tête : on la voit venir.
        this.stance(-7 * k, 3 * k, -0.3 * k, 8, -16, floor);
        this.hands(-13 * k + 4, -26 * k + 4, -8 * k, -21 * k + 2);
        g[TOOL] = lerp(-1.3, -2.75, k);
        return;
      case Item.Poele:
        this.stance(-4 * k, 5 * k, 0.05, 9, -13, floor);
        this.hands(-17 * k, 17, 14, 5);
        g[TOOL] = lerp(0.4, 2.55, k);
        return;
      case Item.Gant:
        this.stance(-3, 4, -0.06, 11, -13, floor);
        this.hands(6, 8, 2, 12);
        g[TOOL] = 0;
        return;
      case Item.Parapluie:
        this.stance(-6 * k, 4 * k, -0.12 * k, 7, -14, floor);
        this.hands(-9 * k, 8, 15, 3);
        g[TOOL] = 0;
        return;
      case Item.Poulet:
        this.stance(-3 * k, 1, -0.16 * k, 8, -12, floor);
        this.hands(-13, -15, 13, 5);
        g[TOOL] = -2.9;
        return;
      default:
        // Poings : gauche, puis droite.
        this.stance(-4 * k, 3 * k, -0.2 * k, 8, -13, floor);
        if (this.side) this.hands(15, 4, -14 * k, 9);
        else this.hands(-14 * k, 9, 15, 4);
    }
  }

  private followThrough(item: number, up: boolean, floor: boolean): void {
    const g = this.goal;
    if (up) {
      this.stance(1, -3, -0.04, 6, -8, floor);
      if (item === Item.Gant) {
        this.hands(5, -18, 1, -14);
        g[TOOL] = -Math.PI / 2;
      } else if (item && item !== Item.Pogo) {
        this.hands(5, -33, -10, 8);
        g[TOOL] = -Math.PI / 2 - 0.1;
      } else this.hands(15, -37, -10, 13);
      return;
    }
    switch (item) {
      case Item.Epee:
        this.stance(10, 7, 0.44, 25, -18, floor);
        this.hands(29, 9, 23, 12);
        g[TOOL] = 0.22;
        return;
      case Item.Poele:
        this.stance(6, -1, 0.14, 16, -15, floor);
        this.hands(28, -9, -11, 12);
        g[TOOL] = -0.55;
        return;
      case Item.Gant:
        // Le ressort le repousse en arrière.
        this.stance(-5, 5, -0.24, 16, -17, floor);
        this.hands(22, 5, 15, 9);
        g[TOOL] = 0;
        return;
      case Item.Parapluie:
        this.stance(10, 7, 0.34, 26, -19, floor);
        this.hands(32, 3, -14, 4);
        g[TOOL] = 0;
        return;
      case Item.Poulet:
        this.stance(5, 2, 0.26, 15, -14, floor);
        this.hands(29, 3, -10, 10);
        g[TOOL] = 0.35;
        return;
      default:
        this.stance(8, 5, 0.3, 21, -17, floor);
        if (this.side) this.hands(-10, 11, 34, 5);
        else this.hands(34, 5, -10, 11);
    }
  }

  /** Arc : le bras tendu vise, l'autre recule avec la corde. */
  private draw(f: RenderFighter, t: number): void {
    const g = this.goal;
    const c = f.charge / BOW_MAX;
    const shiver = c >= 1 ? Math.sin(t * 60) * 1.1 : 0;
    this.stance(-3 * c, 3 + c * 2, -0.06 - 0.1 * c, 13, -13, f.ground);
    if (f.actDir === 1) {
      this.hands(9, -31 + shiver, 8, -26 + 20 * c);
      g[TOOL] = -Math.PI / 2 + 0.26;
    } else {
      this.hands(32, 1 + shiver, 25 - 24 * c, 1);
      g[TOOL] = 0;
    }
  }

  private spray(f: RenderFighter): void {
    const g = this.goal;
    const kick = Math.sin(this.time * 55) * 1.6;
    this.stance(-6, 5, -0.24, 17, -16, f.ground);
    if (f.actDir === 1) {
      this.hands(9, -20 + kick, 2, 4);
      g[TOOL] = -Math.PI / 2;
    } else {
      this.hands(24 + kick, 7, 8, 13);
      g[TOOL] = 0;
    }
  }

  // --- Mécanique -------------------------------------------------------------------------------------------------

  /** Ressort critique, résolu exactement : même résultat à 30, 60 ou 144 images par seconde. */
  private spring(i: number, omega: number, dt: number): void {
    const f = Math.exp(-omega * dt);
    const d = this.pos[i]! - this.goal[i]!;
    const v = this.vel[i]!;
    const k = (v + omega * d) * dt;
    this.vel[i] = (v - omega * k) * f;
    this.pos[i] = this.goal[i]! + (d + k) * f;
  }

  /** Point du corps vers le monde : retournement, puis culbute autour du ventre. */
  private world(i: number, x: number, y: number, f: RenderFighter): void {
    // En se retournant il garde de l'épaisseur : à plat, il ne serait plus qu'un trait le temps d'une image.
    const px = x * (this.turn < 0 ? Math.min(-0.45, this.turn) : Math.max(0.45, this.turn));
    const py = y - CORE;
    const c = Math.cos(this.spin);
    const s = Math.sin(this.spin);
    let wx = px * c - py * s;
    let wy = px * s + py * c;
    if (this.dent) {
      const along = (wx * this.dentX + wy * this.dentY) * this.dent * 1.5;
      wx = wx * (1 - this.dent * 0.5) + this.dentX * along;
      wy = wy * (1 - this.dent * 0.5) + this.dentY * along;
    }
    this.pts[i * 2] = f.x + this.jolt + wx;
    this.pts[i * 2 + 1] = f.y + this.rise + CORE + wy;
  }

  /** Membre à deux os : pose l'articulation du milieu et l'extrémité (ramenée à portée). */
  private limb(mid: number, end: number, ox: number, oy: number, x: number, y: number, bone: number, bend: number, f: RenderFighter): void {
    let dx = x - ox;
    let dy = y - oy;
    let l = Math.sqrt((dx) ** 2 + (dy) ** 2) || 0.001;
    const max = bone * 2 * 0.995;
    if (l > max) {
      dx *= max / l;
      dy *= max / l;
      l = max;
    }
    const h = Math.sqrt(Math.max(0, bone * bone - (l * l) / 4)) * bend;
    this.world(mid, ox + dx / 2 + (dy / l) * h, oy + dy / 2 - (dx / l) * h, f);
    this.world(end, ox + dx, oy + dy, f);
  }

  private place(f: RenderFighter): void {
    const p = this.pos;
    const hx = p[HX]!;
    const hy = p[HY]!;
    const lean = p[LEAN]!;
    const nx = hx + Math.sin(lean) * TORSO;
    const ny = hy - Math.cos(lean) * TORSO;
    const nod = lean * 0.7 + p[NOD]!;
    this.world(Pt.Hip, hx, hy, f);
    this.world(Pt.Neck, nx, ny, f);
    this.world(Pt.Head, nx + Math.sin(nod) * NECK + 1.5, ny - Math.cos(nod) * NECK, f);
    // Au sol, un pied ne passe jamais dessous.
    const low = f.ground && f.act !== Act.Stun ? 0 : 99;
    for (let k = 0; k < 2; k++) {
      const x = p[k ? FBX : FAX]!;
      const y = Math.min(low, p[k ? FBY : FAY]!);
      this.limb(k ? Pt.KneeB : Pt.KneeA, k ? Pt.FootB : Pt.FootA, hx, hy, x, y, LEG, 1, f);
      // La pointe pique vers le bas quand le pied quitte le sol.
      const tip = clamp(-y * 0.045, 0, 0.9);
      const ex = this.reached(hx, hy, x, y);
      this.world(k ? Pt.ToeB : Pt.ToeA, ex + Math.cos(tip) * 6.5, this.reachedY + Math.sin(tip) * 6.5, f);
    }
    // Le bras s'allonge un rien au moment du coup ; levé, le coude du fond passe dehors et dégage le visage.
    const bone = ARM * (1 + this.stretch * 0.34);
    this.limb(Pt.ElbowA, Pt.HandA, nx, ny + 2, nx + p[MAX]!, ny + 2 + p[MAY]!, bone, -1, f);
    this.limb(Pt.ElbowB, Pt.HandB, nx, ny + 2, nx + p[MBX]!, ny + 2 + p[MBY]!, bone, clamp(-1 - p[MBY]! / 7, -1, 1), f);
    const a = p[TOOL]!;
    this.tool = this.turn >= 0 ? a + this.spin : Math.PI - a + this.spin;
  }

  private reachedY = 0;
  private reached(ox: number, oy: number, x: number, y: number): number {
    const l = Math.sqrt((x - ox) ** 2 + (y - oy) ** 2) || 0.001;
    const k = Math.min(1, (LEG * 2 * 0.995) / l);
    this.reachedY = oy + (y - oy) * k;
    return ox + (x - ox) * k;
  }

  /** Ce qui frappe laisse une surface balayée ; un corps projeté, une bande derrière lui. */
  private trails(f: RenderFighter, flung: boolean): void {
    const hand = f.item || !this.side ? Pt.HandA : Pt.HandB;
    const len = f.item === Item.Epee ? 58 : f.item === Item.Poele ? 50 : f.item === Item.Parapluie ? 47 : f.item === Item.Poulet ? 52 : 0;
    const hx = this.pts[hand * 2]!;
    const hy = this.pts[hand * 2 + 1]!;
    // Téléporté (porte, chapeau) : pas de trait à travers l'écran.
    if (Math.abs(f.x - this.wasX) > 180) this.tipCount = this.bodyCount = 0;
    const now = this.time * 1000;
    while (this.tipCount && now - this.tipT[this.tipFrom]! > TRAIL_MS) this.drop("tip");
    while (this.bodyCount && now - this.bodyT[this.bodyFrom]! > TRAIL_MS * 2.4) this.drop("body");
    if (len && this.phase === 2) {
      // La lame parcourt un grand angle entre deux images : on recompose l'arc.
      const steps = this.tipCount ? 5 : 1;
      let turn = this.tool - this.wasTool;
      turn -= Math.round(turn / TAU) * TAU;
      for (let k = 1; k <= steps; k++) {
        const q = k / steps;
        const a = this.wasTool + turn * q;
        const x = lerp(this.wasHandX, hx, q);
        const y = lerp(this.wasHandY, hy, q);
        if (this.tipCount === TRAIL) this.drop("tip");
        const i = (this.tipFrom + this.tipCount++) % TRAIL;
        this.midX[i] = x + Math.cos(a) * len * 0.35;
        this.midY[i] = y + Math.sin(a) * len * 0.35;
        this.tipX[i] = x + Math.cos(a) * len;
        this.tipY[i] = y + Math.sin(a) * len;
        this.tipT[i] = now;
      }
    }
    this.wasTool = this.tool;
    this.wasHandX = hx;
    this.wasHandY = hy;
    // Un point toutes les dix-huit millièmes de seconde : la même traînée à toute cadence.
    const last = (this.bodyFrom + this.bodyCount - 1) % TRAIL;
    if (flung && (!this.bodyCount || now - this.bodyT[last]! > 18)) {
      if (this.bodyCount === TRAIL) this.drop("body");
      const i = (this.bodyFrom + this.bodyCount++) % TRAIL;
      this.bodyX[i] = f.x;
      this.bodyY[i] = f.y + CORE;
      this.bodyT[i] = now;
    }
  }

  /** L'objet posé en (x, y) passe dans sa main. */
  pick(x: number, y: number): void {
    this.lift = 1;
    this.liftX = x - this.x(Pt.HandA);
    this.liftY = y - this.y(Pt.HandA);
    this.vel[LEAN] = this.vel[LEAN]! + 3;
  }

  private shiver = 0;
  /** Un objet vient de quitter sa main. */
  fling(): void {
    this.throwFor = 0;
    this.vel[LEAN] = this.vel[LEAN]! + 6;
  }

  /** Il encaisse : direction du coup dans le monde, et force (0 à 1). */
  struck(dx: number, dy: number, blow: number): void {
    const l = Math.hypot(dx, dy) || 1;
    this.dentX = dx / l;
    this.dentY = dy / l;
    this.blow = blow;
    this.shiver = 0;
  }

  private drop(which: "tip" | "body"): void {
    if (which === "tip") {
      this.tipFrom = (this.tipFrom + 1) % TRAIL;
      this.tipCount--;
    } else {
      this.bodyFrom = (this.bodyFrom + 1) % TRAIL;
      this.bodyCount--;
    }
  }

  x(p: number): number {
    return this.pts[p * 2]!;
  }

  y(p: number): number {
    return this.pts[p * 2 + 1]!;
  }

  /** Pour les tests : position d'une articulation et sa cible. */
  joint(i: number): { at: number; goal: number } {
    return { at: this.pos[i]!, goal: this.goal[i]! };
  }
}
