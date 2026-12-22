import { ARENAS } from "./arenas.js";

/**
 * Terrain d'essai, pour les tests seulement : un grand sol, deux cheminées, trois planches. Il ne bouge
 * jamais, alors que les vrais lieux se redessinent. Pas exporté par le paquet, absent du jeu.
 */
ARENAS.banc = {
  id: "banc",
  name: "Banc d'essai",
  hint: "",
  solids: [
    { x: 260, y: 690, w: 1080, h: 70 }, { x: 520, y: 610, w: 46, h: 80 }, { x: 1080, y: 630, w: 60, h: 60 },
    { x: 400, y: 500, w: 290, h: 14, thin: true }, { x: 910, y: 500, w: 290, h: 14, thin: true }, { x: 660, y: 340, w: 280, h: 14, thin: true },
  ],
  spawns: [{ x: 420, y: 690 }, { x: 1180, y: 690 }, { x: 800, y: 340 }, { x: 800, y: 690 }],
  itemSpawns: [{ x: 800, y: 300 }, { x: 800, y: 620 }],
};
