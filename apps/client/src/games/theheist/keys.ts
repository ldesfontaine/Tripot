import type { KeyBook } from "../../ui/keymap.js";
import { choice, told } from "../common/prefs.js";

/*
 * Commandes de TheHeist : clavier et souris, ou manette. Les touches sont repérées par leur place sur le
 * clavier (AZERTY ou QWERTY, mêmes doigts) ; l'écran affiche la vraie lettre. Deux touches par action,
 * modifiables, souris comprise.
 */

export type Action = "up" | "left" | "down" | "right" | "jump" | "duck" | "walk" | "use" | "main" | "alt" | "drop" | "plan" | "view";
type Map_ = Record<Action, [string, string]>;

const ACTIONS: { id: Action; label: string; pad: string }[] = [
  { id: "up", label: "Avancer", pad: "Stick gauche" },
  { id: "left", label: "Gauche", pad: "Stick gauche" },
  { id: "down", label: "Reculer", pad: "Stick gauche" },
  { id: "right", label: "Droite", pad: "Stick gauche" },
  { id: "jump", label: "Sauter", pad: "A" },
  { id: "duck", label: "S'accroupir, glisser", pad: "B" },
  { id: "walk", label: "Marcher", pad: "LB" },
  { id: "use", label: "Interagir", pad: "X" },
  { id: "main", label: "Attaquer, tirer", pad: "RT" },
  { id: "alt", label: "Pouvoir", pad: "LT" },
  { id: "drop", label: "Lampe, lancer", pad: "Y" },
  { id: "plan", label: "Plan", pad: "Select" },
  { id: "view", label: "Changer de vue", pad: "Stick droit" },
];
/** Rangement à l'écran ; une action oubliée ici va avec les actions. */
const MOVES: readonly Action[] = ["up", "down", "left", "right", "jump", "duck", "walk"];
const SCREEN: readonly Action[] = ["plan", "view"];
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
  plan: ["Tab", ""],
  view: ["KeyV", ""],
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

const learn = (e: KeyboardEvent): void => void (e.key && e.key.length === 1 && !e.ctrlKey && !e.altKey && engraved.set(e.code, e.key.toLowerCase()));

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
const PAD: [Action, number[]][] = [["jump", [0]], ["duck", [1]], ["use", [2]], ["drop", [3]], ["walk", [4]], ["alt", [6]], ["main", [7]], ["plan", [8]], ["view", [11]]];

/** Tenir la touche, ou appuyer une fois pour commencer et une fois pour finir. */
const HOLD = ["maintenir", "basculer"] as const;
export const walkPref = choice<(typeof HOLD)[number]>("tripot.theheist.marcher", HOLD, "maintenir");
export const duckPref = choice<(typeof HOLD)[number]>("tripot.theheist.accroupi", HOLD, "maintenir");
const toggles = (): ReadonlySet<Action> => new Set<Action>([...(walkPref.get() === "basculer" ? ["walk" as const] : []), ...(duckPref.get() === "basculer" ? ["duck" as const] : [])]);

export class Controls {
  private keys = load();
  private readonly held = new Set<Action>();
  /** Touches enfoncées depuis la dernière lecture : un appui très bref compte quand même. */
  private readonly tapped = new Set<Action>();
  /** Marche ou accroupi, enclenchés d'un appui (réglage « basculer »). */
  private readonly kept = new Set<Action>();
  private toggles = toggles();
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

  /**
   * L'action de cette frappe. Ctrl tenu, les raccourcis du navigateur (Ctrl et C, Ctrl et F) ne jouent pas, sauf si Ctrl sert lui-même au jeu ; et un
   * relâchement compte toujours, sans quoi la touche resterait enfoncée.
   */
  strike(e: Pick<KeyboardEvent, "code" | "ctrlKey" | "metaKey">, down: boolean): Action | null {
    const a = this.actionOf(e.code);
    if (!a || !down) return a;
    if (e.metaKey) return null;
    return e.ctrlKey && !this.actionOf("ControlLeft") && !this.actionOf("ControlRight") ? null : a;
  }

  press(a: Action, down: boolean): void {
    this.device = "clavier";
    if (down && !this.held.has(a)) {
      if (this.toggles.has(a)) this.kept.delete(a) || this.kept.add(a);
      else this.tapped.add(a);
      // Sauter relève.
      if (a === "jump") this.kept.delete("duck");
    }
    if (down) this.held.add(a);
    else this.held.delete(a);
  }

  readonly learn = learn;

  /** Les réglages ont changé. */
  reload(): void {
    this.keys = load();
    this.release();
    this.toggles = toggles();
    for (const a of this.kept) if (!this.toggles.has(a)) this.kept.delete(a);
  }

  release(): void {
    this.held.clear();
    this.tapped.clear();
  }

  on(a: Action): boolean {
    return (this.toggles.has(a) ? this.kept.has(a) : this.held.has(a) || this.tapped.has(a)) || this.pads.held.has(a);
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
    if (this.device === "manette") return ({ jump: "A", duck: "B", use: "X", drop: "Y", walk: "LB", alt: "LT", main: "RT", plan: "Select", view: "Stick droit", up: "Stick", left: "Stick", down: "Stick", right: "Stick" } as const)[a];
    return nameOf(this.keys[a].find(Boolean) ?? "");
  }
}

/** Les touches telles qu'elles sont gardées, pour l'écran des réglages. La partie ouverte les relit (`Controls.reload`). */
export function heistKeys(): KeyBook {
  let keys = load();
  const save = (): void => (localStorage.setItem(STORE, JSON.stringify(keys)), told());
  const of = (ids: readonly Action[]) => ids.map((id) => ACTIONS.find((a) => a.id === id)!);
  return {
    groups: [
      { title: "Déplacement", actions: of(MOVES) },
      { title: "Actions", actions: ACTIONS.filter((a) => !MOVES.includes(a.id) && !SCREEN.includes(a.id)) },
      { title: "Interface", actions: of(SCREEN) },
    ],
    mouse: true,
    reserved: RESERVED,
    code: (id, slot) => keys[id as Action][slot],
    name: nameOf,
    learn,
    bind(id, slot, code) {
      const lost = code ? (ACTIONS.find((a) => a.id !== id && keys[a.id].includes(code))?.label ?? null) : null;
      if (code) for (const x of ACTIONS) keys[x.id] = keys[x.id].map((c) => (c === code ? "" : c)) as [string, string];
      keys[id as Action][slot] = code;
      save();
      return lost;
    },
    reset: () => ((keys = structuredClone(DEFAULTS)), save()),
  };
}
