/** Ma place au score : à égalité, chacun a le même rang, quel que soit l'ordre de la table. */
export function standing(scores: readonly number[], mine: number): string {
  const rank = 1 + scores.filter((s) => s > mine).length;
  const tied = scores.filter((s) => s === mine).length > 1;
  return `Tu es ${rank === 1 ? "en tête" : `${rank}e`}${tied ? " ex æquo" : ""}`;
}
