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

export function tone(freq: number, dur: number, opts: { type?: OscillatorType; gain?: number; slide?: number; delay?: number } = {}): void {
  const a = ac();
  if (!a) return;
  const t0 = a.currentTime + (opts.delay ?? 0);
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = opts.type ?? "sine";
  o.frequency.setValueAtTime(freq, t0);
  if (opts.slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * opts.slide), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(opts.gain ?? 0.12, t0 + 0.01);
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
  punch: (kb: number) => {
    noise(0.06, 0.12);
    tone(kb > 600 ? 90 : 140, 0.12, { type: "square", gain: 0.07, slide: 0.6 });
  },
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
