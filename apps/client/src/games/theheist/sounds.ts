import type { GameEvent } from "@tripot/shared/theheist";
import { noise, tone } from "../../sound.js";

/*
 * Tout est synthétisé. Les pas et le scanner d'abord : ce sont eux qui renseignent. Puis un battement
 * qui s'accélère quand le danger est tout près.
 */

const r = Math.random;

export const say = {
  swap: () => (tone(300, 0.1, { type: "sine", gain: 0.08, slide: 1.8 }), noise(0.05, 0.1, 0.05, 1600)),
  reveal: () => (tone(520, 0.12, { type: "sine", gain: 0.07, slide: 0.6 }), noise(0.06, 0.08, 0, 2200)),
  nope: () => tone(170, 0.09, { type: "square", gain: 0.03 }),
  jump: () => noise(0.05, 0.06, 0, 900),
  land: (n: number) => noise(0.06, Math.min(0.2, 0.05 + n * 0.02), 0, 420),
  slide: () => noise(0.42, 0.13, 0, 1100),
  search: () => [0, 0.09, 0.2].forEach((d) => noise(0.02, 0.09, d, 3600)),
  smoke: () => noise(0.8, 0.16, 0, 700),
  decoy: () => (tone(660, 0.09, { type: "triangle", gain: 0.06, slide: 1.3 }), tone(880, 0.12, { type: "triangle", gain: 0.05, delay: 0.09 })),
  empty: () => [0, 0.07].forEach((d) => tone(210, 0.05, { type: "square", gain: 0.03, delay: d })),
  scan: () => tone(500, 0.55, { type: "sine", gain: 0.07, slide: 2.6 }),
  grab: () => noise(0.12, 0.12, 0, 1500),
  step: (run: boolean, gain = 1) => noise(0.025, (run ? 0.055 : 0.022) * gain, 0, run ? 700 + r() * 200 : 520),
  tick: () => tone(980, 0.05, { type: "square", gain: 0.03 }),
  go: () => [523, 784].forEach((f, i) => tone(f, 0.2, { type: "triangle", gain: 0.08, delay: i * 0.1 })),
  win: () => [392, 523, 659, 784, 1047].forEach((f, i) => tone(f, i === 4 ? 0.6 : 0.16, { type: "triangle", gain: 0.075, delay: i * 0.11 })),
  lose: () => [392, 349, 311, 262].forEach((f, i) => tone(f, i === 3 ? 0.6 : 0.2, { type: "triangle", gain: 0.07, delay: i * 0.16 })),
};

/** Bruits du monde ; `near` : 1 à côté, 0 au loin. `mine` : cela me concerne. */
export function hear(e: GameEvent, near: number, mine: boolean): void {
  const g = mine ? 1 : near * near;
  switch (e.e) {
    case "beam":
      if (g < 0.03) return;
      tone(1500, 0.13, { type: "sawtooth", gain: 0.05 * g, slide: 0.35 });
      return noise(0.05, 0.12 * g, 0, 4200);
    case "unmask":
      [880, 660].forEach((f, i) => tone(f, 0.16, { type: "square", gain: 0.05 * Math.max(0.4, g), delay: i * 0.1 }));
      return;
    case "wrong":
      [240, 180, 130].forEach((f, i) => tone(f, 0.16, { type: "sawtooth", gain: 0.055 * Math.max(0.35, g), delay: i * 0.12 }));
      return;
    case "caught":
      [330, 262, 196].forEach((f, i) => tone(f, 0.2, { type: "triangle", gain: 0.09, delay: i * 0.12 }));
      return noise(0.08, 0.14, 0, 1200);
    case "loot":
      [1319, 1568].forEach((f, i) => tone(f, 0.22, { type: "sine", gain: 0.05, delay: i * 0.08 }));
      return;
    case "deliver":
      [659, 784, 988, 1319].forEach((f, i) => tone(f, 0.18, { type: "triangle", gain: 0.07, delay: i * 0.07 }));
      return;
    case "goal":
      return say.win();
    case "scanned":
      return void tone(1200, 0.3, { type: "sine", gain: 0.07, slide: 0.5 });
    case "ping":
      return void tone(700, 0.4, { type: "sine", gain: 0.05 * Math.max(0.3, g), slide: 1.8 });
    case "noise":
      // Une vitrine qu'on force cliquette ; le reste, ce sont des pas.
      if (e.n === 2) return [0, 0.09, 0.15].forEach((d, i) => tone(2100 - i * 320, 0.06, { type: "triangle", gain: 0.035 + near * 0.035, delay: d }));
      return say.step(true, 0.6 + near);
    case "missed":
      return void (g > 0.05 && noise(0.14, 0.1 * g, 0, 1800));
    case "slip":
      return noise(0.3, 0.2 * Math.max(0.2, g), 0, 500);
    case "event":
      if (e.n) [440, 554, 659].forEach((f, i) => tone(f, 0.24, { type: "triangle", gain: 0.06, delay: i * 0.1 }));
      return;
    case "train":
      if (e.n === 1) [784, 659, 784, 659].forEach((f, i) => tone(f, 0.28, { type: "sine", gain: 0.06, delay: i * 0.32 }));
      else if (e.n === 2 || e.n === 5) noise(1.5, 0.26, 0, 320);
      else if (e.n === 4) [988, 988, 988].forEach((f, i) => tone(f, 0.12, { type: "square", gain: 0.03, delay: i * 0.2 }));
      return;
    case "jump":
    case "land":
      return void (g > 0.1 && noise(0.05, 0.06 * g, 0, 600));
    case "slide":
      return void (g > 0.08 && noise(0.36, 0.1 * g, 0, 1100));
    case "smoke":
      return void (g > 0.05 && noise(0.8, 0.14 * g, 0, 700));
  }
}

/** Le cœur : un battement discret, plus rapide quand un vigile approche. */
export class Pulse {
  private at = 0;
  tick(now: number, danger: number): void {
    if (danger < 0.25 || now < this.at) return;
    this.at = now + 980 - danger * 560;
    tone(58, 0.12, { type: "sine", gain: 0.07 + danger * 0.07, slide: 0.7 });
    tone(50, 0.12, { type: "sine", gain: 0.05 + danger * 0.05, slide: 0.7, delay: 0.16 });
  }
}
