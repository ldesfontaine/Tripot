import { PROPS, type GameEvent, type Power } from "@tripot/shared/bernards";
import { noise, tone } from "../../sound.js";

/*
 * Tout est synthétisé. Les bruits d'abord (chaque objet tinte selon sa matière), puis une petite basse
 * qui marche sur la pointe des pieds : elle accélère quand on nous regarde, et court quand on nous court après.
 */

const at = Math.random;

/** Timbre d'une coquille qu'on pose ou qu'on cogne : plus c'est gros, plus c'est grave. */
function clonk(k: number, gain = 1): void {
  const size = PROPS[k]?.size ?? 1;
  const f = 900 / (size + 0.6);
  tone(f * (0.95 + at() * 0.1), 0.1 + size * 0.03, { type: "triangle", gain: 0.09 * gain, slide: 0.7 });
  tone(f * 2.4, 0.05, { type: "sine", gain: 0.03 * gain });
  noise(0.03 + size * 0.015, 0.09 * gain, 0, 2600 / size);
}

const POWER: Record<Power, (k: number) => void> = {
  clang: (k) => {
    const f = 1500 / (PROPS[k]!.size + 1);
    for (const [r, g] of [[1, 0.082], [2.76, 0.045], [5.4, 0.025]] as const) tone(f * r, 0.75, { type: "triangle", gain: g, slide: 0.985 });
    noise(0.06, 0.12, 0, 3000);
  },
  danse: () => [0, 0.16, 0.32, 0.48, 0.64, 0.8, 0.96, 1.12].forEach((d, i) => (tone([523, 659, 784, 659, 587, 740, 880, 740][i]!, 0.13, { type: "square", gain: 0.035, delay: d }), i % 2 === 0 && tone(110, 0.12, { type: "triangle", gain: 0.1, delay: d, slide: 0.6 }))),
  charme: () => [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.5, { type: "sine", gain: 0.05, delay: i * 0.09 })),
  jet: () => {
    noise(0.75, 0.24, 0, 900);
    tone(240, 0.6, { type: "sawtooth", gain: 0.05, slide: 2.6 });
  },
  flash: () => {
    tone(2400, 0.4, { type: "sine", gain: 0.06, slide: 0.25 });
    noise(0.08, 0.16, 0, 6000);
  },
  fumee: () => noise(0.9, 0.16, 0, 500),
  flaque: () => [0, 0.05, 0.11, 0.18].forEach((d) => tone(500 + at() * 700, 0.08, { type: "sine", gain: 0.06, delay: d, slide: 1.7 })),
  essorage: () => {
    for (let i = 0; i < 22; i++) tone(85 + (i % 2) * 20, 0.1, { type: "square", gain: 0.04, delay: i * 0.13 });
    tone(180, 2.7, { type: "sawtooth", gain: 0.025, slide: 2.4 });
  },
};

export const say = {
  enter: (k: number) => {
    tone(320, 0.1, { type: "sine", gain: 0.08, slide: 1.9 });
    setTimeout(() => clonk(k), 60);
  },
  leave: () => tone(520, 0.13, { type: "sine", gain: 0.08, slide: 1.8 }),
  power: (k: number) => POWER[PROPS[k]!.power](k),
  duck: (k: number) => clonk(k, 0.6),
  tooBig: () => {
    tone(150, 0.12, { type: "square", gain: 0.05 });
    tone(120, 0.18, { type: "square", gain: 0.05, delay: 0.1 });
  },
  pinch: () => {
    noise(0.025, 0.2, 0, 4200);
    noise(0.025, 0.16, 0.06, 3600);
  },
  home: (families: number) => {
    const n = Math.min(7, 2 + Math.floor(Math.log2(Math.max(1, families))));
    [523, 659, 784, 1047, 1319, 1568, 2093].slice(0, n).forEach((f, i) => tone(f, 0.22, { type: "triangle", gain: 0.075, delay: i * 0.07 }));
  },
  grow: () => [196, 262, 330, 392, 523, 659].forEach((f, i) => tone(f, 0.28, { type: "square", gain: 0.035, delay: i * 0.08, slide: 1.06 })),
  bump: () => {
    tone(130, 0.14, { type: "square", gain: 0.09, slide: 0.6 });
    noise(0.05, 0.16, 0, 1400);
  },
  dive: () => {
    tone(420, 0.28, { type: "sine", gain: 0.08, slide: 0.35 });
    noise(0.12, 0.07, 0.05, 500);
    tone(180, 0.22, { type: "sine", gain: 0.08, slide: 2.6, delay: 0.3 });
  },
  signal: () => [0, 0.09, 0.18].forEach((d) => noise(0.03, 0.2, d, 3800)),
  step: (size: number, soft: boolean) => noise(0.02, soft ? 0.018 : 0.03 + size * 0.008, 0, 2400 / (1 + size * 0.5)),
  /** « Hein ? » : une voix sans mots, montante. */
  doubt: (seed: number, gain: number) => {
    const f = 170 + (seed % 5) * 28;
    tone(f, 0.12, { type: "sawtooth", gain: 0.05 * gain, slide: 1.1 });
    tone(f * 1.15, 0.24, { type: "sawtooth", gain: 0.055 * gain, slide: 1.5, delay: 0.13 });
  },
  over: () => [392, 523, 659, 784, 659, 784, 1047].forEach((f, i) => tone(f, i === 6 ? 0.9 : 0.18, { type: "triangle", gain: 0.07, delay: i * 0.14 })),
  dawn: () => [784, 988, 880, 1318].forEach((f, i) => tone(f, 0.4, { type: "sine", gain: 0.05, delay: i * 0.2 })),
};

/** Bruits du monde, atténués par la distance (0 à 1). */
export function hear(e: GameEvent, near: number): void {
  const g = near * near;
  if (g < 0.03) return;
  const voice = (from: number, slide: number, dur: number, delay = 0) => tone(from * (0.9 + ((e.h * 7) % 5) * 0.06), dur, { type: "sawtooth", gain: 0.07 * g, slide, delay });
  switch (e.e) {
    case "scream":
      voice(700, 1.7, 0.55);
      voice(740, 0.7, 0.4, 0.5);
      break;
    case "bark":
      voice(260, 0.6, 0.09);
      voice(280, 0.6, 0.11, 0.17);
      break;
    case "love":
      voice(240, 1.35, 0.3);
      voice(300, 0.8, 0.35, 0.3);
      break;
    case "startled":
      voice(420, 1.9, 0.14);
      break;
    case "spotted":
      voice(280, 1.8, 0.16);
      voice(420, 1.1, 0.3, 0.15);
      break;
    case "reach":
      voice(200, 1.6, 0.3);
      break;
    case "trip":
    case "slip":
    case "miss":
    case "knock":
    case "dumped":
    case "slippery":
      tone(980, 0.34, { type: "sine", gain: 0.07 * g, slide: 0.3 });
      noise(0.12, 0.26 * g, 0.3, 420);
      tone(82, 0.16, { type: "triangle", gain: 0.15 * g, delay: 0.3, slide: 0.6 });
      voice(230, 0.6, 0.3, 0.45);
      break;
    case "pinched":
      voice(520, 1.9, 0.2);
      voice(560, 0.8, 0.25, 0.2);
      break;
    case "kick":
      tone(140, 0.12, { type: "triangle", gain: 0.2 * g, slide: 0.5 });
      noise(0.04, 0.2 * g, 0, 1600);
      break;
    case "caught":
      tone(300, 1.3, { type: "sine", gain: 0.066 * g, slide: 3.2 });
      break;
    case "splash":
      noise(0.5, 0.2 * g, 0, 1100);
      noise(0.35, 0.12 * g, 0.12, 2600);
      break;
    case "crush":
      for (let i = 0; i < 6; i++) noise(0.05, 0.22 * g, i * 0.045, 700 + at() * 1800);
      break;
    case "missing":
      voice(230, 1.4, 0.22);
      voice(230, 1.7, 0.3, 0.32);
      break;
    case "shrug":
      voice(210, 0.8, 0.16);
      break;
    case "sat":
      noise(0.06, 0.12 * g, 0, 600);
      voice(180, 0.75, 0.35, 0.05);
      break;
    case "locked":
      noise(0.03, 0.2 * g, 0, 2400);
      break;
    case "putback":
      noise(0.05, 0.12 * g, 0, 900);
      break;
    case "patrol":
      for (let i = 0; i < 4; i++) tone(i % 2 ? 620 : 820, 0.24, { type: "square", gain: 0.03, delay: i * 0.24 });
      break;
    case "thunder":
      noise(1.6, 0.3, 0, 160);
      break;
    case "music":
      POWER.danse(0);
      break;
  }
}

/** La basse sur la pointe des pieds. `danger` : 0 tranquille, 1 on doute, 2 on court. */
export class Sneak {
  private step = 0;
  private next = 0;
  private bar = 0;
  on = localStorage.getItem("tripot.bernards.musique") !== "0";

  toggle(): boolean {
    this.on = !this.on;
    localStorage.setItem("tripot.bernards.musique", this.on ? "1" : "0");
    return this.on;
  }

  tick(now: number, danger: number, night: number): void {
    if (!this.on || now < this.next) return;
    const tempo = [265, 215, 150][danger]!;
    if (now - this.next > 1000) this.next = now;
    this.next += tempo;
    const root = [98, 110, 87.3][night % 3]!;
    // Mineur, deux phrases qui se répondent, un silence sur le dernier temps.
    const line = this.bar % 4 === 3 ? [0, 3, 5, 6, 7, 10, 12, -1] : this.bar % 2 ? [0, -1, 7, 6, 5, -1, 3, -1] : [0, -1, 3, -1, 5, -1, 7, -1];
    const n = line[this.step % 8]!;
    if (n >= 0) tone(root * 2 ** (n / 12), 0.16, { type: "triangle", gain: 0.055, slide: 0.94 });
    if (danger > 0 && this.step % 2) noise(0.02, 0.028, 0, 7000);
    if (danger > 1 && this.step % 4 === 0) tone(62, 0.12, { type: "sine", gain: 0.09, slide: 0.6 });
    if (danger === 0 && this.step % 16 === 12) tone(root * 8 * 2 ** (((this.bar * 5) % 12) / 12), 0.1, { type: "sine", gain: 0.014 });
    if (++this.step % 8 === 0) this.bar++;
  }
}
