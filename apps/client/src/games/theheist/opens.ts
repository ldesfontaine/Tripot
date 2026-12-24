/*
 * Une couleur par usage : tout ce qu'un joueur peut ouvrir porte cette peinture, une prune passée, écaillée, dans les trois lieux. Rien d'autre ne l'a
 * (`opens.test.ts`) : on repère un passage en courant, sans mot ni flèche. Seul le plan la reprend, pour montrer les mêmes passages.
 */
export const OPENS = 0xb4809c;
/** Un éclat de peinture sur dix laisse voir la matière d'origine. */
const CHIPS = 0.1;

/** Ce que porte un sommet avant d'être peint, en valeurs linéaires. */
interface Tone {
  r: number;
  g: number;
  b: number;
}
/** Se peint : le métal et le bois peint. Restent à nu : les creux noirs, le laiton des poignées, un voyant rouge, le verre. */
export function takesPaint({ r, g, b }: Tone): boolean {
  const light = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (light < 0.03) return false;
  const brass = r - b > 0.25;
  const glass = b - r > 0.15;
  return !brass && !glass;
}
/** Le même hasard à chaque chargement : l'écaille ne bouge pas d'une image à l'autre. */
export const chipped = (triangle: number): boolean => {
  const h = Math.sin(triangle * 12.9898) * 43758.5453;
  return h - Math.floor(h) < CHIPS;
};
/** Clair ou sombre, le relief d'origine reste lisible sous la peinture. */
export const shadeOf = ({ r, g, b }: Tone): number => Math.max(0.5, Math.min(1.15, 0.62 + (0.2126 * r + 0.7152 * g + 0.0722 * b) * 1.1));
