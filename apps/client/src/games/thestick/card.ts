import type { ArenaDef } from "@tripot/shared";

/*
 * La carte des touches se tient en haut, sous le chrono. Sur les terrains dont un sol monte jusque-là (les tours), elle couvrirait le
 * sol ou qui s'y tient : l'arène se cadre alors sous elle, pour la manche.
 */

/** Ce qu'un bonhomme debout prend au-dessus du sol (unités du monde). */
const TALL = 90;

export interface CardBox {
  left: number;
  right: number;
  bottom: number;
}

/** Vrai si un sol, avec qui s'y tient, passe sous la carte quand le terrain est cadré par `view` dans une fenêtre `size`. */
export function coversGround(a: ArenaDef, bare: ReadonlySet<number>, view: { x: number; y: number; z: number }, size: { width: number; height: number }, card: CardBox): boolean {
  return a.solids.some((s, k) => {
    if (bare.has(k) || s.drag || s.y <= 0) return false;
    const x = (at: number): number => (at - view.x) * view.z + size.width / 2;
    return x(s.x + s.w) > card.left && x(s.x) < card.right && (s.y - TALL - view.y) * view.z + size.height / 2 < card.bottom;
  });
}
