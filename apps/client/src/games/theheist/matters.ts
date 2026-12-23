import type { MapId } from "@tripot/shared/theheist";
import type { Sheet } from "../common/matter/kinds.js";

/** Les matières travaillées, lieu par lieu. Un réglage du menu remet celles d'avant : même lumière, mêmes règles, autre peinture. */
const KEY = "tripot.theheist.matieres";
export const fineMatter = {
  get: (): boolean => localStorage.getItem(KEY) !== "avant",
  set: (on: boolean): void => (on ? localStorage.removeItem(KEY) : localStorage.setItem(KEY, "avant")),
};

/** Feuilles de chaque lieu : rien d'autre n'est téléchargé, ni gardé par la carte graphique. */
export const SHEETS_OF: Record<MapId, readonly Sheet[]> = {
  casino: ["noyer", "lambris", "moquette", "marbre", "papier", "feutre", "velours", "cuir", "tissu", "laiton", "lisse"],
  rue: ["noyer", "marbre", "velours", "cuir", "tissu", "laiton", "lisse", "pave", "brique", "enduit", "beton"],
  metro: ["noyer", "cuir", "tissu", "laiton", "lisse", "pave", "beton", "faience"],
};

/** Pour chaque lieu prêt : la boîte où se cherchent les reflets, et d'où on les prend. Repère des règles. */
export const ROOMS: Partial<Record<MapId, { box: [number, number, number, number, number, number]; at: [number, number, number] }>> = {
  casino: { box: [12, 8, 0, 34, 28, 6.4], at: [20.4, 18.4, 2.4] },
  rue: { box: [0, 4, 0, 48, 13, 9], at: [22, 8.6, 2.6] },
  metro: { box: [0.6, 6, 0, 55.4, 25, 8.2], at: [20, 13.4, 3] },
};
