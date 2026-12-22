/* Les améliorations : entre deux nuits, chaque joueur en choisit une parmi trois et la garde jusqu'à la fin. */

export interface MueDef {
  id: string;
  name: string;
  text: string;
}

export const MUES: readonly MueDef[] = [
  { id: "velours", name: "Pas feutrés", text: "On te repère deux fois moins vite." },
  { id: "haltere", name: "Force", text: "Tu portes un niveau plus lourd." },
  { id: "sprint", name: "Vitesse", text: "Sans objet, tu cours un tiers plus vite." },
  { id: "pince", name: "Pince longue", text: "Tu pinces de plus loin, et l'effet dure deux fois plus longtemps." },
  { id: "savon", name: "Insaisissable", text: "Une fois par nuit, tu échappes à celui qui t'attrape." },
  { id: "guide", name: "Ravisseur", text: "Quelqu'un assis sur l'objet que tu rapportes vaut 15 de butin au lieu de 5." },
  { id: "melomane", name: "Recharge", text: "Les pouvoirs se rechargent deux fois plus vite." },
  { id: "ricochet", name: "Retour rapide", text: "Attrapé, tu reviens deux fois plus vite, et plus près." },
  { id: "deco", name: "Receleur", text: "Chaque objet rapporté vaut un tiers de plus." },
  { id: "ninja", name: "Fantôme", text: "Caché et hors de vue, on t'oublie aussitôt." },
];

export const mueIndex = (id: string): number => MUES.findIndex((m) => m.id === id);
/** Un joueur porte ses améliorations dans un masque de bits. */
export const hasMue = (mask: number, id: string): boolean => (mask & (1 << mueIndex(id))) !== 0;
