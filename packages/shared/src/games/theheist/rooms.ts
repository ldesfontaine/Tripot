import type { MapId } from "./props.js";

/*
 * Les pièces d'un lieu, telles qu'on les nomme entre joueurs : c'est tout ce que le plan dit d'un objet, jamais où il est dedans. Une grande salle est coupée
 * là où un mur, une cloison ou un quai la sépare vraiment : sinon « dans telle pièce » ne dirait rien.
 */
export type RoomBox = readonly [x0: number, y0: number, x1: number, y1: number];
export interface PlanRoom {
  name: string;
  box: RoomBox;
  /** Fermée à deux et trois joueurs ; un nombre : ouverte jusqu'à cet x seulement. */
  far?: boolean | number;
}
const room = (name: string, x0: number, y0: number, x1: number, y1: number, far: boolean | number = false): PlanRoom => ({ name, box: [x0, y0, x1, y1], far });
/** Ce qu'il en reste dans cette partie ; rien si elle est fermée. */
export const openBox = ({ box, far }: PlanRoom, small: boolean): RoomBox | null => (!small || !far ? box : far === true ? null : [box[0], box[1], far, box[3]]);

/** Aucune n'en recouvre une autre : hachurer l'une ne touche pas ses voisines. */
export const ROOMS_OF: Record<MapId, readonly PlanRoom[]> = {
  rue: [
    room("Hôtel", 0.6, 0.6, 14, 4), room("Galerie", 14, 0.6, 34, 4, 26),
    room("Impasse", 0.6, 13, 3, 23), room("Bijouterie", 3, 13, 12, 23), room("Passage", 12, 13, 14.5, 23), room("Disques", 14.5, 13, 23, 23),
    room("Traverse", 23, 13, 25.5, 23), room("Bar", 25.5, 13, 34, 23), room("Venelle", 34, 13, 36, 23, true), room("Occasion", 36, 13, 45, 23, true), room("Recoin", 45, 13, 47.4, 23, true),
    room("Grande rue", 0.6, 4, 47.4, 13, 26), room("Ruelle", 0.6, 23, 47.4, 27.6, 28.5), room("Cour", 0.6, 27.6, 23.2, 33.4), room("Parking", 23.2, 27.6, 47.4, 33.4, 28.5),
  ],
  casino: [
    room("Entrée", 0.6, 0.6, 45.4, 8), room("Machines", 0.6, 8, 12, 28), room("Grande salle", 12, 8, 34, 28), room("Bar", 34, 8, 45.4, 28),
    room("Coulisses", 0.6, 28, 45.4, 31, true), room("Réserve", 0.6, 31, 17, 39.4, true), room("Coffre", 17, 31, 29, 39.4, true), room("Livraison", 29, 31, 45.4, 39.4, true),
  ],
  metro: [
    room("Presse", 0.6, 0.6, 24.2, 6.1), room("Billets", 24.2, 0.6, 31.7, 6.1), room("Café", 31.7, 0.6, 55.4, 6.1),
    room("Quai A", 0.6, 6.1, 26.4, 14), room("Quai B", 26.4, 6.1, 55.4, 14), room("Voie", 0.6, 14, 55.4, 17),
    room("Dernière rame", 0.6, 17, 26.8, 25.1), room("Voie 2", 26.8, 17, 55.4, 25.1),
    room("Couloir", 0.6, 25.1, 55.4, 28.6, true), room("Atelier", 0.6, 28.6, 14, 32.4, true), room("Vestiaire", 14, 28.6, 28, 32.4, true),
    room("Consigne", 28, 28.6, 42, 32.4, true), room("Dépôt", 42, 28.6, 55.4, 32.4, true),
  ],
};
/** La pièce de ce point, par son rang ; -1 hors des murs. */
export const roomOf = (id: MapId, x: number, y: number): number => ROOMS_OF[id].findIndex(({ box: [x0, y0, x1, y1] }) => x >= x0 && x <= x1 && y >= y0 && y <= y1);
