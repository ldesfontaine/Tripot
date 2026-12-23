import { clear, h } from "../../ui/dom.js";
import { isSoundKey } from "../../ui/sound-panel.js";

/*
 * Commandes de TheHeist : clavier et souris, ou manette. Les touches sont repérées par leur place sur le
 * clavier (AZERTY ou QWERTY, mêmes doigts) ; l'écran affiche la vraie lettre. Deux touches par action,
 * modifiables, souris comprise.
 */

export type Action = "up" | "left" | "down" | "right" | "jump" | "duck" | "walk" | "use" | "main" | "alt" | "drop";
type Map_ = Record<Action, [string, string]>;

const ACTIONS: { id: Action; label: string; pad: string }[] = [
  { id: "up", label: "Avancer", pad: "Stick gauche" },
  { id: "left", label: "Gauche", pad: "Stick gauche" },
  { id: "down", label: "Reculer", pad: "Stick gauche" },
  { id: "right", label: "Droite", pad: "Stick gauche" },
  { id: "jump", label: "Sauter", pad: "A" },
  { id: "duck", label: "Glisser, s'accroupir", pad: "B" },
  { id: "walk", label: "Marcher sans bruit", pad: "LB" },
  { id: "use", label: "Agir : voler, interrupteur", pad: "X" },
  { id: "main", label: "Arme", pad: "RT" },
  { id: "alt", label: "Pouvoir", pad: "LT" },
  { id: "drop", label: "Lampe, ou lancer la cible", pad: "Y" },
];
const DEFAULTS: Map_ = {
  up: ["KeyW", "ArrowUp"],
  left: ["KeyA", "ArrowLeft"],
  down: ["KeyS", "ArrowDown"],
  right: ["KeyD", "ArrowRight"],
  jump: ["Space", ""],
  duck: ["KeyC", ""],
  walk: ["ShiftLeft", ""],
  use: ["KeyE", ""],
  main: ["Mouse0", ""],
  alt: ["Mouse2", ""],
  drop: ["KeyF", ""],
};
const STORE = "tripot.theheist.touches";
/** Menu, mesures, simulation réseau : déjà pris par Tripot, comme les lettres du son. */
const RESERVED = new Set(["Escape", "F2", "F8"]);

const NAMES: Record<string, string> = { Space: "Espace", ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", ShiftLeft: "Maj", ShiftRight: "Maj droite", ControlLeft: "Ctrl", ControlRight: "Ctrl droite", AltLeft: "Alt", Enter: "Entrée", Backspace: "Retour", Tab: "Tab", CapsLock: "Verr. maj", Mouse0: "Clic", Mouse1: "Clic molette", Mouse2: "Clic droit", Mouse3: "Souris 4", Mouse4: "Souris 5" };
/** Lettre gravée sur chaque touche : demandée au navigateur, sinon apprise en jouant. */
const engraved = new Map<string, string>();
if (navigator.language.startsWith("fr")) for (const [code, key] of [["KeyA", "q"], ["KeyQ", "a"], ["KeyW", "z"], ["KeyZ", "w"], ["Semicolon", "m"], ["KeyM", ","]] as const) engraved.set(code, key);
void (navigator as unknown as { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard?.getLayoutMap().then((m) => m.forEach((key, code) => engraved.set(code, key))).catch(() => {});

const nameOf = (code: string): string => (code ? (NAMES[code] ?? (engraved.get(code) ?? code.replace(/^(Key|Digit)/, "").replace(/^Numpad/, "Pavé ")).toUpperCase()) : "aucune");

function load(): Map_ {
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

export interface Pad {
  /** Marche : x à droite, y devant ; null au repos. */
  move: { x: number; y: number } | null;
  /** Regard, en radians par seconde : lacet, site. */
  look: { x: number; y: number };
  held: Set<Action>;
}
const PAD: [Action, number[]][] = [["jump", [0]], ["duck", [1]], ["use", [2]], ["drop", [3]], ["walk", [4]], ["alt", [6]], ["main", [7]]];

export class Controls {
  private keys = load();
  private readonly held = new Set<Action>();
  /** Touches enfoncées depuis la dernière lecture : un appui très bref compte quand même. */
  private readonly tapped = new Set<Action>();
  /** Manette, telle que lue à la dernière image. */
  readonly pads: Pad = { move: null, look: { x: 0, y: 0 }, held: new Set() };
  private padSeen = "";
  private startDown = false;
  /** Dernier appareil utilisé : les consignes affichent ses boutons. */
  device: "clavier" | "manette" = "clavier";
  onPad: (name: string) => void = () => {};
  onMenu: () => void = () => {};

  actionOf(code: string): Action | null {
    return ACTIONS.find((a) => this.keys[a.id].includes(code))?.id ?? null;
  }

  press(a: Action, down: boolean): void {
    this.device = "clavier";
    if (down && !this.held.has(a)) this.tapped.add(a);
    if (down) this.held.add(a);
    else this.held.delete(a);
  }

  learn(e: KeyboardEvent): void {
    if (e.key && e.key.length === 1 && !e.ctrlKey && !e.altKey) engraved.set(e.code, e.key.toLowerCase());
  }

  release(): void {
    this.held.clear();
    this.tapped.clear();
  }

  on(a: Action): boolean {
    return this.held.has(a) || this.tapped.has(a) || this.pads.held.has(a);
  }
  /** À appeler une fois les touches lues. */
  settle(): void {
    this.tapped.clear();
  }

  /** Lit la manette. Zones mortes généreuses : un vieux stick ne marche pas tout seul. */
  pad(): Pad {
    const p = navigator.getGamepads?.().find((g) => g?.connected && g.mapping === "standard");
    this.pads.held.clear();
    this.pads.move = null;
    this.pads.look.x = this.pads.look.y = 0;
    if (!p) {
      this.padSeen = "";
      return this.pads;
    }
    if (p.id !== this.padSeen) {
      this.padSeen = p.id;
      this.onPad(p.id.split("(")[0]!.trim());
    }
    const on = (k: number) => p.buttons[k]?.pressed ?? false;
    let [x = 0, y = 0] = p.axes;
    const [, , ax = 0, ay = 0] = p.axes;
    if (on(14) || on(15) || on(12) || on(13)) {
      x = (on(15) ? 1 : 0) - (on(14) ? 1 : 0);
      y = (on(13) ? 1 : 0) - (on(12) ? 1 : 0);
    }
    const push = Math.hypot(x, y);
    if (push > 0.28) this.pads.move = { x, y: -y };
    if (push > 0.28 && push < 0.68) this.pads.held.add("walk");
    // Courbe douce : précis au centre, vif au bord.
    const curve = (k: number): number => (Math.abs(k) < 0.14 ? 0 : Math.sign(k) * ((Math.abs(k) - 0.14) / 0.86) ** 1.8);
    this.pads.look.x = curve(ax) * 4.2;
    this.pads.look.y = curve(ay) * 2.6;
    for (const [a, list] of PAD) if (list.some(on)) this.pads.held.add(a);
    if (this.pads.move || this.pads.held.size || this.pads.look.x || this.pads.look.y) this.device = "manette";
    if (on(9) && !this.startDown) this.onMenu();
    this.startDown = on(9);
    return this.pads;
  }

  /** Nom court de la commande, pour l'appareil en main. */
  label(a: Action): string {
    if (this.device === "manette") return ({ jump: "A", duck: "B", use: "X", drop: "Y", walk: "LB", alt: "LT", main: "RT", up: "Stick", left: "Stick", down: "Stick", right: "Stick" } as const)[a];
    return nameOf(this.keys[a].find(Boolean) ?? "");
  }

  /** Réglage des touches : cliquer une case, presser la touche ou le bouton de souris voulu. */
  editor(changed: () => void, refuse: (why: string) => void): HTMLElement {
    const table = h("table", { class: "keymap" });
    let cancel: (() => void) | null = null;
    const draw = (): void => {
      clear(table);
      table.append(h("tr", {}, h("th", {}, ""), h("th", {}, "Touche"), h("th", {}, "Autre touche"), h("th", {}, "Manette")));
      for (const a of ACTIONS) table.append(h("tr", {}, h("td", {}, a.label), cell(a.id, a.label, 0), cell(a.id, a.label, 1), h("td", { class: "muted" }, a.pad)));
    };
    const cell = (id: Action, label: string, slot: 0 | 1): HTMLElement => {
      const b = h("button", { class: "key", attrs: { type: "button", "data-key": `${id}${slot}`, "aria-label": `Changer la touche, ${label}` } }, nameOf(this.keys[id][slot]));
      b.addEventListener("click", () => {
        cancel?.();
        b.textContent = "Presse une touche";
        b.classList.add("wait");
        const take = (code: string, taken = RESERVED.has(code)): void => {
          stop();
          if (code !== "Escape" && taken) refuse("Cette touche sert déjà à Tripot.");
          else if (code !== "Escape") {
            // Une touche ne sert qu'à une action : elle quitte l'ancienne.
            for (const x of ACTIONS) this.keys[x.id] = this.keys[x.id].map((c) => (c === code ? "" : c)) as [string, string];
            this.keys[id][slot] = code;
            this.save();
            changed();
          }
          draw();
        };
        const onKey = (e: KeyboardEvent): void => {
          e.preventDefault();
          e.stopImmediatePropagation();
          this.learn(e);
          take(e.code, RESERVED.has(e.code) || isSoundKey(e));
        };
        const onMouse = (e: MouseEvent): void => {
          e.preventDefault();
          e.stopImmediatePropagation();
          take(`Mouse${e.button}`);
        };
        const stop = (): void => {
          window.removeEventListener("keydown", onKey, true);
          window.removeEventListener("mousedown", onMouse, true);
          cancel = null;
        };
        cancel = () => (stop(), draw());
        window.addEventListener("keydown", onKey, true);
        // Le clic qui ouvre la saisie ne doit pas la remplir.
        window.setTimeout(() => cancel && window.addEventListener("mousedown", onMouse, true), 80);
      });
      return h("td", {}, b);
    };
    draw();
    return h("div", {}, table, h("button", { class: "link", attrs: { type: "button" }, on: { click: () => ((this.keys = structuredClone(DEFAULTS)), this.save(), changed(), draw()) } }, "Remettre les touches d'origine"));
  }

  private save(): void {
    localStorage.setItem(STORE, JSON.stringify(this.keys));
    this.release();
  }
}
