/*
 * Mon corps, collé à la caméra par un mur ou une palissade, boucherait la vue : il s'efface. Entier ou absent, jamais entre les deux plus d'un instant :
 * à moitié effacé, il ressemble à un défaut. Pour moi seulement ; les autres me voient toujours, et je vois toujours les autres (place.ts).
 */

/** Recul de la caméra (m) sous lequel il disparaît, et au-delà duquel il revient : entre les deux, il reste comme il est. */
export const GONE = 0.85;
export const BACK = 1.05;
/** Le passage de l'un à l'autre (s). */
const FADE = 0.14;
/** Sous cette part, il ne resterait que des points épars : plus rien. */
const DUST = 0.12;

export class Veil {
  /** 1 : entier, 0 : effacé. */
  level = 1;
  private to = 1;

  step(dist: number, sec: number): number {
    if (dist < GONE) this.to = 0;
    else if (dist > BACK) this.to = 1;
    this.level = Math.max(0, Math.min(1, this.level + Math.sign(this.to - this.level) * (sec / FADE)));
    if (Math.abs(this.to - this.level) < sec / FADE / 2) this.level = this.to;
    return Math.max(0, (this.level - DUST) / (1 - DUST));
  }
  reset(): number {
    return (this.level = this.to = 1);
  }
}
