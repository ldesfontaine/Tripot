import { Act, HEAVY } from "@tripot/shared";

/*
 * Le cadre. Au large, toute l'arène tient à l'écran. Quand tout le monde est groupé, il se rapproche
 * lentement ; dès que quelqu'un file vers un bord, il s'écarte avant lui. Il ne montre jamais rien que le
 * plan large ne montrait déjà. Pur (aucun DOM) : vérifié sur des combats entiers par framing.test.ts.
 */

/** Rapprochement le plus fort. */
export const CLOSEST = 1.36;
/** De l'air autour de chacun : de quoi voir venir un coup, un bord, un appui où se rattraper (px). */
const SIDE = 180;
const ABOVE = 190;
const BELOW = 130;
/** On cadre aussi l'endroit où il sera dans ce temps-là (s). */
const AHEAD = 0.3;
/** Groupés depuis ce temps-là seulement, on se rapproche (ms). */
const PATIENCE = 1200;
/** Vitesse du rapprochement (par seconde), puis du recul : le premier ne se remarque pas, le second devance. */
const CREEP = 0.15;
const RECOIL = 3;

export interface Wide {
  /** Milieu et taille du plan large, dans le monde. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export class Framing {
  x = 0;
  y = 0;
  zoom = 1;
  private left = 0;
  private right = 0;
  private top = 0;
  private bottom = 0;
  private any = false;
  private calmFor = 0;
  private fresh = true;

  /** Nouvelle manche : on repart du plan large. */
  reset(): void {
    this.fresh = true;
    this.zoom = 1;
    this.calmFor = 0;
  }

  begin(): void {
    this.any = false;
    this.left = this.top = 1e6;
    this.right = this.bottom = -1e6;
  }

  /** Quelqu'un, ou quelque chose de dangereux, à garder dans le cadre. */
  keep(x: number, y: number, vx: number, vy: number, air = 1): void {
    this.any = true;
    const nx = x + vx * AHEAD;
    const ny = y + vy * AHEAD;
    this.left = Math.min(this.left, Math.min(x, nx) - SIDE * air);
    this.right = Math.max(this.right, Math.max(x, nx) + SIDE * air);
    this.top = Math.min(this.top, Math.min(y, ny) - ABOVE * air);
    this.bottom = Math.max(this.bottom, Math.max(y, ny) + BELOW * air);
  }

  /** `open` : garder le plan large (événement annoncé, début de manche, réglage du joueur). */
  step(wide: Wide, ms: number, open: boolean): void {
    if (this.fresh) {
      this.fresh = false;
      this.x = wide.x;
      this.y = wide.y;
    }
    const dt = Math.min(0.1, ms / 1000);
    const [l0, r0, t0, b0] = [wide.x - wide.w / 2, wide.x + wide.w / 2, wide.y - wide.h / 2, wide.y + wide.h / 2];
    let want = 1;
    let [cx, cy] = [wide.x, wide.y];
    if (!open && this.any) {
      const [l, r] = [Math.max(l0, this.left), Math.min(r0, this.right)];
      const [t, b] = [Math.max(t0, this.top), Math.min(b0, this.bottom)];
      want = Math.max(1, Math.min(CLOSEST, wide.w / Math.max(1, r - l), wide.h / Math.max(1, b - t)));
      cx = (l + r) / 2;
      cy = (t + b) / 2;
    }
    if (want < this.zoom - 0.004) {
      // S'écarter : tout de suite, et d'autant plus vite qu'il en manque.
      this.calmFor = 0;
      this.zoom += (want - this.zoom) * (1 - Math.exp(-dt * RECOIL));
    } else {
      this.calmFor += ms;
      if (this.calmFor > PATIENCE && want > this.zoom + 0.03) this.zoom = Math.min(want, this.zoom + CREEP * dt);
    }
    // Le milieu suit sans hâte, sauf si quelqu'un approche du bord.
    const [hw, hh] = [wide.w / this.zoom / 2, wide.h / this.zoom / 2];
    const over = this.any && !open ? Math.max(this.x - hw - this.left, this.right - this.x - hw, this.y - hh - this.top, this.bottom - this.y - hh, 0) : 0;
    const k = 1 - Math.exp(-dt * (1.6 + Math.min(9, over / 22)));
    this.x += (cx - this.x) * k;
    this.y += (cy - this.y) * k;
    // Jamais au-delà du plan large.
    this.x = Math.max(l0 + hw, Math.min(r0 - hw, this.x));
    this.y = Math.max(t0 + hh, Math.min(b0 - hh, this.y));
  }
}

interface Moving {
  x: number;
  y: number;
  vx: number;
  vy: number;
}

/** Une image : les combattants debout, puis ce qui vole et peut faire mal. */
export function watch(cam: Framing, fighters: readonly (Moving & { act: number; lives: number })[], things: readonly (Moving & { kind: number })[], wide: Wide, ms: number, open: boolean): void {
  cam.begin();
  for (const f of fighters) if (f.act !== Act.Dead && f.lives > 0) cam.keep(f.x, f.y, f.vx, f.vy);
  // Un projectile, ou un objet lourd lancé : on le voit venir. Une arme posée peut rester hors du cadre.
  for (const o of things) if ((o.kind >= 100 || o.kind >= HEAVY) && Math.abs(o.vx) + Math.abs(o.vy) > 250) cam.keep(o.x, o.y, o.vx * 0.5, o.vy * 0.5, 0.35);
  cam.step(wide, ms, open);
}
