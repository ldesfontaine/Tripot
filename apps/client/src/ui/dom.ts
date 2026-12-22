/*
 * Mini-helper DOM. Aucune chaîne n'est jamais interprétée comme du HTML : tout texte passe
 * par textContent (pas d'innerHTML), donc pas d'injection possible via un pseudo.
 */

type Child = Node | string | null | undefined | false;
type Props = {
  class?: string;
  on?: Partial<{ [K in keyof HTMLElementEventMap]: (ev: HTMLElementEventMap[K]) => void }>;
  attrs?: Record<string, string | number | boolean>;
};

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Props = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (props.class) el.className = props.class;
  for (const [k, v] of Object.entries(props.attrs ?? {})) {
    if (v === false) continue;
    el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const [ev, fn] of Object.entries(props.on ?? {})) el.addEventListener(ev, fn as EventListener);
  append(el, children);
  return el;
}

/** Typographie française : ni « : » ni « ? » seul en début de ligne. */
export const typo = (t: string): string => t.replace(/ (?=[:;!?»¤%])/g, "\u00a0").replace(/« /g, "«\u00a0");

export function append(el: Element, children: Child[]): void {
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    el.append(typeof c === "string" ? document.createTextNode(typo(c)) : c);
  }
}

export function clear(el: Element): void {
  el.replaceChildren();
}

export function hex(color: number): string {
  return `#${color.toString(16).padStart(6, "0")}`;
}

/** Pastille de couleur (via CSSOM : la CSP interdit les attributs style). */
export function dot(color: number, cls = "swatch"): HTMLElement {
  const el = h("span", { class: cls });
  el.style.backgroundColor = hex(color);
  return el;
}
