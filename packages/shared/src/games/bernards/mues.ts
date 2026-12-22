/* Les mues : entre deux nuits, chaque crabe en choisit une parmi trois et la garde jusqu'à la fin. */

export interface MueDef {
  id: string;
  name: string;
  text: string;
}

export const MUES: readonly MueDef[] = [
  { id: "velours", name: "Pattes de velours", text: "Les regards se remplissent deux fois moins vite." },
  { id: "haltere", name: "Haltérophile", text: "Tu portes une taille de plus que les autres." },
  { id: "sprint", name: "Mollets d'acier", text: "Tout nu, tu cours un tiers plus vite." },
  { id: "pince", name: "Grosse pince", text: "Ton pincement porte plus loin et fait sauter deux fois plus longtemps." },
  { id: "savon", name: "Carapace savonnée", text: "La première prise de chaque nuit te glisse entre les mains." },
  { id: "guide", name: "Guide touristique", text: "Un humain assis ou endormi sur ton objet, ramené avec, compte triple." },
  { id: "melomane", name: "Doigts de fée", text: "Les pouvoirs des objets se rechargent deux fois plus vite." },
  { id: "ricochet", name: "Ricochet", text: "Lancé dans le canal, tu ricoches : te voilà de retour deux fois plus vite, et plus près." },
  { id: "deco", name: "Décoratrice", text: "Chaque objet que tu rapportes loge un tiers de familles en plus." },
  { id: "ninja", name: "Sang-froid", text: "Rentré dans ta coquille hors de vue, le poursuivant t'oublie aussitôt." },
];

export const mueIndex = (id: string): number => MUES.findIndex((m) => m.id === id);
/** Un crabe porte ses mues dans un masque de bits. */
export const hasMue = (mask: number, id: string): boolean => (mask & (1 << mueIndex(id))) !== 0;
