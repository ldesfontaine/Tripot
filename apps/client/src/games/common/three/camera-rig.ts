import * as THREE from "three";

/*
 * Caméra de plateau : une prise de vue = un point visé, une distance, une plongée et un angle.
 * Le rig glisse d'une prise à l'autre avec un ressort amorti (jamais de coupe ni d'à-coup). Le
 * joueur garde la main : molette pour zoomer, glisser pour tourner autour de la table.
 */

export interface Shot {
  target: THREE.Vector3;
  dist: number;
  /** Plongée en radians (π/2 = vue de dessus). */
  pitch: number;
  yaw: number;
  /** Flou de profondeur (0 = tout net). */
  aperture: number;
}

/** Place prise par l'interface sur chaque bord (px) : le plateau se cadre dans le reste. */
export interface Insets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Pas de calcul fixe : la même course à 30 ou à 144 images par seconde. */
const TICK = 1 / 120;

/**
 * Ressort critique vers un but lui-même adouci : départ en douceur, pas de dépassement, arrivée longue.
 */
class Damped {
  v = 0;
  private aim: number;
  constructor(public x: number) {
    this.aim = x;
  }
  step(goal: number, omega: number, dt: number): void {
    this.aim += (goal - this.aim) * (1 - Math.exp(-omega * 2.2 * dt));
    const f = Math.exp(-omega * dt);
    const d = this.x - this.aim;
    const t = (this.v + omega * d) * dt;
    this.v = (this.v - omega * t) * f;
    this.x = this.aim + (d + t) * f;
  }
  snap(x: number): void {
    this.x = this.aim = x;
    this.v = 0;
  }
  /** Arrivé, et plus rien ne le tire. */
  near(goal: number, tolerance: number): boolean {
    return Math.abs(this.v) < tolerance && Math.abs(goal - this.x) < tolerance;
  }
}

const copyShot = (to: Shot, from: Partial<Shot>): void => {
  if (from.target) to.target.copy(from.target);
  to.dist = from.dist ?? to.dist;
  to.pitch = from.pitch ?? to.pitch;
  to.yaw = from.yaw ?? to.yaw;
  to.aperture = from.aperture ?? to.aperture;
};

export class CameraRig {
  private readonly s: Record<"x" | "y" | "z" | "dist" | "pitch" | "yaw" | "aperture", Damped>;
  private readonly home: Shot;
  private readonly goal: Shot;
  /** Vrai quand la caméra s'est approchée d'une action. */
  private away = false;
  /** Décalage de l'image (px) : centre le plateau, ou le sujet d'un gros plan, dans la place libre. */
  private readonly pan = { x: new Damped(0), y: new Damped(0) };
  private panHome = { x: 0, y: 0 };
  private panClose = { x: 0, y: 0 };
  /** Taille de l'image, connue une fois la vue d'ensemble cadrée. */
  private size: { w: number; h: number } | null = null;
  private zoom = 1;
  private readonly orbit = { yaw: 0, pitch: 0 };
  private readonly look = new THREE.Vector3();
  /** Raideur du mouvement (plus grand = plus vif). */
  private stiffness = 2.4;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    home: Shot,
  ) {
    this.home = { ...home, target: home.target.clone() };
    this.goal = { ...home, target: home.target.clone() };
    this.s = {
      x: new Damped(home.target.x),
      y: new Damped(home.target.y),
      z: new Damped(home.target.z),
      dist: new Damped(home.dist * 1.35),
      pitch: new Damped(home.pitch * 0.72),
      yaw: new Damped(home.yaw - 0.5),
      aperture: new Damped(home.aperture),
    };
  }

  /** Vue d'ensemble (change avec la taille de la fenêtre). */
  private setHome(shot: Omit<Shot, "dist">, dist: number): void {
    copyShot(this.home, shot);
    this.home.dist = dist;
    if (!this.away) copyShot(this.goal, this.home);
  }

  shoot(shot: Partial<Shot> & { target: THREE.Vector3 }, stiffness = 2.4): void {
    copyShot(this.goal, this.home);
    copyShot(this.goal, shot);
    this.away = true;
    this.stiffness = stiffness;
  }

  /** Déplace le point visé sans changer de prise de vue. */
  aim(x: number, y: number, z: number): void {
    if (this.away) this.goal.target.set(x, y, z);
  }

  rest(stiffness = 1.7): void {
    if (!this.away) return;
    copyShot(this.goal, this.home);
    this.away = false;
    this.stiffness = stiffness;
  }

  private get panGoal(): { x: number; y: number } {
    return this.away ? this.panClose : this.panHome;
  }

  snap(): void {
    this.pan.x.snap(this.panGoal.x);
    this.pan.y.snap(this.panGoal.y);
    const { target, dist, yaw, aperture } = this.goal;
    const { s } = this;
    s.x.snap(target.x);
    s.y.snap(target.y);
    s.z.snap(target.z);
    s.dist.snap(dist * this.zoom);
    s.pitch.snap(this.pitchGoal);
    s.yaw.snap(yaw + this.orbit.yaw);
    s.aperture.snap(aperture);
  }

  private get pitchGoal(): number {
    return Math.min(1.5, Math.max(0.3, this.goal.pitch + this.orbit.pitch));
  }

  wheel(dir: number): void {
    this.zoom = Math.max(0.5, Math.min(1.25, this.zoom + dir * 0.06));
  }

  drag(dx: number, dy: number): void {
    this.orbit.yaw = Math.max(-0.9, Math.min(0.9, this.orbit.yaw - dx * 0.005));
    this.orbit.pitch = Math.max(-0.55, Math.min(0.45, this.orbit.pitch + dy * 0.004));
  }

  /** Revient à l'angle d'origine (double clic). */
  recenter(): void {
    this.zoom = 1;
    this.orbit.yaw = this.orbit.pitch = 0;
  }

  /** La caméra est venue plus près que la vue d'ensemble : le plateau passe sous la colonne des joueurs. */
  get near(): boolean {
    return (this.away ? this.goal.dist : this.home.dist) * this.zoom < this.home.dist * 0.92;
  }

  get focusDistance(): number {
    return this.s.dist.x;
  }

  get aperture(): number {
    return this.s.aperture.x;
  }

  /** `sway` : léger balancement ajouté par-dessus ; il ne compte pas comme un mouvement à finir. */
  update(dt: number, sway = 0): void {
    const { s, goal: g } = this;
    const w = this.stiffness * 1.25;
    const yaw = g.yaw + this.orbit.yaw;
    const pan = this.panGoal;
    const n = Math.max(1, Math.round(dt / TICK));
    const h = dt / n;
    for (let k = 0; k < n; k++) {
      s.x.step(g.target.x, w, h);
      s.y.step(g.target.y, w, h);
      s.z.step(g.target.z, w, h);
      s.dist.step(g.dist * this.zoom, w * 0.9, h);
      s.pitch.step(this.pitchGoal, w * 0.9, h);
      s.yaw.step(yaw, w * 0.8, h);
      s.aperture.step(g.aperture, w, h);
      this.pan.x.step(pan.x, 3.6, h);
      this.pan.y.step(pan.y, 3.6, h);
    }
    if (this.size) this.camera.setViewOffset(this.size.w, this.size.h, this.pan.x.x, this.pan.y.x, this.size.w, this.size.h);
    this.place(this.camera, s.dist.x, s.pitch.x, s.yaw.x + sway, this.look.set(s.x.x, s.y.x, s.z.x));
  }

  private place(cam: THREE.PerspectiveCamera, dist: number, pitch: number, yaw: number, t: THREE.Vector3): void {
    const flat = Math.cos(pitch) * dist;
    cam.position.set(t.x + Math.sin(yaw) * flat, t.y + Math.sin(pitch) * dist, t.z + Math.cos(yaw) * flat);
    cam.lookAt(t);
  }

  /** La caméra est-elle (presque) arrivée ? Sert à arrêter le rendu d'une scène immobile. */
  get settled(): boolean {
    const { s, goal: g } = this;
    const pan = this.panGoal;
    return (
      s.x.near(g.target.x, 0.012) && s.y.near(g.target.y, 0.012) && s.z.near(g.target.z, 0.012) && s.dist.near(g.dist * this.zoom, 0.02) &&
      s.pitch.near(this.pitchGoal, 0.004) && s.yaw.near(g.yaw + this.orbit.yaw, 0.003) && this.pan.x.near(pan.x, 0.6) && this.pan.y.near(pan.y, 0.6)
    );
  }

  /** À quelle vitesse l'image glisse à l'écran, au plus (px/s), en comptant ce qui est à `reach` du point visé. */
  glide(reach = 8): number {
    if (!this.size) return Infinity;
    const { s } = this;
    const unit = this.size.h / (2 * s.dist.x * Math.tan((this.camera.fov * Math.PI) / 360));
    const moved = Math.hypot(s.x.v, s.y.v, s.z.v) + (Math.abs(s.yaw.v) + Math.abs(s.pitch.v)) * reach;
    return moved * unit + ((Math.abs(s.dist.v) / s.dist.x) * Math.max(this.size.w, this.size.h)) / 2 + Math.hypot(this.pan.x.v, this.pan.y.v);
  }

  /**
   * Cadre la vue d'ensemble : la plus petite distance où tous les points tiennent dans la place libre,
   * et le décalage d'image qui les y centre. `resized` : la fenêtre a changé, on y va sans glisser.
   */
  frame(points: THREE.Vector3[], shot: Omit<Shot, "dist">, w: number, h: number, inset: Insets, resized: boolean): void {
    this.size = { w, h };
    const cam = this.camera.clone();
    cam.clearViewOffset();
    // Un filet d'air autour du plateau.
    const free = { w: (2 * (w - inset.left - inset.right) * 0.985) / w, h: (2 * (h - inset.top - inset.bottom) * 0.985) / h };
    const box = new THREE.Box2();
    const v = new THREE.Vector3();
    const measure = (dist: number): THREE.Box2 => {
      this.place(cam, dist, shot.pitch, shot.yaw, shot.target);
      cam.updateMatrixWorld();
      box.makeEmpty();
      for (const p of points) {
        v.copy(p).project(cam);
        box.expandByPoint(new THREE.Vector2(v.x, v.y));
      }
      return box;
    };
    let lo = 4;
    let hi = 80;
    for (let k = 0; k < 18; k++) {
      const mid = (lo + hi) / 2;
      const b = measure(mid);
      if (b.max.x - b.min.x <= free.w && b.max.y - b.min.y <= free.h) hi = mid;
      else lo = mid;
    }
    const c = measure(hi).getCenter(new THREE.Vector2());
    this.panClose = { x: (inset.right - inset.left) / 2, y: (inset.bottom - inset.top) / 2 };
    this.panHome = { x: this.panClose.x + (c.x * w) / 2, y: this.panClose.y - (c.y * h) / 2 };
    this.setHome(shot, hi);
    if (!resized) return;
    this.pan.x.snap(this.panGoal.x);
    this.pan.y.snap(this.panGoal.y);
  }
}
