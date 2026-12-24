import { isMuted, meter, onSoundChange, sfx, soundSettings, toggleMute } from "../sound.js";

/** Lettres du son, telles que gravées (AZERTY ou QWERTY) : un jeu ne peut pas les donner à un geste. */
export const isSoundKey = (e: Pick<KeyboardEvent, "key">): boolean => ["m", "n"].includes(e.key.toLowerCase());

/** Dans un champ de texte, M et N sont des lettres. */
export const typing = (t: EventTarget | null): boolean => (t instanceof HTMLInputElement && t.type !== "range" && t.type !== "checkbox") || t instanceof HTMLTextAreaElement;

/** N ouvre les réglages du son, M coupe et remet : partout, même souris au jeu. */
export class SoundKeys {
  constructor(o: { open: () => void; muted: (muted: boolean) => void; label: (text: string) => void }) {
    const draw = (): void => o.label(isMuted() ? "Son coupé" : `Son ${soundSettings().master}\u00a0%`);
    onSoundChange(draw);
    draw();
    window.addEventListener("keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || typing(e.target) || !isSoundKey(e)) return;
      if (e.key.toLowerCase() === "m") toggleMute(), o.muted(isMuted());
      else o.open();
    });
    if (location.search.includes("debug")) Object.assign(window, { __son: { meter, settings: soundSettings, turn: sfx.turn } });
  }
}
