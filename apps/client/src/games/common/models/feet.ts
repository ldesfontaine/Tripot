import type { Animator } from "./figures.js";

/*
 * Des pieds qui tiennent au sol. Un pied qui se pose reste où il est tant qu'il porte, quoi que mêle le geste : départ, arrêt, changement de sens. La
 * jambe se plie pour l'atteindre. En l'air, il revient sans à-coup sur le geste. À l'arrêt, un petit pas le ramène sous le corps.
 * Tout se compte dans le lieu ; rien ne s'alloue d'une image à l'autre.
 */
/** Hauteur de la boule du pied où il porte, et où il ne porte plus (m). */
const DOWN = 0.03;
const UP = 0.055;
/** Au-delà de cet écart avec le geste (m), la jambe tirerait trop : il lâche. */
const FAR = 0.34;
/** En l'air, temps pour rejoindre le geste (s). */
const BACK = 0.06;
/** À l'arrêt : écart qui demande un pas (m), sa durée (s) et sa hauteur (m). */
const NEAT = 0.045;
const STEP = 0.2;
const LIFT = 0.045;
const STILL = 0.25;

interface Foot {
  limb: "pied_g" | "pied_d";
  /** Posé en ce point du lieu. */
  held: boolean;
  x: number;
  y: number;
  /** Écart montré avec le geste, dans le lieu. */
  ox: number;
  oy: number;
  /** Petit pas en cours : reste, de 1 à 0. */
  step: number;
}
const foot = (limb: Foot["limb"]): Foot => ({ limb, held: false, x: 0, y: 0, ox: 0, oy: 0, step: 0 });
const p = { x: 0, y: 0, z: 0 };

export class Feet {
  private readonly both = [foot("pied_g"), foot("pied_d")] as const;

  /** En l'air, à terre, ou revenu ailleurs : plus rien ne tient. */
  free(): void {
    for (const f of this.both) (f.held = false), (f.ox = f.oy = f.step = 0);
  }

  /** Après `a.update` : corrige les deux jambes de la pose. `yaw` : direction des hanches ; `speed` : vitesse montrée (m/s). */
  hold(a: Animator, atX: number, atY: number, yaw: number, speed: number, dt: number): void {
    const [c, s] = [Math.cos(yaw), Math.sin(yaw)];
    const fade = Math.exp(-dt / BACK);
    const [l, r] = this.both;
    for (const f of this.both) {
      a.ball(f.limb, p);
      // Du personnage (x à sa gauche, z devant) au lieu.
      const x = atX + p.z * c - p.x * s;
      const y = atY + p.z * s + p.x * c;
      let rise = 0;
      if (f.step > 0) {
        f.step = Math.max(0, f.step - dt / STEP);
        const k = f.step * f.step * (3 - 2 * f.step);
        rise = LIFT * Math.sin(Math.PI * f.step);
        (f.ox = (f.x - x) * k), (f.oy = (f.y - y) * k);
        if (f.step === 0 || speed > 0.8) (f.step = 0), (f.held = speed <= 0.8), (f.x = x + f.ox), (f.y = y + f.oy);
      } else if (f.held) {
        (f.ox = f.x - x), (f.oy = f.y - y);
        const off = Math.hypot(f.ox, f.oy);
        if (p.y > UP || off > FAR) f.held = false;
        // Un pied à la fois : l'autre porte.
        else if (speed < STILL && off > NEAT && (f === l ? r : l).step === 0) f.step = 1;
      } else {
        (f.ox *= fade), (f.oy *= fade);
        if (p.y < DOWN) (f.held = true), (f.x = x + f.ox), (f.y = y + f.oy);
      }
      if (Math.abs(f.ox) + Math.abs(f.oy) < 0.002 && !rise) continue;
      a.pin(f.limb, p.x - f.ox * s + f.oy * c, p.y + rise, p.z + f.ox * c + f.oy * s);
    }
  }
}
