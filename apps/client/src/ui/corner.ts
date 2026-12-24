import { h } from "./dom.js";

/*
 * En partie, la barre du haut s'efface et le jeu prend toute la hauteur. Il en reste un logo, dans le coin, qui ouvre le menu : la souris est libre,
 * elle doit pouvoir s'en servir. Quand le jeu tient la souris, il n'y a rien. À côté, une ligne ne sort que si le réseau gêne.
 */
export class Corner {
  private readonly logo = h("button", { class: "corner-logo", attrs: { type: "button", title: "Menu (Échap)", "aria-label": "Menu" } }, h("img", { attrs: { src: "/logo.svg", alt: "", width: 28, height: 28 } }));
  private readonly alert = h("p", { class: "corner-alert", attrs: { role: "status", hidden: true } });
  readonly el = h("div", { class: "corner" }, this.logo, this.alert);

  constructor(open: () => void) {
    this.logo.addEventListener("click", open);
    const held = (): void => void (this.logo.hidden = document.pointerLockElement !== null);
    document.addEventListener("pointerlockchange", held);
  }

  /** `trouble` : ce que le joueur doit savoir du réseau sans rien ouvrir ; vide : tout va bien. */
  network(trouble: string): void {
    this.alert.hidden = !trouble;
    if (this.alert.textContent !== trouble) this.alert.textContent = trouble;
  }
}
