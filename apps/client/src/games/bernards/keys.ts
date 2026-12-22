/*
 * Touches, modifiables et gardées par navigateur. On enregistre la touche physique : la disposition
 * (AZERTY, QWERTY) ne change que le nom affiché. Les flèches marchent toujours.
 */

export const ACTIONS = ["up", "left", "down", "right", "duck", "use", "power", "soft", "signal"] as const;
export type Action = (typeof ACTIONS)[number];
export const ACTION_NAMES: Record<Action, string> = {
  up: "Avancer", left: "Gauche", down: "Reculer", right: "Droite",
  duck: "Rentrer dans sa coquille", use: "S'installer, sortir", power: "Pouvoir, pincer", soft: "Marcher doucement", signal: "Flairer les bonnes prises, appeler",
};
const DEFAULTS: Record<Action, string> = { up: "KeyW", left: "KeyA", down: "KeyS", right: "KeyD", duck: "Space", use: "KeyE", power: "Mouse0", soft: "ShiftLeft", signal: "KeyC" };
const ARROWS: Record<string, Action> = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
/** Réservées : menu, mesures, son, simulation réseau. */
const RESERVED = new Set(["Escape", "F2", "F8", "KeyM", "Semicolon", "Digit1", "Digit2", "Digit3", ...Object.keys(ARROWS)]);
const STORE = "tripot.bernards.touches";

/** Noms des touches physiques sur un clavier français, faute de mieux. */
const AZERTY: Record<string, string> = { KeyW: "Z", KeyA: "Q", KeyQ: "A", KeyZ: "W", KeyM: ",", Semicolon: "M", Space: "Espace", ShiftLeft: "Maj", ShiftRight: "Maj droite", ControlLeft: "Ctrl", AltLeft: "Alt", Tab: "Tab", Enter: "Entrée", CapsLock: "Verr. maj", Mouse0: "Clic", Mouse1: "Clic molette", Mouse2: "Clic droit", Mouse3: "Souris 4", Mouse4: "Souris 5" };

export class Keys {
  private map: Record<Action, string>;
  private layout: Map<string, string> | null = null;

  constructor() {
    this.map = { ...DEFAULTS };
    try {
      const saved = JSON.parse(localStorage.getItem(STORE) ?? "{}") as Partial<Record<Action, string>>;
      for (const a of ACTIONS) if (typeof saved[a] === "string") this.map[a] = saved[a]!;
    } catch {
      /* réglages illisibles : ceux d'origine */
    }
    const kb = (navigator as Navigator & { keyboard?: { getLayoutMap?: () => Promise<Map<string, string>> } }).keyboard;
    void kb?.getLayoutMap?.().then((m) => (this.layout = m), () => {});
  }

  actionOf(code: string): Action | null {
    return ACTIONS.find((a) => this.map[a] === code) ?? ARROWS[code] ?? null;
  }

  label(a: Action): string {
    const code = this.map[a];
    if (AZERTY[code] && !code.startsWith("Key")) return AZERTY[code]!;
    return (this.layout?.get(code) ?? AZERTY[code] ?? code.replace(/^(Key|Digit)/, "")).toUpperCase();
  }

  /** Change une touche. Si elle servait déjà, les deux actions échangent. Retourne un refus lisible, ou null. */
  set(a: Action, code: string): string | null {
    if (RESERVED.has(code)) return "Cette touche est déjà prise par Tripot.";
    const other = ACTIONS.find((x) => x !== a && this.map[x] === code);
    if (other) this.map[other] = this.map[a];
    this.map[a] = code;
    localStorage.setItem(STORE, JSON.stringify(this.map));
    return null;
  }

  reset(): void {
    this.map = { ...DEFAULTS };
    localStorage.removeItem(STORE);
  }
}
