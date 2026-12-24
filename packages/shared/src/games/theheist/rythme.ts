/*
 * Le rythme d'une manche : tout ce qui fait qu'elle dure, et que la patience paie autant que la course. Changer un chiffre ici suffit, le reste du jeu
 * les lit. Chaque règle se coupe seule, avec la valeur dite « avant », et l'on retrouve alors le jeu d'avant sur ce point.
 * Pourquoi ces valeurs, et quoi changer après une partie : docs/etudes/rythme-heist.md, chapitres 3 et 9, et departs-heist.md.
 */
export const RYTHME = {
  // --- 1. Une montre à la place des vies ---
  /** Durée d'une manche (s), proposée à la salle. Avant : 180. */
  duree: 600,
  /** Avant que ça commence : choisir sa classe, lire le plan (s). Avant : 9. */
  preparation: 12,
  /** Ce qu'un voleur assommé retire à la montre (s), selon le nombre de voleurs : un, deux, trois, quatre. Tout le monde revient. Avant : null, et les vies reviennent. */
  chute: [40, 28, 22, 18] as readonly number[] | null,
  /** Attente d'un voleur assommé (s), avant de revenir dehors, au pied du mur. Avant : null, de 3 à 9 s selon l'effectif et le lieu. */
  retourVoleur: 8 as number | null,

  // --- 2. Trois pièces, une seule bonne ---
  /** Pièces où l'objet peut être, celles que les voleurs voient sur leur plan ; quatre au plus. */
  pieces: 3,
  /** Combien contiennent vraiment un objet, en petite et en grande zone. En sortir un seul suffit toujours. */
  objets: { petite: 1, grande: 1 },
  /** D'où un voleur voit ce qu'il y a dans une vitrine, sans mur entre les deux (m). Avant, il ne sait pas, et le serveur ne lui dit rien. */
  voir: 12,
  /** Avance d'un vigile à la bonne vitrine sur le voleur le plus rapide qui aurait deviné juste (s) : de tant à tant. Le jeu choisit d'où il part pour y tenir. */
  avance: [6, 10] as readonly [number, number],

  // --- 3. Une minute pour disparaître ---
  /** Entre le premier vol et le moment où les sorties se forcent (s). Avant : 0. */
  disparaitre: 60,

  // --- 4. Les serrures ---
  /** Forcer une vitrine ou une sortie, seul (s) ; à deux, moitié moins. */
  forcer: 4,
  /**
   * Un vigile qui garde une serrure la déverrouille avec son badge. `portee` : s'il l'a sous les yeux, à combien de secondes de course au plus ; autant qu'il en
   * faut pour la forcer, plus loin il n'arriverait pas à temps. `voyant` : le temps d'en allumer un. `oubli` : d'en éteindre un quand il est parti. `max` :
   * combien au plus sur trois. Tout en secondes. Pour s'en passer : null. Mesuré par scripts/theheist/badge.ts.
   */
  badge: { portee: 4, voyant: 10, oubli: 6, max: 2 } as { portee: number; voyant: number; oubli: number; max: number } | null,

  // --- 5. Doucement, on n'existe pas ---
  /** Au pas ou immobile, l'objet volé se tait et ne brille plus. Avant : false. */
  silence: true,
  /** D'où un vigile devine un voleur sans lumière (m). Avant : 2,6 partout. */
  frole: { immobile: 1.3, pas: 2.6, course: 7 },
  /** D'où s'entend un voleur qui court (m). Avant : 13. */
  course: 18,

  // --- 6. Dans le dos ---
  /** Ce que vaut un coup reçu dans le dos, ou sonné, pour les deux camps. De face, il porte plein. Avant : 1. */
  dos: 1.5,
  /** Attente d'un vigile assommé (s). Avant : null, de 3 à 15 s selon l'effectif et le lieu. */
  retourVigile: 4 as number | null,

  // --- 7. La taille suit le nombre ---
  /** La petite zone jusqu'à ce nombre de joueurs, tout le lieu ensuite. Avant : 5. */
  petite: 3,
};

/** Ce lieu se joue-t-il en petite zone ? */
export const smallFor = (players: number): boolean => players <= RYTHME.petite;
/** Combien de vrais objets sont en jeu. */
export const prizesFor = (small: boolean): number => (small ? RYTHME.objets.petite : RYTHME.objets.grande);

/** Au-delà de cette allure (m/s), on court : marcher sans bruit, ramper et s'arrêter restent en deçà, même sans objet. */
const HURRY = 2.6;
const STILL = 0.6;
export const hurried = (speed: number): boolean => speed > HURRY;
/** À cette allure, l'objet qu'on porte luit-il et tinte-t-il ? */
export const gleams = (speed: number): boolean => !RYTHME.silence || hurried(speed);
/** D'où un vigile devine un voleur sans lumière, à cette allure. */
export const felt = (speed: number): number => (speed > HURRY ? RYTHME.frole.course : speed < STILL ? RYTHME.frole.immobile : RYTHME.frole.pas);
/** Ce que coûte une chute, en secondes ; 0 quand ce sont les vies qui comptent. */
export const fallCost = (thieves: number): number => (RYTHME.chute ? RYTHME.chute[Math.min(RYTHME.chute.length, Math.max(1, thieves)) - 1]! : 0);
