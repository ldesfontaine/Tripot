import { z } from "zod";
import type { GamePlayer } from "../games/types.js";

/* Briques des schémas qui relisent une partie de plateau venue d'un joueur (voir games/<jeu>/carry.ts). */

export const int = (min: number, max: number) => z.number().int().min(min).max(max);
/** De l'argent : jamais négatif, jamais démesuré. */
export const cash = int(0, 1e8);
export const delta = int(-1e8, 1e8);
/** Un mot du jeu : une ligne, sans caractère de contrôle. Il s'affiche en texte simple, comme un message du chat. */
export const words = (max = 240) => z.string().max(max).regex(/^[^\p{C}\n]*$/u);

/** Un schéma par table : les joueurs y sont nommés, eux seuls peuvent apparaître. */
export function perTable<T>(make: (who: z.ZodType<string>, seats: number) => T): (seats: readonly GamePlayer[]) => T {
  const kept = new Map<string, T>();
  return (seats) => {
    const key = seats.map((p) => p.id).join();
    let shape = kept.get(key);
    if (!shape) {
      if (kept.size > 20) kept.clear();
      kept.set(key, (shape = make(z.enum(seats.map((p) => p.id) as [string, ...string[]]), seats.length)));
    }
    return shape;
  };
}

/** Une valeur par joueur, ou par quelques-uns. */
export const byPlayer = <T extends z.ZodType>(who: z.ZodType<string>, value: T) =>
  z.record(z.string().max(64), value).refine((r) => Object.keys(r).length <= 12 && Object.keys(r).every((id) => who.safeParse(id).success));

export const unique = (list: readonly unknown[]): boolean => new Set(list).size === list.length;
/** Tous les joueurs, une fois chacun, dans un ordre à lui : l'ordre de jeu est tiré au sort. */
export const everyone = (ids: readonly string[], seats: readonly GamePlayer[]): boolean => ids.length === seats.length && unique(ids) && seats.every((p) => ids.includes(p.id));
/** Pseudo et couleur viennent de la salle, jamais de la copie. */
export const named = <P extends { id: string }>(p: P, seats: readonly GamePlayer[]): P => {
  const { name, color } = seats.find((s) => s.id === p.id)!;
  return { ...p, name, color };
};
