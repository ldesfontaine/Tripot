import * as THREE from "three";
import { DAYS } from "@tripot/shared";

/*
 * Le bloc-calendrier : sept colonnes, cinq semaines. Le mois commence en haut à gauche, dans la
 * marge du titre ; les quatre cases vides de la dernière semaine servent de piste au dé.
 */

export const CELL = { w: 1.66, h: 1.34, gap: 0.1 } as const;
export const TILE = { w: CELL.w - CELL.gap, h: CELL.h - CELL.gap, top: 0.1 } as const;
export const HEAD = 1.78;
/** Milieu du bandeau, au-dessus de la ligne des jours de la semaine. */
const BAND = 0.76;
export const PAD = { w: CELL.w * 7 + 0.5, h: HEAD + CELL.h * 5 + 0.35, top: 0.14 } as const;

const left = -PAD.w / 2 + 0.25;
const top = -PAD.h / 2;

export const SPOTS: readonly THREE.Vector2[] = DAYS.map(({ d }) => {
  if (d === 0) return new THREE.Vector2(left + CELL.w / 2, top + BAND);
  const col = (d - 1) % 7;
  const row = Math.floor((d - 1) / 7);
  return new THREE.Vector2(left + (col + 0.5) * CELL.w, top + HEAD + (row + 0.5) * CELL.h);
});

/** En-tête : titre, puis les quatre pioches. */
export const TITLE = { x: left + CELL.w * 2.62, z: top + BAND, w: CELL.w * 3, h: 1.33 } as const;
export const DECKS = (["courrier", "affaires", "malus", "bonus"] as const).map((deck, k) => ({ deck, at: new THREE.Vector3(left + CELL.w * 4.62 + k * 1.16, PAD.top, top + BAND) }));

const free = (col: number) => left + (col + 0.5) * CELL.w;
const lastRow = top + HEAD + 4.5 * CELL.h;
export const DICE_ZONE = { x: (free(3) + free(5)) / 2 - 0.1, z: lastRow + 0.06, half: 0.3, halfX: 1.6 } as const;
export const JAR = new THREE.Vector3(free(6) + 0.05, PAD.top, lastRow);
