import { h } from "./dom.js";
import { leave } from "./motion.js";

/* Petits composants d'interface partagés par la plateforme et les jeux. */

/** Choix exclusif, à état local (le rendu suit le clic sans attendre). */
export function segmented<T extends string>(options: readonly T[], value: T, pick: (v: T) => void): HTMLElement {
  const box = h("div", { class: "segmented small" });
  const buttons = options.map((o) => {
    const b = h("button", { class: o === value ? "seg active" : "seg", attrs: { type: "button" } }, o[0]!.toUpperCase() + o.slice(1));
    b.addEventListener("click", () => {
      for (const x of buttons) x.classList.toggle("active", x === b);
      pick(o);
    });
    return b;
  });
  box.append(...buttons);
  return box;
}

/** Fenêtres ouvertes, la dernière dessus. */
const stack: (() => void)[] = [];
/** Échap ferme la fenêtre du dessus avant que le jeu ne l'entende. Pendant qu'une touche est attendue, il annule la saisie. */
const onEscape = (e: KeyboardEvent): void => {
  if (e.key !== "Escape" || document.querySelector(".key.wait")) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  stack.at(-1)?.();
};

/** Quelque chose s'ouvre par-dessus le jeu : Échap ira d'abord à `close`. Rend de quoi l'oublier. */
export function layer(close: () => void): () => void {
  if (stack.push(close) === 1) window.addEventListener("keydown", onEscape, true);
  return () => {
    const at = stack.indexOf(close);
    if (at < 0) return;
    stack.splice(at, 1);
    if (!stack.length) window.removeEventListener("keydown", onEscape, true);
  };
}

/** Fenêtre modale : ferme au clic à côté, ou avec Échap ; retourne la fonction de fermeture. */
export function modal(parent: HTMLElement, cls: string, content: (Node | null)[], onClose: () => void = () => {}): () => void {
  const box = h("div", { class: `modal-card ${cls}`, attrs: { role: "dialog", "aria-modal": "true" } }, ...content);
  const veil = h("div", { class: "veil" }, box);
  let open = true;
  const close = () => {
    if (!open) return;
    open = false;
    forget();
    leave(veil, "fade", 160);
    veil.remove();
    onClose();
  };
  veil.addEventListener("pointerdown", (e) => e.target === veil && close());
  parent.append(veil);
  const forget = layer(close);
  // Sans défiler : une longue fenêtre s'ouvre sur son titre, pas sur son bouton du bas.
  box.querySelector<HTMLElement>("input, button.primary")?.focus({ preventScroll: true });
  return close;
}
