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

function tone(freq: number, dur: number, opts: { type?: OscillatorType; gain?: number; slide?: number; delay?: number } = {}): void {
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

function noise(dur: number, gain = 0.08, delay = 0): void {
  const a = ac();
  if (!a) return;
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length);
  const src = a.createBufferSource();
  const g = a.createGain();
  const f = a.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = 1800;
  src.buffer = buf;
  g.gain.value = gain;
  src.connect(f).connect(g).connect(a.destination);
  src.start(a.currentTime + delay);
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
  coin: () => {
    tone(988, 0.08, { type: "square", gain: 0.04 });
    tone(1319, 0.16, { type: "square", gain: 0.04, delay: 0.07 });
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
  win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.25, { type: "triangle", gain: 0.07, delay: i * 0.12 })),
  error: () => tone(180, 0.15, { type: "square", gain: 0.04 }),
  // TheStick
  punch: (kb: number) => {
    noise(0.06, 0.12);
    tone(kb > 600 ? 90 : 140, 0.12, { type: "square", gain: 0.07, slide: 0.6 });
  },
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
};
