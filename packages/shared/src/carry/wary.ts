import { TICK_MS } from "../net/limits.js";
import type { Snapshot } from "../net/wire.js";
import type { Carriable } from "./types.js";

/** Avance tolérée de l'heure du jeu sur la nôtre (ticks) : elle ne va jamais plus vite. */
const AHEAD = 600;
/** Aucune manche ne dure plus : au-delà, un numéro démesuré ferait refaire à l'écran des millions de pas. */
const LAST_TICK = 1e6;

/**
 * Le contrôle des instantanés d'un porteur, neuf à chaque réseau neuf (manche, passage de main) : le jeu vérifie le contenu, et
 * l'heure ne peut ni bondir ni être démesurée.
 */
export function wary(game: Carriable, seats: number, refused: () => void): (s: Snapshot, now: number) => boolean {
  let from: { tick: number; at: number } | null = null;
  return (s, now) => {
    const top = from ? from.tick + (now - from.at) / TICK_MS + AHEAD : LAST_TICK;
    if (s.tick > Math.min(top, LAST_TICK) || !game.sane?.(s, seats)) {
      refused();
      return false;
    }
    from ??= { tick: s.tick, at: now };
    return true;
  };
}
