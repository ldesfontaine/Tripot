/*
 * L'hôte change une règle ou le jeu : le serveur retire les « prêt ». La page dit pourquoi et montre ce qui a changé, sinon on
 * attend la partie en se croyant prêt.
 */

export interface Seen {
  game: string;
  settings: object;
  /** Mon « prêt » tel que le serveur le tient. */
  ready: boolean;
}

/** Les réglages qui diffèrent d'une vue à l'autre ; vide quand le jeu lui-même a changé. */
export function changed(before: Seen, after: Seen): string[] {
  if (before.game !== after.game) return [];
  const [a, b] = [before.settings as Record<string, unknown>, after.settings as Record<string, unknown>];
  return Object.keys(b).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
}

/** Ce qui m'a retiré mon « prêt », ou null s'il ne m'a rien été retiré (ou si c'est moi qui l'ai retiré). */
export function unready(before: Seen | null, after: Seen): { game: boolean; keys: string[] } | null {
  if (!before?.ready || after.ready) return null;
  const game = before.game !== after.game;
  const keys = changed(before, after);
  return game || keys.length ? { game, keys } : null;
}
