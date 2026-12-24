import { St, type ActorPose } from "@tripot/shared/theheist";
import type { Animator } from "../common/models/figures.js";

/*
 * Comment un personnage porte son mouvement : où vont ses pieds, de combien il se penche, quand il pivote. Tout vient de sa place d'une image à
 * l'autre : les jambes suivent ce qu'on voit, pas ce que les règles ont calculé. Rien ne s'alloue ici.
 */
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number): number => (v < a ? a : v > b ? b : v);

/** À l'arrêt, le buste tourne seul jusque-là (rad) ; au-delà, les pieds suivent. */
const HOLD = 0.85;
/** Vitesse lue sur ce temps (s) ; pivot du corps en marche. */
const READ = 0.035;
const TURN = 0.05;

export type Seen = Pick<ActorPose, "x" | "y" | "z" | "face" | "team" | "st" | "air"> & { local?: boolean };

export class Stance {
  /** Direction des hanches, et inclinaison du corps (rad) : vers l'avant, vers la gauche. */
  yaw = 0;
  pitch = 0;
  roll = 0;
  /** Vitesse montrée, dans le repère du corps : devant, à gauche (m/s). */
  forward = 0;
  side = 0;
  speed = 0;
  private x = 0;
  private y = 0;
  private vx = 0;
  private vy = 0;
  private ax = 0;
  private ay = 0;
  /** Pivot en cours sur place : reste (s). */
  private pivot = 0;
  private fresh = true;

  /** Perdu de vue ou revenu ailleurs : rien à suivre depuis l'ancienne place. */
  cut(): void {
    this.fresh = true;
  }

  /** `calm` : « réduire les animations », le corps reste droit. */
  step(p: Seen, dt: number, calm = false): void {
    if (this.fresh || dt <= 0 || Math.hypot(p.x - this.x, p.y - this.y) > 1.2) {
      if (dt <= 0 && !this.fresh) return;
      this.fresh = false;
      this.yaw = p.face;
      this.vx = this.vy = this.ax = this.ay = this.pitch = this.roll = this.forward = this.side = this.speed = this.pivot = 0;
      (this.x = p.x), (this.y = p.y);
      return;
    }
    const k = 1 - Math.exp(-dt / READ);
    const [ox, oy] = [this.vx, this.vy];
    this.vx += ((p.x - this.x) / dt - this.vx) * k;
    this.vy += ((p.y - this.y) / dt - this.vy) * k;
    (this.x = p.x), (this.y = p.y);
    this.speed = Math.hypot(this.vx, this.vy);
    const off = wrap(p.face - this.yaw);
    if (this.speed > 0.4 || p.air || p.st !== St.Free) {
      // En mouvement, tout le corps suit, sans à-coup.
      this.yaw = wrap(this.yaw + off * (1 - Math.exp(-dt / TURN)));
      this.pivot = 0;
    } else if (this.pivot > 0 || Math.abs(off) > HOLD) {
      // Sur place : un pas de côté ramène les pieds sous le buste.
      if (this.pivot <= 0) this.pivot = 0.3;
      this.yaw = wrap(this.yaw + off * (1 - Math.exp(-dt / 0.09)));
      this.pivot = Math.max(Math.abs(off) > 0.2 ? 0.02 : 0, this.pivot - dt);
    }
    const [c, s] = [Math.cos(this.yaw), Math.sin(this.yaw)];
    this.forward = this.vx * c + this.vy * s;
    this.side = this.vy * c - this.vx * s;
    // Le corps se penche vers ce qui l'accélère : départ, freinage, virage.
    const q = 1 - Math.exp(-dt / 0.07);
    this.ax += ((this.vx - ox) / dt - this.ax) * q;
    this.ay += ((this.vy - oy) / dt - this.ay) * q;
    const lean = calm || p.air || p.st !== St.Free ? 0 : 0.0062;
    const g = 1 - Math.exp(-dt / 0.06);
    this.pitch += (clamp((this.ax * c + this.ay * s) * lean, -0.13, 0.16) - this.pitch) * g;
    this.roll += (clamp((this.ay * c - this.ax * s) * lean, -0.17, 0.17) - this.roll) * g;
  }

  /** Buste par rapport aux hanches (rad, à gauche). */
  twist(p: Seen): number {
    return p.st === St.Free && !p.air ? clamp(wrap(p.face - this.yaw), -1.1, 1.1) : 0;
  }
  /** Avance l'animateur d'une image. Pendant un pivot sur place, les pieds font un petit pas. */
  drive(a: Animator, p: Seen & { duck: boolean }, dt: number): void {
    a.twist = this.twist(p);
    const step = this.pivot > 0 ? 0.35 : 0;
    a.update(dt, this.forward, p.duck, this.side + (step ? step * Math.sign(wrap(p.face - this.yaw) || 1) : 0));
  }
}
