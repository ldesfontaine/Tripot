import { Cls, POP, type GameEvent } from "@tripot/shared/theheist";
import type { MapId } from "@tripot/shared/theheist";
import { inFamily, noise, tone, type Layer } from "../../sound.js";

/*
 * Tout est synthétisé. Les pas et les armes d'abord : ce sont eux qui renseignent. Puis un battement qui
 * s'accélère quand un vigile est tout près.
 */

const r = Math.random;
const beep = (list: readonly number[], every: number, dur: number, gain: number, type: OscillatorType = "triangle"): void => list.forEach((f, i) => tone(f, dur, { type, gain, delay: i * every }));

/** L'arme de chaque classe. */
function gun(cls: number, g = 1): void {
  if (cls === Cls.Tireur) tone(1250, 0.12, { type: "sawtooth", gain: 0.055 * g, slide: 0.28 }), noise(0.07, 0.17 * g, 0, 3600);
  else if (cls === Cls.Costaud) noise(0.22, 0.34 * g, 0, 620), tone(140, 0.2, { type: "square", gain: 0.06 * g, slide: 0.45 });
  else if (cls === POP) tone(1500, 0.045, { type: "square", gain: 0.022 * g, slide: 0.5 }), noise(0.025, 0.075 * g, 0, 6400);
  else if (cls === Cls.Technicien) tone(900, 0.06, { type: "square", gain: 0.03 * g, slide: 0.6 }), noise(0.035, 0.09 * g, 0, 5200);
  else noise(0.13, 0.12 * g, 0, 1500);
}

/** Mes gestes, tout de suite. */
const ACTS: Partial<Record<string, () => void>> = {
  swap: () => (tone(300, 0.1, { type: "sine", gain: 0.08, slide: 1.8 }), noise(0.05, 0.1, 0.05, 1600)),
  reveal: () => (tone(520, 0.12, { type: "sine", gain: 0.07, slide: 0.6 }), noise(0.06, 0.08, 0, 2200)),
  nope: () => void tone(170, 0.09, { type: "square", gain: 0.03 }),
  jump: () => noise(0.05, 0.06, 0, 900),
  land: () => noise(0.06, 0.13, 0, 420),
  slide: () => noise(0.42, 0.13, 0, 1100),
  work: () => [0, 0.09, 0.2].forEach((d) => noise(0.02, 0.09, d, 3600)),
  torch: () => noise(0.015, 0.12, 0, 4200),
  reload: () => [0, 0.32, 0.95].forEach((d, i) => noise(0.03, 0.1 + i * 0.02, d, 2600 - i * 500)),
  vault: () => noise(0.06, 0.07, 0, 760),
  climb: () => (noise(0.12, 0.06, 0, 520), noise(0.07, 0.05, 0.22, 700)),
  toss: () => noise(0.05, 0.03, 0, 2600),
  charge: () => (noise(0.7, 0.16, 0, 500), tone(110, 0.6, { type: "sawtooth", gain: 0.04, slide: 1.7 })),
};

export const say = {
  /** `cls` : pour un coup, ce qui l'a porté (`firedBy`). */
  act: (e: string, cls: number): void => (e === "fire" ? gun(cls) : void ACTS[e]?.()),
  step: (run: boolean, gain = 1, delay = 0) => noise(0.025, (run ? 0.055 : 0.022) * gain, delay, run ? 700 + r() * 200 : 520),
  tick: () => inFamily("annonces", () => tone(980, 0.05, { type: "square", gain: 0.03 })),
  go: () => inFamily("annonces", () => beep([523, 784], 0.1, 0.2, 0.08)),
  /** L'horloge vient de sauter : deux coups sourds, plus clairs pour qui y gagne. */
  loss: (mine: boolean) => inFamily("annonces", () => beep(mine ? [247, 165] : [392, 494], 0.12, 0.18, 0.06)),
  /** Un voyant s'allume, plus aigu à chaque fois, ou s'éteint. `near` : 1 à côté, 0 au loin. */
  led: (lit: number, on: boolean, near: number) => inFamily("jeu", () => tone(on ? 1180 + lit * 260 : 620, on ? 0.09 : 0.06, { type: "square", gain: 0.012 + 0.03 * near * near })),
  win: () => inFamily("annonces", () => beep([392, 523, 659, 784, 1047], 0.11, 0.22, 0.075)),
  lose: () => inFamily("annonces", () => beep([392, 349, 311, 262], 0.16, 0.26, 0.07)),
};

const coin = (gain: number): void => [0, 0.09, 0.15, 0.19].forEach((d, i) => tone(3100 - i * 160, 0.1, { type: "sine", gain: gain / (i + 1), delay: d }));

/** Ce qui raconte la manche plutôt que le lieu : réglé avec les annonces, pas avec les bruits. */
const NEWS: ReadonlySet<GameEvent["e"]> = new Set(["stolen", "taken", "dropped", "home", "back", "ready", "opened", "found"]);

/** Ce que fait le lieu tout seul. */
const PLACE: ReadonlySet<GameEvent["e"]> = new Set(["train", "event"]);

/** Le fond de chaque lieu : sous les pas en force, et plus grave qu'eux, pour ne jamais les couvrir. */
export const BEDS: Record<MapId, readonly Layer[]> = {
  // Le vent, et la rue au loin.
  rue: [{ type: "lowpass", pitch: 180, gain: 0.02, sway: 0.09, depth: 0.5 }, { type: "bandpass", pitch: 340, gain: 0.004, sway: 0.05, depth: 0.7 }],
  // La ventilation.
  casino: [{ type: "lowpass", pitch: 130, gain: 0.024 }, { type: "bandpass", pitch: 260, gain: 0.004, sway: 0.13, depth: 0.25 }],
  // Le tunnel qui souffle.
  metro: [{ type: "lowpass", pitch: 110, gain: 0.03, sway: 0.06, depth: 0.45 }, { type: "bandpass", pitch: 210, gain: 0.006, sway: 0.11, depth: 0.5 }],
};

/** Bruits du monde ; `near` : 1 à côté, 0 au loin. `mine` : c'est moi. */
export function hear(e: GameEvent, near: number, mine: boolean): void {
  inFamily(NEWS.has(e.e) ? "annonces" : PLACE.has(e.e) ? "ambiance" : "jeu", () => world(e, near, mine));
}

function world(e: GameEvent, near: number, mine: boolean): void {
  const g = mine ? 1 : near * near;
  switch (e.e) {
    case "fire":
      return g > 0.01 ? gun(e.n, 0.25 + g) : undefined;
    case "swing":
      return void (e.n && noise(0.09, 0.22 * Math.max(0.3, g), 0, e.n === 2 ? 500 : 900));
    case "hit":
      return void (tone(mine ? 210 : 340, 0.09, { type: "triangle", gain: 0.1 * Math.max(0.35, g), slide: 0.6 }), noise(0.05, 0.1 * Math.max(0.3, g), 0, 1300));
    case "down":
      return void beep([330, 247, 165], 0.09, 0.2, 0.08 * Math.max(0.35, g));
    case "smash":
      return void [0, 0.05, 0.11, 0.18].forEach((d, i) => tone(2600 - i * 380 + r() * 200, 0.07, { type: "triangle", gain: 0.05 * Math.max(0.2, g), delay: d }));
    case "switch":
      return noise(0.02, 0.16 * Math.max(0.12, g), 0, 3000);
    case "own":
      // Un câble qui file, puis du verre et du laiton par terre.
      if (e.n === 2) return void (noise(0.42, 0.14 * Math.max(0.3, g), 0, 2600), tone(900, 0.4, { type: "sawtooth", gain: 0.03 * Math.max(0.3, g), slide: 0.4 }));
      if (e.n === 3) return void (noise(0.5, 0.34 * Math.max(0.35, g), 0, 420), [0, 0.04, 0.09, 0.16, 0.25, 0.37].forEach((d, i) => tone(2900 - i * 330 + r() * 260, 0.12, { type: "triangle", gain: 0.055 * Math.max(0.3, g), delay: d })));
      // Un claquement d'ampoules ; puis le grésillement du retour.
      if (e.n) return void [0, 0.07, 0.16].forEach((d) => noise(0.05, 0.12 * Math.max(0.2, g), d, 2200));
      return void ([0, 0.05, 0.12].forEach((d, i) => tone(2100 - i * 420, 0.07, { type: "triangle", gain: 0.06 * Math.max(0.3, g), delay: d })), tone(180, 0.5, { type: "sawtooth", gain: 0.04 * Math.max(0.3, g), slide: 0.3 }));
    case "cut":
      return e.n ? void (tone(220, 0.8, { type: "sawtooth", gain: 0.06, slide: 0.25 }), noise(0.12, 0.16, 0, 900)) : void tone(110, 0.5, { type: "sawtooth", gain: 0.05, slide: 2.2 });
    case "pulse":
      return void (tone(1400, 0.5, { type: "sawtooth", gain: 0.05 * Math.max(0.25, g), slide: 0.12 }), noise(0.25, 0.14 * Math.max(0.25, g), 0.04, 700));
    case "flare":
      return void (noise(0.5, 0.14 * Math.max(0.25, g), 0, 2400), tone(700, 0.35, { type: "sine", gain: 0.05 * g, slide: 1.6 }));
    case "stolen":
      return void beep([784, 988, 784, 988], 0.16, 0.16, 0.055, "square");
    case "taken":
    case "dropped":
      return void beep(e.e === "taken" ? [659, 880] : [660, 440], 0.09, 0.16, 0.06);
    case "home":
      return void (e.n || beep([523, 659, 784], 0.1, 0.2, 0.06));
    case "back":
      return void beep([392, 587], 0.08, 0.16, 0.06);
    case "noise":
      // Une vitrine qu'on force cliquette ; le reste, ce sont des pas.
      if (e.n === 2) return [0, 0.09, 0.15].forEach((d, i) => tone(2100 - i * 320, 0.06, { type: "triangle", gain: 0.035 + near * 0.035, delay: d }));
      // Une porte, une grille qu'on dégage ; un jeton qui tinte.
      if (e.n === 4) return void (noise(0.16, 0.1 + near * 0.2, 0, 260), tone(92, 0.14, { type: "triangle", gain: 0.05 + near * 0.06, slide: 0.7 }));
      if (e.n === 5) return coin(0.03 + near * 0.05);
      return void (say.step(true, 0.6 + near), say.step(true, 0.5 + near, 0.29));
    case "ready":
      return void beep([440, 440, 587], 0.13, 0.18, 0.05);
    case "opened":
      return void (noise(0.22, 0.14, 0, 420), beep([659, 880, 1175], 0.12, 0.2, 0.05));
    case "found":
      return void beep(e.n ? [587, 784, 988] : [330, 294], 0.1, 0.18, 0.05);
    case "alert":
      // Un coup de sifflet.
      return void [0, 0.2].forEach((d) => tone(2350, 0.16, { type: "sine", gain: 0.03 + near * 0.05, slide: 1.08, delay: d }));
    case "toss":
      return coin(0.03 + near * 0.05);
    case "gate": {
      const [to, loud] = [(e.n >> 1) & 3, e.n & 1];
      const k = Math.max(0.15, g);
      if (to === 2) return void [0, 0.04, 0.1, 0.17].forEach((d, i) => noise(0.08, 0.22 * k, d, 1500 - i * 280));
      if (to === 3) return void [0, 0.12].forEach((d) => noise(0.03, 0.14 * k, d, 2300));
      return void (loud ? (noise(0.2, 0.3 * k, 0, 240), tone(84, 0.18, { type: "triangle", gain: 0.12 * k, slide: 0.6 })) : (noise(0.05, 0.05 * k, 0, 900), noise(0.05, 0.04 * k, 0.09, 620)));
    }
    case "slip":
      return noise(0.3, 0.2 * Math.max(0.2, g), 0, 500);
    case "fade":
      // Le courant qui grésille, puis qui tombe.
      if (!e.n) return [0, 0.66, 1.41].forEach((d) => noise(0.09, 0.07, d, 1700));
      return void (noise(0.12, 0.12, 0, 900), tone(110, 0.5, { type: "triangle", gain: 0.07, slide: 0.5 }));
    case "event":
      return void (e.n && beep([440, 554, 659], 0.1, 0.24, 0.06));
    case "train":
      if (e.n === 1) beep([784, 659, 784, 659], 0.32, 0.28, 0.06, "sine");
      else if (e.n === 2 || e.n === 5) noise(1.5, 0.26, 0, 320);
      else if (e.n === 4) beep([988, 988, 988], 0.2, 0.12, 0.03, "square");
      return;
    case "jump":
    case "land":
      return void (g > 0.1 && noise(0.05, 0.06 * g, 0, 600));
    case "slide":
      return void (g > 0.08 && noise(0.36, 0.1 * g, 0, 1100));
  }
}

/** Le cœur : un battement discret, plus rapide quand un vigile approche. */
export class Pulse {
  private at = 0;
  tick(now: number, danger: number): void {
    if (danger < 0.25 || now < this.at) return;
    this.at = now + 980 - danger * 560;
    inFamily("coeur", () => {
      tone(58, 0.12, { type: "sine", gain: 0.07 + danger * 0.07, slide: 0.7 });
      tone(50, 0.12, { type: "sine", gain: 0.05 + danger * 0.05, slide: 0.7, delay: 0.16 });
    });
  }
}
