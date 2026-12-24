import { h } from "./dom.js";

/*
 * Une ligne de réglage : le nom à gauche, la valeur à droite. Trois formes seulement : deux ou trois choix côte à côte, une valeur entre deux flèches
 * quand il y en a plus, un curseur et son nombre pour le reste. Au clavier, gauche et droite changent la valeur, haut et bas passent d'une ligne à l'autre.
 */

export interface Row {
  el: HTMLElement;
  /** Une phrase courte, montrée en bas pour la ligne survolée ; vide : le nom suffit. */
  help: string;
  /** Relit la valeur : elle a pu changer ailleurs. */
  draw(): void;
  /** Valeur d'origine. */
  reset(): void;
}

const line = (label: string, control: HTMLElement): HTMLElement => h("div", { class: "opt", attrs: { "data-opt": label } }, h("span", { class: "opt-name" }, label), control);

/** Le texte d'un choix peut dépendre du moment : ce que l'automatique a trouvé, par exemple. */
type Text = string | (() => string);
const said = (t: Text): string => (typeof t === "string" ? t : t());

export function choice<T extends string>(o: { label: string; help?: string; options: readonly (readonly [T, Text])[]; get: () => T; set: (v: T) => void; reset: () => void }): Row {
  const few = o.options.length <= 3;
  const at = (): number => Math.max(0, o.options.findIndex(([v]) => v === o.get()));
  const pick = (k: number): void => {
    const next = o.options[k];
    if (next && k !== at()) o.set(next[0]), draw();
  };
  const value = h("span", { class: "opt-value" });
  const [less, more] = [-1, 1].map((d) => h("button", { class: "opt-arrow", attrs: { type: "button", tabindex: -1, "aria-label": d < 0 ? "Précédent" : "Suivant" }, on: { click: () => pick(at() + d) } }, d < 0 ? "‹" : "›")) as [HTMLButtonElement, HTMLButtonElement];
  const cells = few ? o.options.map(([, text], k) => h("button", { class: "opt-cell", attrs: { type: "button", role: "radio", tabindex: -1 }, on: { click: () => pick(k) } }, said(text))) : [];
  const box = few
    ? h("div", { class: "opt-box cells", attrs: { role: "radiogroup", tabindex: 0, "aria-label": o.label } }, ...cells)
    : h("div", { class: "opt-box arrows", attrs: { role: "spinbutton", tabindex: 0, "aria-label": o.label } }, less, value, more);
  box.addEventListener("keydown", (e) => {
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    pick(at() + d);
  });
  const draw = (): void => {
    const k = at();
    cells.forEach((c, i) => c.setAttribute("aria-checked", String(i === k)));
    if (few) return;
    const text = said(o.options[k]![1]);
    if (value.textContent !== text) (value.textContent = text), box.setAttribute("aria-valuetext", text);
    less.disabled = k === 0;
    more.disabled = k === o.options.length - 1;
  };
  draw();
  return { el: line(o.label, box), get help() { return o.help ?? ""; }, draw, reset: () => (o.reset(), draw()) };
}

export const yesNo = (o: { label: string; help?: string; get: () => boolean; set: (on: boolean) => void; reset: () => void }): Row =>
  choice<"non" | "oui">({ label: o.label, ...(o.help ? { help: o.help } : {}), reset: o.reset, options: [["non", "Non"], ["oui", "Oui"]], get: () => (o.get() ? "oui" : "non"), set: (v) => o.set(v === "oui") });

/**
 * `shown` : par combien multiplier pour l'affichage (0,85 se lit 85 %). `done` : le curseur est lâché.
 */
export function slide(o: { label: string; help?: string; min: number; max: number; step: number; base: number; shown?: number; digits?: number; unit?: string; get: () => number; set: (v: number) => void; done?: () => void }): Row {
  const k = o.shown ?? 1;
  const text = (v: number): string => (v * k).toFixed(o.digits ?? 0).replace(".", ",");
  const input = h("input", { class: "opt-range", attrs: { type: "range", min: o.min, max: o.max, step: o.step, "aria-label": o.label } });
  const num = h("input", { class: "opt-num", attrs: { type: "text", inputmode: "decimal", tabindex: -1, "aria-label": `${o.label}, valeur` } });
  const set = (v: number): void => {
    const inside = Math.max(o.min, Math.min(o.max, v));
    // Le pas du curseur, sans les restes de la virgule flottante.
    o.set(Number((Math.round(inside / o.step) * o.step).toFixed(4)));
    draw();
  };
  input.addEventListener("input", () => set(Number(input.value)));
  input.addEventListener("change", () => o.done?.());
  input.addEventListener("dblclick", () => (set(o.base), o.done?.()));
  num.addEventListener("focus", () => num.select());
  num.addEventListener("change", () => {
    const v = Number(num.value.replace(",", ".").replace(/[^\d.-]/g, "")) / k;
    if (num.value.trim() && Number.isFinite(v)) set(v), o.done?.();
    draw();
  });
  num.addEventListener("keydown", (e) => {
    // Ce qui s'écrit ici ne règle rien d'autre ; Entrée valide.
    if (e.key !== "Escape") e.stopPropagation();
    if (e.key === "Enter") num.blur();
  });
  const draw = (): void => {
    const v = o.get();
    input.value = String(v);
    input.style.setProperty("--part", `${((v - o.min) / (o.max - o.min)) * 100}%`);
    input.setAttribute("aria-valuetext", `${text(v)}${o.unit ?? ""}`);
    num.value = `${text(v)}${o.unit ?? ""}`;
  };
  draw();
  return { el: line(o.label, h("div", { class: "opt-box slide" }, input, num)), help: o.help ?? "", draw, reset: () => set(o.base) };
}
