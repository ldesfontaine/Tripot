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

/** Ressort critique : suit `goal` sans dépassement, quel que soit le pas de temps. */
class Damped {
  v = 0;
  constructor(public x: number) {}
  step(goal: number, omega: number, dt: number): void {
    const f = Math.exp(-omega * dt);
    const d = this.x - goal;
    const t = (this.v + omega * d) * dt;
    this.v = (this.v - omega * t) * f;
    this.x = goal + (d + t) * f;
  }
}

export class CameraRig {
  private readonly s: Record<"x" | "y" | "z" | "dist" | "pitch" | "yaw" | "aperture", Damped>;
  private goal: Shot;
  /** Décalage de l'image (px) : centre le plateau, ou le sujet d'un gros plan, dans la place libre. */
  private readonly pan = { x: new Damped(0), y: new Damped(0) };
  private panHome = { x: 0, y: 0 };
  private panClose = { x: 0, y: 0 };
  /** Taille de l'image, connue une fois la vue d'ensemble cadrée. */
  private size: { w: number; h: number } | null = null;
  private zoom = 1;
  private orbit = { yaw: 0, pitch: 0 };
  /** Raideur du mouvement (plus grand = plus vif). */
  stiffness = 2.4;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    private home: Shot,
  ) {
    this.goal = home;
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
  private setHome(home: Shot): void {
    const wasHome = this.goal === this.home;
    this.home = home;
    if (wasHome) this.goal = home;
  }

  shoot(shot: Partial<Shot> & { target: THREE.Vector3 }, stiffness = 2.4): void {
    this.goal = { ...this.home, ...shot };
    this.stiffness = stiffness;
  }

  rest(stiffness = 1.7): void {
    this.goal = this.home;
    this.stiffness = stiffness;
  }

  private get panGoal(): { x: number; y: number } {
    return this.goal === this.home ? this.panHome : this.panClose;
  }

  snap(): void {
    for (const k of ["x", "y"] as const) Object.assign(this.pan[k], { x: this.panGoal[k], v: 0 });
    const g = this.goal;
    const to = { x: g.target.x, y: g.target.y, z: g.target.z, dist: g.dist, pitch: g.pitch, yaw: g.yaw, aperture: g.aperture };
    for (const k of Object.keys(to) as (keyof typeof to)[]) {
      this.s[k].x = to[k];
      this.s[k].v = 0;
    }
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
    this.orbit = { yaw: 0, pitch: 0 };
  }

  get focusDistance(): number {
    return this.s.dist.x;
  }

  get aperture(): number {
    return this.s.aperture.x;
  }

  update(dt: number, now: number): void {
    const g = this.goal;
    const w = this.stiffness;
    const breathe = Math.sin(now / 5200) * 0.012;
    this.s.x.step(g.target.x, w, dt);
    this.s.y.step(g.target.y, w, dt);
    this.s.z.step(g.target.z, w, dt);
    this.s.dist.step(g.dist * this.zoom, w * 0.9, dt);
    this.s.pitch.step(Math.min(1.5, Math.max(0.3, g.pitch + this.orbit.pitch)), w * 0.9, dt);
    this.s.yaw.step(g.yaw + this.orbit.yaw + breathe, w * 0.8, dt);
    this.s.aperture.step(g.aperture, w, dt);
    this.pan.x.step(this.panGoal.x, 3, dt);
    this.pan.y.step(this.panGoal.y, 3, dt);
    if (this.size) this.camera.setViewOffset(this.size.w, this.size.h, this.pan.x.x, this.pan.y.x, this.size.w, this.size.h);
    this.place(this.camera, this.s.dist.x, this.s.pitch.x, this.s.yaw.x, new THREE.Vector3(this.s.x.x, this.s.y.x, this.s.z.x));
  }

  private place(cam: THREE.PerspectiveCamera, dist: number, pitch: number, yaw: number, t: THREE.Vector3): void {
    const flat = Math.cos(pitch) * dist;
    cam.position.set(t.x + Math.sin(yaw) * flat, t.y + Math.sin(pitch) * dist, t.z + Math.cos(yaw) * flat);
    cam.lookAt(t);
  }

  /** La caméra est-elle (presque) arrivée ? Sert à ralentir le rendu d'une scène immobile. */
  get settled(): boolean {
    return Object.values(this.s).every((d) => Math.abs(d.v) < 0.02) && Math.abs(this.pan.x.v) + Math.abs(this.pan.y.v) < 1;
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
    this.setHome({ ...shot, dist: hi });
    if (resized) for (const k of ["x", "y"] as const) Object.assign(this.pan[k], { x: this.panGoal[k], v: 0 });
  }
}
