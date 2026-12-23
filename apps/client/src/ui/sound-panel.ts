import { DEFAULT_VOLUME, FAMILIES, inFamily, isMuted, meter, onSoundChange, setFamily, setMaster, setQuietHidden, sfx, soundSettings, toggleMute, tone, type Family } from "../sound.js";
import { h } from "./dom.js";

/*
 * Réglage du son, à un clic dans la barre et à une touche (N) quand la souris est au jeu. Un petit volet
 * sous la barre : pas de voile, la partie continue dessous.
 */

const LABELS: Record<Family, [string, string]> = {
  jeu: ["Actions et bruits", "Dés, billets, coups, pas, armes"],
  annonces: ["Annonces et alertes", "Victoire, départ, vol signalé, erreur"],
  coeur: ["Battement de cœur", "TheHeist, quand un vigile approche"],
  tour: ["À toi de jouer", "Sonne aussi onglet caché"],
};

/** Le son témoin de chaque curseur, joué quand on le lâche. */
const SAMPLES: Record<Family | "master", () => void> = {
  master: () => sfx.coin(),
  jeu: () => sfx.dice(),
  annonces: () => sfx.notice(),
  coeur: () => inFamily("coeur", () => (tone(58, 0.12, { gain: 0.14, slide: 0.7 }), tone(50, 0.12, { gain: 0.1, slide: 0.7, delay: 0.16 }))),
  tour: () => sfx.turn(),
};

const WHEEL_STEP = 5;

interface Slider {
  row: HTMLElement;
  show(v: number): void;
}

function slider(name: string, hint: string, set: (v: number) => void, sample: () => void): Slider {
  const input = h("input", { attrs: { type: "range", min: 0, max: 100, step: 1, "aria-label": name } });
  const value = h("output", {});
  let wheel = 0;
  const move = (v: number) => {
    input.value = String(v);
    set(Number(input.value));
  };
  input.addEventListener("input", () => set(Number(input.value)));
  // Relâchement de la souris ou touche du clavier.
  input.addEventListener("change", sample);
  input.addEventListener("dblclick", () => (move(DEFAULT_VOLUME), sample()));
  input.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      if (!e.deltaY) return;
      move(Number(input.value) - Math.sign(e.deltaY) * WHEEL_STEP);
      clearTimeout(wheel);
      wheel = window.setTimeout(sample, 180);
    },
    { passive: false },
  );
  return {
    row: h("label", { class: "son-row" }, h("span", {}, name), value, input, hint ? h("small", {}, hint) : null),
    show: (v) => {
      input.value = String(v);
      value.textContent = `${v}\u00a0%`;
    },
  };
}

export class SoundPanel {
  readonly button = h("button", { class: "bar-btn", attrs: { title: "Régler le son (touche N), couper (touche M)", "aria-expanded": "false" } });
  private readonly master = slider("Volume général", "", setMaster, SAMPLES.master);
  private readonly families = FAMILIES.map((f) => [f, slider(...LABELS[f], (v) => setFamily(f, v), SAMPLES[f])] as const);
  private readonly mute = h("button", { class: "btn", on: { click: () => (toggleMute(), SAMPLES.master()) } });
  private readonly hidden = h("input", { attrs: { type: "checkbox" } });
  readonly el = h(
    "section",
    { class: "son", attrs: { hidden: true, role: "dialog", "aria-label": "Son" } },
    h("header", {}, h("h2", {}, "Son"), h("button", { class: "link", on: { click: () => this.close() } }, "Fermer")),
    this.master.row,
    this.mute,
    ...this.families.map(([, s]) => s.row),
    h("label", { class: "son-check" }, this.hidden, "Couper quand l'onglet est caché"),
    h("p", { class: "muted" }, "Double-clic sur un curseur : volume d'origine."),
  );

  constructor() {
    this.button.addEventListener("click", () => (this.el.hidden ? this.open() : this.close()));
    this.hidden.addEventListener("change", () => setQuietHidden(this.hidden.checked));
    onSoundChange(() => this.draw());
    this.draw();

    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || typing(e.target)) return;
      const k = e.key.toLowerCase();
      if (!isSoundKey(e)) return;
      if (k === "m") toggleMute();
      else this.el.hidden ? this.open() : this.close();
    });
    // En capture : Échap ferme le volet avant que le jeu ne l'entende (menu, pause).
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.key !== "Escape" || this.el.hidden) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.close();
      },
      true,
    );
    window.addEventListener("pointerdown", (e) => {
      if (!this.el.hidden && e.target instanceof Node && !this.el.contains(e.target) && e.target !== this.button) this.close();
    });
    // Le jeu reprend la souris : le volet s'efface.
    document.addEventListener("pointerlockchange", () => document.pointerLockElement && this.close());

    if (location.search.includes("debug")) Object.assign(window, { __son: { meter, settings: soundSettings, turn: sfx.turn } });
  }

  private open(): void {
    if (document.pointerLockElement) document.exitPointerLock();
    this.el.hidden = false;
    this.button.setAttribute("aria-expanded", "true");
    this.el.querySelector("input")?.focus();
  }

  private close(): void {
    if (this.el.hidden) return;
    if (document.activeElement instanceof HTMLElement && this.el.contains(document.activeElement)) document.activeElement.blur();
    this.el.hidden = true;
    this.button.setAttribute("aria-expanded", "false");
  }

  private draw(): void {
    const s = soundSettings();
    this.master.show(s.master);
    for (const [f, row] of this.families) row.show(s.families[f]);
    this.hidden.checked = s.quietHidden;
    this.mute.textContent = isMuted() ? "Remettre le son" : "Couper le son";
    this.button.textContent = isMuted() ? "Son coupé" : `Son ${s.master}\u00a0%`;
    this.el.classList.toggle("off", isMuted());
  }
}

/** Lettres du son, telles que gravées (AZERTY ou QWERTY) : un jeu ne peut pas les donner à un geste. */
export const isSoundKey = (e: Pick<KeyboardEvent, "key">): boolean => ["m", "n"].includes(e.key.toLowerCase());

/** Dans un champ de texte, M et N sont des lettres. */
const typing = (t: EventTarget | null): boolean => (t instanceof HTMLInputElement && t.type !== "range" && t.type !== "checkbox") || t instanceof HTMLTextAreaElement;
