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
