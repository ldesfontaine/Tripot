/*
 * « Réduire les animations » : le choix du joueur, sinon celui de son système. À part, et sans rien demander au chargement : le décor le lit aussi, et ses
 * essais tournent hors du navigateur.
 */
const KEY = "tripot.animations";
const system = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : { matches: false };
const stored = (): string | null => (typeof localStorage === "undefined" ? null : localStorage.getItem(KEY));
let now: boolean | null = null;

/** Pas de caméra qui bouge, pas de vol ni de rebond : on montre le résultat. */
export const gentle = (): boolean => now ?? system.matches;
/** null : comme le système. */
export function setGentle(on: boolean | null): void {
  now = on;
  if (on === null) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, on ? "oui" : "non");
}
if (stored() !== null) now = stored() === "oui";

/** La même chose, pour qui la lit à chaque image. */
export const CALM = { get matches(): boolean { return gentle(); } };
