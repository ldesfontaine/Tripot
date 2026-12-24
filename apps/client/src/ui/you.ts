import { h } from "./dom.js";

/*
 * Qui je suis : le même petit « toi » à côté de mon nom, partout (la salle, les quatre jeux, les classements). Jamais de couleur
 * d'accent sur le nom : c'est aussi celle d'un joueur.
 */
export const youTag = (): HTMLElement => h("span", { class: "you" }, "toi");
