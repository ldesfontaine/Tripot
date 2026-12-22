import type { SettingField } from "@tripot/shared";
import { h } from "./dom.js";

/* Contrôles des règles d'une partie, générés depuis la déclaration de chaque jeu. */

/** Un réglage : son élément, et la fonction qui affiche sa valeur. */
export function settingControl(
  f: SettingField,
  send: (key: string, value: number | boolean | string) => void,
): [HTMLElement, (v: unknown, enabled: boolean) => void] {
  const label = h("span", { class: "field-label", attrs: { title: f.hint ?? "" } }, f.label);
  if (f.type === "bool") {
    const btn = h("button", { class: "switch", attrs: { role: "switch", "aria-label": f.label } });
    let cur = false;
    btn.addEventListener("click", () => send(f.key, !cur));
    return [
      h("div", { class: "field" }, label, btn),
      (v, enabled) => {
        cur = Boolean(v);
        btn.setAttribute("aria-checked", String(cur));
        btn.disabled = !enabled;
      },
    ];
  }
  if (f.type === "enum") {
    const hints = f.options.some((o) => o.hint);
    const about = h("p", { class: "muted small" });
    const box = h("div", { class: f.options.length > 4 ? "segmented many" : "segmented" });
    const btns = f.options.map((o) => {
      const b = h("button", { class: "seg", on: { click: () => send(f.key, o.value) } }, o.label);
      box.append(b);
      return [o.value, b] as const;
    });
    return [
      h("div", { class: f.options.length > 4 ? "field tall" : "field" }, label, box, hints ? about : null),
      (v, enabled) => {
        about.textContent = f.options.find((o) => o.value === v)?.hint ?? "";
        for (const [val, b] of btns) {
          b.classList.toggle("active", val === v);
          b.disabled = !enabled;
        }
      },
    ];
  }
  const value = h("span", { class: "stepper-value" });
  let cur = 0;
  const step = (dir: number) => send(f.key, Math.min(f.max, Math.max(f.min, cur + dir * f.step)));
  const minus = h("button", { class: "step", attrs: { "aria-label": "moins" }, on: { click: () => step(-1) } }, "−");
  const plus = h("button", { class: "step", attrs: { "aria-label": "plus" }, on: { click: () => step(1) } }, "+");
  return [
    h("div", { class: "field" }, label, h("div", { class: "stepper" }, minus, value, plus)),
    (v, enabled) => {
      cur = Number(v);
      value.textContent = cur === 0 && f.zeroLabel ? f.zeroLabel : `${cur.toLocaleString("fr-FR")}${f.unit ? ` ${f.unit}` : ""}`;
      minus.disabled = !enabled || cur <= f.min;
      plus.disabled = !enabled || cur >= f.max;
    },
  ];
}
