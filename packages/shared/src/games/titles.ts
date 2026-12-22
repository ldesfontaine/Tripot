/*
 * Noms affichés des jeux. C'est le seul endroit à modifier pour rebaptiser un jeu : lobby, plateaux,
 * règles, administration, client de playtest et parcours de test les lisent ici. Les identifiants
 * (`monoflop`, `jour-de-paie`, `thestick`) ne changent pas : ils servent aux sauvegardes et au code.
 * Après un changement, relancer `pnpm art` (le nom est imprimé sur le calendrier de l'affiche).
 */
export const GAME_TITLES = {
  monoflop: "MonoFlop",
  "jour-de-paie": "Jour de paie",
  thestick: "TheStick",
  bernards: "Les Bernards",
} as const;
