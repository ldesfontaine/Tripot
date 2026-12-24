/*
 * Les couleurs du salon telles que TheStick les dessine : même teinte, un peu plus claires et plus vives, car un trait fin demande plus
 * d'éclat qu'un pion. Les quatre premières restent au moins aussi séparées entre elles que dans le salon (player-colors.test.ts).
 */
export const STICK_COLORS: Readonly<Record<number, number>> = {
  0xef9614: 0xfba204, // orange
  0x4e71d9: 0x6781f6, // bleu
  0xf9e58c: 0xfff49d, // paille
  0xd4ade9: 0xe2c0fe, // lilas
  0xa58cfb: 0xb091fb, // violet
  0xf8a49a: 0xfca29a, // corail
  0xb4e2fc: 0xbae9ff, // ciel
  0xfcf5e4: 0xfcf5e4, // crème
};
/** Une couleur hors du salon (le mannequin d'entraînement) reste telle quelle. */
export const stickColor = (c: number): number => STICK_COLORS[c] ?? c;
