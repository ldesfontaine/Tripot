import { isChatKey } from "./chat.js";
import { h } from "./dom.js";
import { isSoundKey } from "./sound-keys.js";

/*
 * Les touches d'un jeu, rangées par genre. Deux par action ; on clique une case, puis on presse la touche ou le bouton de souris voulu. Une touche ne
 * sert qu'à une action : la donner à une autre la retire à la première, et on le dit.
 */

export interface KeyAction {
  id: string;
  label: string;
  /** Bouton de la manette ; vide : aucun. */
  pad: string;
}
export interface KeyBook {
  groups: readonly { title: string; actions: readonly KeyAction[] }[];
  /** La souris peut servir de touche. */
  mouse: boolean;
  /** Touches prises par Tripot, en plus du chat et du son. */
  reserved: ReadonlySet<string>;
  code(id: string, slot: 0 | 1): string;
  name(code: string): string;
  /** Retient la lettre gravée sur cette touche. */
  learn(e: KeyboardEvent): void;
  /** Donne cette touche ; rend l'action qui la perd. */
  bind(id: string, slot: 0 | 1, code: string): string | null;
  reset(): void;
}

/** Ce qui ne se change pas, dans tous les jeux : les lettres telles qu'elles sont gravées. */
export const FIXED: readonly (readonly [string, string])[] = [["Menu", "Échap"], ["Chat", "T"], ["Couper le son", "M"], ["Réglages du son", "N"], ["Mesures de rendu", "F2"]];

const heading = (title: string, cols: boolean, pad: boolean): HTMLElement => h("div", { class: "keys-row keys-head" }, h("h3", {}, title), ...(cols ? [h("span", {}, "Touche"), h("span", {}, "Seconde"), h("span", {}, pad ? "Manette" : "")] : []));

export const fixedKeys = (title: string, rows: readonly (readonly [string, string])[]): HTMLElement =>
  h("section", { class: "opts" }, heading(title, false, false), ...rows.map(([label, key]) => h("div", { class: "keys-row fixed" }, h("span", { class: "opt-name" }, label), h("span", { class: "key-set" }, key))));

export function keyTable(book: KeyBook, say: (text: string) => void): { els: HTMLElement[]; reset: () => void; destroy: () => void } {
  let cancel: (() => void) | null = null;
  const sections = book.groups.map((g) => ({ g, el: h("section", { class: "opts" }) }));

  const cell = (a: KeyAction, slot: 0 | 1): HTMLElement => {
    const code = book.code(a.id, slot);
    const b = h("button", { class: `key-set key${code ? "" : " none"}`, attrs: { type: "button", "data-key": `${a.id}${slot}`, "aria-label": `${a.label}, ${slot ? "seconde touche" : "touche"} : ${code ? book.name(code) : "aucune"}` } }, code ? book.name(code) : "–");
    b.addEventListener("click", () => wait(b, a, slot));
    return b;
  };
  const draw = (): void => {
    for (const { g, el } of sections) el.replaceChildren(heading(g.title, true, g.actions.some((a) => a.pad)), ...g.actions.map((a) => h("div", { class: "keys-row", attrs: { "data-opt": a.label } }, h("span", { class: "opt-name" }, a.label), cell(a, 0), cell(a, 1), h("span", { class: "key-pad" }, a.pad))));
  };

  const wait = (b: HTMLElement, a: KeyAction, slot: 0 | 1): void => {
    cancel?.();
    b.textContent = "Appuie sur une touche";
    b.classList.add("wait");
    const end = (): void => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("mousedown", onMouse, true);
      cancel = null;
      draw();
      sections.map(({ el }) => el.querySelector<HTMLElement>(`[data-key="${a.id}${slot}"]`)).find(Boolean)?.focus({ preventScroll: true });
    };
    const take = (code: string): void => {
      const lost = book.bind(a.id, slot, code);
      say(lost ? `${book.name(code)} : retirée de « ${lost} ».` : "");
      end();
    };
    const onKey = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.code === "Escape") return end();
      // Vider une case, comme dans un jeu.
      if (e.code === "Delete") return take("");
      book.learn(e);
      if (book.reserved.has(e.code) || isSoundKey(e) || isChatKey(e)) return say(`${book.name(e.code)} sert déjà à Tripot.`), end();
      take(e.code);
    };
    const onMouse = (e: MouseEvent): void => {
      if (!book.mouse) return end();
      e.preventDefault();
      e.stopImmediatePropagation();
      take(`Mouse${e.button}`);
    };
    cancel = end;
    window.addEventListener("keydown", onKey, true);
    // Le clic qui ouvre la saisie ne doit pas la remplir.
    window.setTimeout(() => cancel === end && window.addEventListener("mousedown", onMouse, true), 80);
  };
  draw();
  return { els: sections.map((s) => s.el), reset: () => (cancel?.(), book.reset(), draw()), destroy: () => cancel?.() };
}
