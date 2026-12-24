import { Btn } from "@tripot/shared";
import type { KeyBook } from "../../ui/keymap.js";
import { onSetting, told } from "../common/prefs.js";

/*
 * Commandes de TheStick. Les touches sont repérées par leur place sur le clavier (`code`), pas par la
 * lettre : les mêmes doigts servent en AZERTY et en QWERTY. L'écran affiche la vraie lettre. Chaque
 * action accepte deux touches, modifiables ; une manette marche dès qu'elle est branchée.
 */

export type Action = "left" | "right" | "up" | "down" | "jump" | "hit" | "use";
type Keys = Record<Action, [string, string]>;

const ACTIONS: { id: Action; btn: number; label: string; pad: string }[] = [
  { id: "left", btn: Btn.Left, label: "Gauche", pad: "Stick" },
  { id: "right", btn: Btn.Right, label: "Droite", pad: "Stick" },
  // Au clavier, la touche du haut saute aussi : c'est la première que tout le monde essaie.
  { id: "up", btn: Btn.Up | Btn.Jump, label: "Sauter, viser en haut", pad: "Stick" },
  { id: "down", btn: Btn.Down, label: "Descendre, tomber", pad: "Stick" },
  { id: "jump", btn: Btn.Jump, label: "Sauter", pad: "A" },
  { id: "hit", btn: Btn.Attack, label: "Frapper, ramasser", pad: "X" },
  { id: "use", btn: Btn.Use, label: "Lancer", pad: "B" },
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

  /** Les réglages ont changé. */
  private readonly unset = onSetting(() => {
    this.keys = load();
    this.held.clear();
    this.index();
  });

  constructor() {
    this.index();
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
    window.addEventListener("blur", this.release);
    document.addEventListener("focusin", this.typed);
  }

  private index(): void {
    this.byCode.clear();
    for (const a of ACTIONS) for (const c of this.keys[a.id]) if (c) this.byCode.set(c, a.btn);
  }

  private readonly release = (): void => this.held.clear();
  /** Le chat s'ouvre : les touches tenues ne se relâcheront plus ici. */
  private readonly typed = (e: FocusEvent): void => void (e.target instanceof HTMLInputElement && this.release());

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

  destroy(): void {
    this.unset();
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
    window.removeEventListener("blur", this.release);
    document.removeEventListener("focusin", this.typed);
    window.removeEventListener("mouseup", this.onUp);
  }
}

/** Les touches telles qu'elles sont gardées, pour l'écran des réglages. */
export function stickKeys(): KeyBook {
  let keys = load();
  const save = (): void => (localStorage.setItem(STORE, JSON.stringify(keys)), told());
  const ACTS: readonly Action[] = ["hit", "use"];
  return {
    groups: [
      { title: "Déplacement", actions: ACTIONS.filter((a) => !ACTS.includes(a.id)) },
      { title: "Actions", actions: ACTIONS.filter((a) => ACTS.includes(a.id)) },
    ],
    mouse: false,
    reserved: new Set(["Escape", "F2", "F8"]),
    code: (id, slot) => keys[id as Action][slot],
    name: keyName,
    learn: (e) => void (e.key && e.key.length === 1 && engraved.set(e.code, e.key.toLowerCase())),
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
