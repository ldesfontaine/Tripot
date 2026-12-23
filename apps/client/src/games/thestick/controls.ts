import { Btn } from "@tripot/shared";
import { clear, h } from "../../ui/dom.js";
import { isSoundKey } from "../../ui/sound-panel.js";

/*
 * Commandes de TheStick. Les touches sont repérées par leur place sur le clavier (`code`), pas par la
 * lettre : les mêmes doigts servent en AZERTY et en QWERTY. L'écran affiche la vraie lettre. Chaque
 * action accepte deux touches, modifiables ; une manette marche dès qu'elle est branchée.
 */

export type Action = "left" | "right" | "up" | "down" | "jump" | "hit" | "use";
type Keys = Record<Action, [string, string]>;

const ACTIONS: { id: Action; btn: number; label: string; pad: string }[] = [
  { id: "left", btn: Btn.Left, label: "Aller à gauche", pad: "Stick ou croix" },
  { id: "right", btn: Btn.Right, label: "Aller à droite", pad: "Stick ou croix" },
  // Au clavier, la touche du haut saute aussi : c'est la première que tout le monde essaie.
  { id: "up", btn: Btn.Up | Btn.Jump, label: "Sauter, viser en haut", pad: "Stick ou croix (vise)" },
  { id: "down", btn: Btn.Down, label: "Descendre, tomber plus vite", pad: "Stick ou croix" },
  { id: "jump", btn: Btn.Jump, label: "Sauter (plus longtemps, plus haut)", pad: "Bouton du bas" },
  { id: "hit", btn: Btn.Attack, label: "Frapper, ramasser", pad: "Bouton de gauche" },
  { id: "use", btn: Btn.Use, label: "Lancer ce qu'on tient", pad: "Bouton de droite" },
];

/** Main gauche sur ZQSD ou main droite sur les flèches : dans les deux cas, l'autre main frappe. */
const DEFAULTS: Keys = {
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  up: ["KeyW", "ArrowUp"],
  down: ["KeyS", "ArrowDown"],
  jump: ["Space", "Numpad0"],
  hit: ["KeyI", "KeyX"],
  use: ["KeyO", "KeyC"],
};
const STORE = "tripot.stick.touches";

function load(): Keys {
  const keys = structuredClone(DEFAULTS);
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "{}") as Partial<Record<Action, unknown>>;
    for (const { id } of ACTIONS) {
      const v = saved[id];
      if (Array.isArray(v) && v.length === 2 && v.every((c) => typeof c === "string" && c.length < 24)) keys[id] = [v[0] as string, v[1] as string];
    }
  } catch {
    // Préférence illisible : touches d'origine.
  }
  return keys;
}

const NAMES: Record<string, string> = { Space: "Espace", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", ShiftLeft: "Maj gauche", ShiftRight: "Maj droite", ControlLeft: "Ctrl gauche", ControlRight: "Ctrl droite", AltLeft: "Alt", Enter: "Entrée", Backspace: "Retour", Tab: "Tab" };
/** Lettre réellement gravée sur chaque touche : demandée au navigateur, sinon apprise en jouant. */
const engraved = new Map<string, string>();
if (navigator.language.startsWith("fr")) for (const [code, key] of [["KeyA", "q"], ["KeyQ", "a"], ["KeyW", "z"], ["KeyZ", "w"], ["Semicolon", "m"], ["KeyM", ","]] as const) engraved.set(code, key);
void (navigator as unknown as { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard?.getLayoutMap().then((m) => m.forEach((key, code) => engraved.set(code, key))).catch(() => {});

export function keyName(code: string): string {
  if (!code) return "aucune";
  return NAMES[code] ?? (engraved.get(code) ?? code.replace(/^(Key|Digit)/, "").replace(/^Numpad/, "Pavé ")).toUpperCase();
}

/** Touches et manette → boutons tenus. */
export class Controls {
  private keys = load();
  private held = new Set<string>();
  private byCode = new Map<string, number>();
  private padSeen = "";
  /** Quelle main joue : 0 les lettres, 1 les flèches. Les rappels montrent les touches de cette main-là. */
  side: 0 | 1 = 0;
  /** Boutons déjà utilisés depuis le début : un rappel ne répète pas ce qu'on sait faire. */
  used = 0;
  /** Une manette vient d'être reconnue. */
  onPad: (name: string) => void = () => {};

  constructor() {
    this.index();
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
    window.addEventListener("blur", this.release);
  }

  private index(): void {
    this.byCode.clear();
    for (const a of ACTIONS) for (const c of this.keys[a.id]) if (c) this.byCode.set(c, a.btn);
  }

  private readonly release = (): void => this.held.clear();

  /** Souris sur la scène : gauche frappe, droite lance. */
  mouse(el: HTMLElement): void {
    el.addEventListener("contextmenu", (e) => e.preventDefault());
    el.addEventListener("mousedown", (e) => {
      const code = e.button === 0 ? "Mouse0" : e.button === 2 ? "Mouse2" : "";
      if (!code) return;
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur();
      this.held.add(code);
    });
    window.addEventListener("mouseup", this.onUp);
  }

  private readonly onUp = (e: MouseEvent): void => void this.held.delete(e.button === 0 ? "Mouse0" : "Mouse2");

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.key && e.key.length === 1 && !e.ctrlKey && !e.altKey) engraved.set(e.code, e.key.toLowerCase());
    if (!this.byCode.has(e.code) || e.target instanceof HTMLInputElement || document.querySelector(".veil")) return;
    // Une touche de jeu ne doit pas aussi actionner un bouton de la page.
    e.preventDefault();
    if (e.type === "keydown") {
      this.held.add(e.code);
      if (/^Arrow/.test(e.code)) this.side = 1;
      else if (this.keys.left[0] === e.code || this.keys.right[0] === e.code) this.side = 0;
    }
    else this.held.delete(e.code);
  };

  /** Boutons tenus à cet instant, clavier et manette confondus. */
  read(): number {
    let b = 0;
    for (const c of this.held) b |= c === "Mouse0" ? Btn.Attack : c === "Mouse2" ? Btn.Use : (this.byCode.get(c) ?? 0);
    b |= this.pad();
    this.used |= b;
    return b;
  }

  private pad(): number {
    const p = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === "standard");
    if (!p) {
      this.padSeen = "";
      return 0;
    }
    if (p.id !== this.padSeen) {
      this.padSeen = p.id;
      this.onPad(p.id.split("(")[0]!.trim());
    }
    const on = (k: number) => p.buttons[k]?.pressed ?? false;
    const [x = 0, y = 0] = p.axes;
    return (
      (x < -0.35 || on(14) ? Btn.Left : 0) | (x > 0.35 || on(15) ? Btn.Right : 0) | (y < -0.55 || on(12) ? Btn.Up : 0) | (y > 0.55 || on(13) ? Btn.Down : 0) |
      (on(0) ? Btn.Jump : 0) | (on(2) || on(7) ? Btn.Attack : 0) | (on(1) || on(3) || on(5) ? Btn.Use : 0)
    );
  }

  /** La touche à montrer pour cette action, telle qu'elle est gravée ; ou le bouton de la manette. */
  cap(a: Action): string {
    if (this.padSeen) return { left: "←", right: "→", up: "↑", down: "↓", jump: "A", hit: "X", use: "B" }[a];
    const [one, two] = this.keys[a];
    return keyName((this.side ? two || one : one || two) ?? "");
  }

  /** Réglage des touches : cliquer une case, presser la touche voulue. */
  editor(changed: () => void, refuse: (why: string) => void): HTMLElement {
    const table = h("table", { class: "keymap" });
    let waiting: (() => void) | null = null;
    const draw = () => {
      clear(table);
      table.append(h("tr", {}, h("th", {}, ""), h("th", {}, "Touche"), h("th", {}, "Autre touche"), h("th", {}, "Manette")));
      for (const a of ACTIONS) table.append(h("tr", {}, h("td", {}, a.label), cell(a.id, 0), cell(a.id, 1), h("td", { class: "muted" }, a.pad)));
    };
    const cell = (id: Action, slot: 0 | 1) => {
      const b = h("button", { class: "key", attrs: { "aria-label": `Changer la touche, ${ACTIONS.find((a) => a.id === id)!.label}` } }, keyName(this.keys[id][slot]));
      b.addEventListener("click", () => {
        waiting?.();
        b.textContent = "Presse une touche";
        b.classList.add("wait");
        const listen = (e: KeyboardEvent) => {
          e.preventDefault();
          e.stopImmediatePropagation();
          stop();
          if (e.key && e.key.length === 1) engraved.set(e.code, e.key.toLowerCase());
          if (isSoundKey(e)) refuse("Cette touche sert déjà au son.");
          else if (e.code !== "Escape") {
            // Une touche ne sert qu'à une action : elle quitte l'ancienne.
            for (const x of ACTIONS) this.keys[x.id] = this.keys[x.id].map((c) => (c === e.code ? "" : c)) as [string, string];
            this.keys[id][slot] = e.code;
            this.save();
            changed();
          }
          draw();
        };
        const stop = () => {
          window.removeEventListener("keydown", listen, true);
          waiting = null;
        };
        waiting = () => (stop(), draw());
        window.addEventListener("keydown", listen, true);
      });
      return h("td", {}, b);
    };
    draw();
    const reset = h("button", { class: "link", on: { click: () => ((this.keys = structuredClone(DEFAULTS)), this.save(), changed(), draw()) } }, "Remettre les touches d'origine");
    return h("div", {}, table, reset);
  }

  private save(): void {
    localStorage.setItem(STORE, JSON.stringify(this.keys));
    this.held.clear();
    this.index();
  }

  destroy(): void {
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
    window.removeEventListener("blur", this.release);
    window.removeEventListener("mouseup", this.onUp);
  }
}
