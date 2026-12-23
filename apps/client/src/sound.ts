/*
 * Sons courts synthétisés à la volée (WebAudio) : aucun fichier, aucune licence.
 * Coupables d'un clic (bouton haut-parleur), préférence mémorisée.
 */

const KEY = "tripot.muted";
let ctx: AudioContext | null = null;
let muted = localStorage.getItem(KEY) === "1";

export function isMuted(): boolean {
  return muted;
}

export function setMuted(m: boolean): void {
  muted = m;
  localStorage.setItem(KEY, m ? "1" : "0");
}

function ac(): AudioContext | null {
  if (muted) return null;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

export function tone(freq: number, dur: number, opts: { type?: OscillatorType; gain?: number; slide?: number; delay?: number; attack?: number } = {}): void {
  const a = ac();
  if (!a) return;
  const t0 = a.currentTime + (opts.delay ?? 0);
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = opts.type ?? "sine";
  o.frequency.setValueAtTime(freq, t0);
  if (opts.slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * opts.slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(opts.gain ?? 0.12, t0 + (opts.attack ?? 0.01));
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(a.destination);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

/** Un seul tampon de bruit pour toute la page, relu à une position au hasard. */
let grain: AudioBuffer | null = null;

export function noise(dur: number, gain = 0.08, delay = 0, pitch = 1800): void {
  const a = ac();
  if (!a) return;
  if (!grain) {
    grain = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
    const d = grain.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const t0 = a.currentTime + delay;
  const src = a.createBufferSource();
  const g = a.createGain();
  const f = a.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = pitch;
  src.buffer = grain;
  g.gain.setValueAtTime(gain, t0);
  g.gain.linearRampToValueAtTime(0, t0 + dur);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t0, Math.random() * 1.2, dur);
}

export const sfx = {
  /** Dés secoués dans la main. */
  dice: () => [0, 0.07, 0.15, 0.26].forEach((d) => noise(0.05, 0.06, d)),
  /** Un dé qui tape la table : plus le choc est fort, plus il est grave et sonore. */
  knock: (force: number) => {
    const k = Math.min(1, force / 7);
    tone(330 - k * 120 + Math.random() * 30, 0.05, { type: "triangle", gain: 0.02 + k * 0.09, slide: 0.5 });
    noise(0.025, 0.03 + k * 0.09);
  },
  step: () => tone(520 + Math.random() * 60, 0.05, { type: "triangle", gain: 0.05 }),
  /** Des billets qu'on compte, puis une pièce qui se pose. */
  coin: () => {
    [0, 0.06, 0.12].forEach((d) => noise(0.045, 0.07, d, 3200));
    tone(1510, 0.22, { gain: 0.035, delay: 0.17 });
    tone(2264, 0.16, { gain: 0.018, delay: 0.17 });
  },
  pay: () => tone(330, 0.18, { type: "triangle", gain: 0.08, slide: 0.7 }),
  build: () => {
    tone(140, 0.12, { type: "square", gain: 0.06 });
    tone(220, 0.1, { type: "triangle", gain: 0.06, delay: 0.08 });
  },
  card: () => noise(0.18, 0.05),
  jail: () => tone(440, 0.5, { type: "sawtooth", gain: 0.05, slide: 0.4 }),
  turn: () => tone(660, 0.12, { gain: 0.06 }),
  bankrupt: () => tone(300, 0.9, { type: "sawtooth", gain: 0.06, slide: 0.25 }),
  /** Trois accords de guinguette, le dernier tenu. */
  win: () =>
    [[294, 440], [370, 494], [330, 554, 740]].forEach((chord, i) => chord.forEach((f) => tone(f, i === 2 ? 0.9 : 0.22, { type: "triangle", gain: 0.05, delay: [0, 0.2, 0.46][i]! }))),
  error: () => tone(180, 0.15, { type: "square", gain: 0.04 }),
  // TheStick
  /** Coup porté : 0 un claquement sec, 1 un choc sourd, 2 une masse qui part. Le grave monte avec la force. */
  punch: (level: 0 | 1 | 2) => {
    const v = 1 + (Math.random() - 0.5) * 0.12;
    if (level === 0) {
      // Trois couches, même pour le plus petit : le claquement, la chair, et un peu de grave.
      noise(0.022, 0.24, 0, 2600);
      tone(200 * v, 0.07, { type: "triangle", gain: 0.2, slide: 0.4, attack: 0.002 });
      tone(92 * v, 0.1, { gain: 0.2, slide: 0.5, attack: 0.002 });
      return;
    }
    if (level === 1) {
      tone(118 * v, 0.17, { gain: 0.36, slide: 0.38, attack: 0.002 });
      tone(240 * v, 0.045, { type: "square", gain: 0.08, slide: 0.5, attack: 0.002 });
      noise(0.045, 0.3, 0, 1500);
      noise(0.11, 0.2, 0.005, 320);
      return;
    }
    tone(84 * v, 0.34, { gain: 0.5, slide: 0.36, attack: 0.002 });
    tone(170 * v, 0.07, { type: "square", gain: 0.13, slide: 0.4, attack: 0.002 });
    noise(0.035, 0.42, 0, 3000);
    noise(0.2, 0.34, 0.004, 260);
    noise(0.3, 0.1, 0.05, 900);
  },
  /** Il s'envole pour de bon : le souffle du départ. */
  launch: () => {
    tone(52, 0.7, { gain: 0.5, slide: 0.55, attack: 0.004 });
    noise(0.5, 0.26, 0, 420);
    noise(0.7, 0.1, 0.06, 1500);
  },
  /** Lâché après l'arrêt, le corps fend l'air. */
  fly: (force: number) => noise(0.1 + force * 0.16, 0.05 + force * 0.13, 0, 700 + force * 700),
  /** Un corps qui cogne le décor. */
  thud: (force: number) => {
    tone(100, 0.12, { gain: 0.1 + force * 0.18, slide: 0.45, attack: 0.002 });
    noise(0.07, 0.08 + force * 0.14, 0, 380);
  },
  /** Un objet empoigné. */
  pick: () => (tone(310, 0.06, { type: "triangle", gain: 0.12, slide: 1.6, attack: 0.002 }), noise(0.03, 0.09, 0, 2100)),
  /** Un événement s'annonce, ou arrive (`on`) : un son par numéro, voir hazards.ts. */
  omen: (kind: number, on: boolean) => {
    if (kind === 1) return noise(on ? 1.6 : 0.9, on ? 0.2 : 0.07, 0, on ? 620 : 420);
    if (kind === 2) return on ? (tone(60, 0.5, { gain: 0.4, slide: 0.5, attack: 0.004 }), noise(0.5, 0.3, 0, 300)) : [0, 0.14, 0.3, 0.42, 0.6].forEach((d) => noise(0.06, 0.12, d, 500));
    if (kind === 3) return [0, 0.1, 0.24].forEach((d) => tone(90 - d * 60, 0.12, { type: "triangle", gain: 0.14, delay: d }));
    if (kind === 4) return on ? (tone(150, 0.5, { type: "square", gain: 0.06, slide: 0.3 }), noise(0.05, 0.25, 0, 2600)) : [0, 0.3, 0.42].forEach((d) => noise(0.03, 0.14, d, 2600));
    if (kind === 5) return tone(180, on ? 1 : 0.6, { gain: 0.1, slide: 2.6 });
    if (kind === 6) return [2300, 2900, 3500].forEach((f, k) => tone(f, 0.25, { type: "triangle", gain: 0.03, delay: k * 0.07 }));
    if (kind === 7) return [0, 0.12, 0.24].forEach((d, k) => tone(160 + k * 60, 0.14, { gain: 0.14, slide: 1.9, delay: d }));
    if (kind === 8) return on ? noise(1.4, 0.14, 0, 240) : [0, 0.12, 0.26, 0.4].forEach((d) => tone(420 + (d * 700) % 160, 0.05, { type: "square", gain: 0.05, delay: d }));
    return tone(on ? 240 : 320, on ? 1.1 : 0.7, { gain: 0.14, slide: 0.35 });
  },
  /** Une dalle qui cède. */
  shatter: () => {
    noise(0.12, 0.3, 0, 3400);
    noise(0.35, 0.16, 0.03, 1300);
    [2100, 2700, 1700].forEach((f, k) => tone(f, 0.09, { type: "triangle", gain: 0.05, delay: 0.02 + k * 0.03 }));
  },
  throw: () => noise(0.12, 0.09, 0, 1100),
  /** Un bras qui fend l'air ; plus l'arme est lourde, plus c'est grave. */
  swing: (heavy: boolean) => noise(heavy ? 0.13 : 0.07, heavy ? 0.05 : 0.03, 0, heavy ? 700 : 1500),
  land: (force: number) => noise(0.05, 0.02 + force * 0.05, 0, 420),
  ko: () => {
    noise(0.35, 0.08);
    tone(880, 0.5, { type: "triangle", gain: 0.06, slide: 0.3, delay: 0.05 });
  },
  bow: (power: number) => tone(300 + power * 6, 0.18, { type: "triangle", gain: 0.06, slide: 1.8 }),
  boom: () => {
    noise(0.5, 0.16);
    tone(70, 0.5, { type: "sawtooth", gain: 0.07, slide: 0.5 });
  },
  slip: () => tone(900, 0.4, { type: "sine", gain: 0.06, slide: 0.3 }),
  /** Coup paré : deux casseroles. */
  clang: () => [1240, 1870].forEach((f) => tone(f, 0.14, { type: "triangle", gain: 0.045 })),
  /** Poulet en plastique. */
  squeak: () => {
    tone(980, 0.09, { type: "square", gain: 0.035, slide: 1.5 });
    tone(1450, 0.16, { type: "square", gain: 0.035, slide: 0.55, delay: 0.09 });
  },
  swap: () => [520, 780, 1170].forEach((f, k) => tone(f, 0.12, { type: "triangle", gain: 0.05, delay: k * 0.05 })),
  bounce: () => tone(210, 0.2, { type: "sine", gain: 0.09, slide: 2.3 }),
  /** Un événement approche : trois petits coups de bois, comme au théâtre. */
  alert: () => [0, 0.16, 0.32].forEach((d) => (tone(240, 0.07, { type: "triangle", gain: 0.1, delay: d }), noise(0.03, 0.05, d, 900))),
};
