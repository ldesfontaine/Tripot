import * as THREE from "three";
import type { LightField, LightState, Torch } from "@tripot/shared/theheist";
import type { Light, Viewpoint } from "./lighting.js";

/*
 * L'œil : il s'habitue à la pénombre, plisse devant une torche. Il ne change que l'image du lieu. Un joueur caché n'est
 * pas dessiné, et son fondu ne dépend pas de la luminosité : pousser le réglage ne montre personne.
 */

/** Réglage de luminosité : bornes, et pas. */
export const BRIGHT = { min: 0.7, max: 1.6, step: 0.1, base: 1 } as const;
const KEY = "tripot.theheist.luminosite";
export const brightness = {
  get(): number {
    const v = Number(localStorage.getItem(KEY) ?? BRIGHT.base);
    return Number.isFinite(v) ? Math.max(BRIGHT.min, Math.min(BRIGHT.max, v)) : BRIGHT.base;
  },
  set(v: number): void {
    localStorage.setItem(KEY, String(Math.max(BRIGHT.min, Math.min(BRIGHT.max, v))));
    now = brightness.get();
  },
};
let now: number | null = null;

/** Temps pour s'habituer (s) : vite à la lumière, lentement à l'ombre. */
const BRIGHTER = 0.35;
const DARKER = 1.1;
const AROUND = [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]] as const;

export class Eye {
  /** Exposition de l'image, et force de la pénombre. */
  exposure = 1;
  dusk = 1;
  /** Éblouissement, de 0 à 1. */
  dazzle = 0;
  private seen = -1;
  private readonly to = new THREE.Vector3();

  constructor(private readonly field: LightField) {}

  /** Nouveau lieu : l'œil y est déjà fait. */
  reset(): void {
    this.seen = -1;
  }

  frame(s: LightState, me: Viewpoint, camera: THREE.Camera, torches: readonly (Torch | null)[], glare: THREE.Vector4[], sec: number, lens: readonly THREE.Vector3[], crowd: Light["crowd"]): void {
    let e = 0;
    for (const [x, y] of AROUND) e += Math.min(1, this.field.at(me.x + x, me.y + y, me.z + 1.2, s)) / AROUND.length;
    this.seen = this.seen < 0 ? e : this.seen + (e - this.seen) * (1 - Math.exp(-sec / (e > this.seen ? BRIGHTER : DARKER)));

    let worst = 0;
    const c = camera.position;
    for (let i = 0; i < torches.length; i++) {
      const g = glare[i]!;
      const t = torches[i];
      let k = 0;
      let d = 1;
      if (t) {
        this.to.set(c.x - t.x, -c.z - t.y, c.y - t.z);
        d = Math.max(0.3, this.to.length());
        this.to.divideScalar(d);
        const cp = Math.cos(t.pitch);
        const facing = this.to.x * Math.cos(t.yaw) * cp + this.to.y * Math.sin(t.yaw) * cp + this.to.z * Math.sin(t.pitch);
        // Dans le cône, plein éclat ; à côté, la lentille se voit encore un peu, de face seulement.
        const inside = Math.max(0, Math.min(1, (facing - t.cos + 0.06) / (1.06 - t.cos)));
        k = facing > 0 ? 0.12 * facing + 0.88 * inside * inside * Math.max(0, 1 - d / (t.range * 1.5)) : 0;
        if (k > 0 && this.field.shadowed(t.x, t.y, t.z, c.x, -c.z, c.y)) k = 0;
        if (k > 0 && crowd.some((b) => hides(b, c, lens[i]!))) k = 0;
      }
      g.x += (k - g.x) * (1 - Math.exp(-sec / 0.06));
      g.y = 0.5 + d * (0.05 + 0.42 * g.x);
      g.z = (g.y * g.y) / (0.35 + 0.02 * d * d);
      worst = Math.max(worst, g.x);
    }
    this.dazzle = worst;
    now ??= brightness.get();
    // Bornes serrées : l'œil aide, il ne transforme pas la nuit en jour.
    this.exposure = (1.22 - 0.3 * Math.min(1, this.seen * 1.4)) * (1 - 0.35 * worst) * now ** 0.45;
    this.dusk = now * (1 - 0.3 * worst);
  }
}

/** Ce corps est-il entre l'œil et la lentille ? Un cylindre, sauf tout près de la lentille : elle dépasse de celui qui la porte. */
export function hides(b: Light["crowd"][number], eye: THREE.Vector3, lens: THREE.Vector3): boolean {
  const [dx, dy, dz] = [eye.x - lens.x, -eye.z + lens.z, eye.y - lens.y];
  const [px, py] = [b.x - lens.x, b.y + lens.z];
  const l = dx * dx + dy * dy;
  if (l < 0.01) return false;
  const t = (px * dx + py * dy) / l;
  if (t <= 0 || t >= 1 || t * Math.sqrt(l) < 0.05) return false;
  const z = lens.y + dz * t;
  return z > b.z && z < b.z + b.h && Math.hypot(px - dx * t, py - dy * t) < b.r;
}
