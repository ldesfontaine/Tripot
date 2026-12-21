import type { MonoFlopSettings } from "./settings.js";

/** Préréglage « classique » : plateau à usines, règles du jeu de société traditionnel (tests). */
export const CLASSIC = {
  board: "bizarres",
  groupBuilding: true,
  groupDoubleRent: true,
  evenBuilding: true,
  buyWithHouses: false,
  buildOnLanding: false,
} as const satisfies Partial<MonoFlopSettings>;
