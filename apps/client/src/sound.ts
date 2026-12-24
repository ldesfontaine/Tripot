/*
 * Sons courts synthétisés à la volée (WebAudio) : aucun fichier, aucune licence. Ici vit le seul mélangeur
 * de la page : chaque son entre dans une famille, les familles dans le volume général, puis un écrêteur doux
 * avant la sortie. Rien d'autre ne touche à la sortie (un test l'interdit), et seul le son de cet onglet change.
 */

export const FAMILIES = ["jeu", "ambiance", "annonces", "coeur", "tour"] as const;
export type Family = (typeof FAMILIES)[number];

export interface SoundSettings {
  /** Volume général, de 0 à 100. */
  master: number;
  /** Coupé par le bouton : le volume reste en mémoire. */
  muted: boolean;
  families: Record<Family, number>;
  /** Fenêtre qui n'est plus au premier plan : rien, seulement « à toi de jouer », ou tout. */
  away: Away;
}
export const AWAY = ["rien", "tour", "tout"] as const;
export type Away = (typeof AWAY)[number];

const KEY = "tripot.son";
/** Avant le mélangeur : seulement « coupé » ou non. */
const OLD_MUTED = "tripot.muted";
/** Volume d'origine de chaque curseur : les sons tels qu'ils ont été équilibrés. Aucun curseur ne les amplifie. */
export const DEFAULT_VOLUME = 100;

const defaults = (): SoundSettings => ({ master: DEFAULT_VOLUME, muted: false, families: { jeu: 100, ambiance: 100, annonces: 100, coeur: 100, tour: 100 }, away: "tour" });
const percent = (v: unknown, fallback: number): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(100, Math.max(0, Math.round(v))) : fallback);

export function loadSettings(store: Pick<Storage, "getItem" | "setItem" | "removeItem">): SoundSettings {
  const s = defaults();
  const raw = store.getItem(KEY);
  if (raw === null) {
    s.muted = store.getItem(OLD_MUTED) === "1";
    if (store.getItem(OLD_MUTED) !== null) {
      store.setItem(KEY, JSON.stringify(s));
      store.removeItem(OLD_MUTED);
    }
    return s;
  }
  try {
    const v = JSON.parse(raw) as (Partial<SoundSettings> & { quietHidden?: unknown }) | null;
    s.master = percent(v?.master, s.master);
    s.muted = v?.muted === true;
    for (const f of FAMILIES) s.families[f] = percent(v?.families?.[f], s.families[f]);
    // Avant : une seule case, « couper quand l'onglet est caché ».
    s.away = AWAY.includes(v?.away as Away) ? (v!.away as Away) : v?.quietHidden === false ? "tout" : "tour";
  } catch {
    // Préférence illisible : réglages d'origine.
  }
  return s;
}

/** L'oreille entend en rapport, pas en différence : le carré du curseur donne une descente régulière. */
export const loudness = (volume: number): number => (volume / 100) ** 2;

/** Sous ce niveau, le signal passe tel quel ; au-dessus, il s'arrondit sans jamais dépasser 1. */
export const KNEE = 0.8;
export function soften(x: number): number {
  const a = Math.abs(x);
  return a <= KNEE ? x : Math.sign(x) * (KNEE + (1 - KNEE) * Math.tanh((a - KNEE) / (1 - KNEE)));
}
/** La courbe d'un WaveShaper s'arrête à ±1 : on divise avant, pour arrondir aussi les sommes bien plus fortes. */
const HEADROOM = 4;

let settings = loadSettings(localStorage);
let ctx: AudioContext | null = null;
let mixer: { buses: Record<Family, GainNode>; master: GainNode; out: AudioNode } | null = null;
let family: Family = "jeu";
const listeners = new Set<() => void>();

export const soundSettings = (): SoundSettings => settings;
export const isMuted = (): boolean => settings.muted || settings.master === 0;

export function onSoundChange(f: () => void): () => void {
  listeners.add(f);
  return () => void listeners.delete(f);
}

const masterGain = (): number => (settings.muted ? 0 : loudness(settings.master));
/** Onglet caché, ou autre fenêtre devant. */
const away = (): boolean => document.hidden || !(document.hasFocus?.() ?? true);
const familyGain = (f: Family): number => (away() && (settings.away === "rien" || (settings.away === "tour" && f !== "tour")) ? 0 : loudness(settings.families[f]));

/** Glisse vers le nouveau volume : un saut net ferait un craquement. */
function apply(): void {
  if (ctx && mixer) {
    const t = ctx.currentTime;
    const glide = (p: AudioParam, v: number) => (p.cancelScheduledValues(t), p.setTargetAtTime(v, t, 0.015));
    glide(mixer.master.gain, masterGain());
    for (const f of FAMILIES) glide(mixer.buses[f].gain, familyGain(f));
  }
  keepBed();
}

function change(next: Partial<SoundSettings>): void {
  settings = { ...settings, ...next };
  localStorage.setItem(KEY, JSON.stringify(settings));
  apply();
  for (const f of listeners) f();
}

/** Toucher au volume général rend le son. */
export const setMaster = (v: number): void => change({ master: percent(v, settings.master), muted: false });
export const setFamily = (f: Family, v: number): void => change({ families: { ...settings.families, [f]: percent(v, settings.families[f]) } });
export const setAway = (v: Away): void => change({ away: v });
/** Valeurs d'origine, sans toucher à « coupé ». */
export const resetSound = (): void => change({ ...defaults(), muted: settings.muted });
/** Couper, ou remettre le volume d'avant ; un curseur resté à zéro repart du volume d'origine. */
export const toggleMute = (): void => change(isMuted() ? { muted: false, master: settings.master || DEFAULT_VOLUME } : { muted: true });

document.addEventListener("visibilitychange", apply);
for (const e of ["focus", "blur"]) globalThis.addEventListener?.(e, apply);

function mix(a: AudioContext): NonNullable<typeof mixer> {
  const master = a.createGain();
  master.gain.value = masterGain();
  const down = a.createGain();
  down.gain.value = 1 / HEADROOM;
  const clip = a.createWaveShaper();
  clip.curve = Float32Array.from({ length: 4097 }, (_, i) => soften((i / 2048 - 1) * HEADROOM));
  master.connect(down).connect(clip).connect(a.destination);
  const buses = Object.fromEntries(
    FAMILIES.map((f) => {
      const g = a.createGain();
      g.gain.value = familyGain(f);
      g.connect(master);
      return [f, g];
    }),
  ) as Record<Family, GainNode>;
  return { buses, master, out: clip };
}

function ac(): AudioContext | null {
  if (isMuted()) return null;
  if (!ctx) {
    ctx = new AudioContext();
    mixer = mix(ctx);
  }
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

/** Les sons lancés par `play` vont dans cette famille. */
export function inFamily(f: Family, play: () => void): void {
  const before = family;
  family = f;
  try {
    play();
  } finally {
    family = before;
  }
}

/** Mesure du niveau réel en sortie, pour les essais (?debug). */
export function meter(): AnalyserNode | null {
  if (!ctx) {
    ctx = new AudioContext();
    mixer = mix(ctx);
  }
  const n = ctx.createAnalyser();
  n.fftSize = 2048;
  mixer!.out.connect(n);
  return n;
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
  o.connect(g).connect(mixer!.buses[family]);
  o.start(t0);
  o.stop(t0 + dur + 0.02);
}

/** Un seul tampon de bruit pour toute la page, relu à une position au hasard. */
let grain: AudioBuffer | null = null;
function grainOf(a: AudioContext): AudioBuffer {
  if (grain) return grain;
  grain = a.createBuffer(1, a.sampleRate * 2, a.sampleRate);
  const d = grain.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return grain;
}

export function noise(dur: number, gain = 0.08, delay = 0, pitch = 1800): void {
  const a = ac();
  if (!a) return;
  const t0 = a.currentTime + delay;
  const src = a.createBufferSource();
  const g = a.createGain();
  const f = a.createBiquadFilter();
  f.type = "bandpass";
  f.frequency.value = pitch;
  src.buffer = grainOf(a);
  g.gain.setValueAtTime(gain, t0);
  g.gain.linearRampToValueAtTime(0, t0 + dur);
  src.connect(f).connect(g).connect(mixer!.buses[family]);
  src.start(t0, Math.random() * 1.2, dur);
}

/** Un fond continu : du bruit filtré, qui respire lentement. */
export interface Layer {
  type: "lowpass" | "bandpass";
  pitch: number;
  gain: number;
  /** Respirations par seconde, et leur part du volume. */
  sway?: number;
  depth?: number;
}
let bedWanted: readonly Layer[] | null = null;
let bed: { layers: readonly Layer[]; stop: () => void } | null = null;

/** Le fond du lieu où l'on est ; null : plus aucun. */
export function ambience(layers: readonly Layer[] | null): void {
  bedWanted = layers;
  keepBed();
}

/** Le fond ne tourne que s'il s'entend : coupé, à zéro ou fenêtre quittée, il s'arrête et ne coûte rien. */
function keepBed(): void {
  const wanted = bedWanted && !isMuted() && familyGain("ambiance") > 0 ? bedWanted : null;
  if (bed?.layers === wanted || (!bed && !wanted)) return;
  bed?.stop();
  bed = null;
  const a = wanted && ac();
  if (!wanted || !a) return;
  const t = a.currentTime;
  const out = a.createGain();
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(1, t + 2);
  out.connect(mixer!.buses.ambiance);
  const running: AudioScheduledSourceNode[] = [];
  for (const l of wanted) {
    const src = a.createBufferSource();
    src.buffer = grainOf(a);
    src.loop = true;
    const f = a.createBiquadFilter();
    f.type = l.type;
    f.frequency.value = l.pitch;
    const g = a.createGain();
    g.gain.value = l.gain;
    src.connect(f).connect(g).connect(out);
    src.start(t, Math.random());
    running.push(src);
    if (!l.sway) continue;
    const slow = a.createOscillator();
    slow.frequency.value = l.sway;
    const part = a.createGain();
    part.gain.value = l.gain * (l.depth ?? 0.4);
    slow.connect(part).connect(g.gain);
    slow.start(t);
    running.push(slow);
  }
  const stop = (): void => {
    const now = a.currentTime;
    out.gain.cancelScheduledValues(now);
    out.gain.setTargetAtTime(0, now, 0.15);
    for (const n of running) n.stop(now + 0.8);
  };
  bed = { layers: wanted, stop };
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
  turn: () => inFamily("tour", () => tone(660, 0.12, { gain: 0.06 })),
  /** La même note, pour une nouvelle qui n'attend rien de moi. */
  notice: () => inFamily("annonces", () => tone(660, 0.12, { gain: 0.06 })),
  bankrupt: () => inFamily("annonces", () => tone(300, 0.9, { type: "sawtooth", gain: 0.06, slide: 0.25 })),
  /** Trois accords de guinguette, le dernier tenu. */
  win: () =>
    inFamily("annonces", () =>
      [[294, 440], [370, 494], [330, 554, 740]].forEach((chord, i) => chord.forEach((f) => tone(f, i === 2 ? 0.9 : 0.22, { type: "triangle", gain: 0.05, delay: [0, 0.2, 0.46][i]! }))),
    ),
  error: () => inFamily("annonces", () => tone(180, 0.15, { type: "square", gain: 0.04 })),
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
  omen: (kind: number, on: boolean) =>
    inFamily("ambiance", () => {
      if (kind === 1) return noise(on ? 1.6 : 0.9, on ? 0.2 : 0.07, 0, on ? 620 : 420);
      if (kind === 2) return on ? (tone(60, 0.5, { gain: 0.4, slide: 0.5, attack: 0.004 }), noise(0.5, 0.3, 0, 300)) : [0, 0.14, 0.3, 0.42, 0.6].forEach((d) => noise(0.06, 0.12, d, 500));
      if (kind === 3) return [0, 0.1, 0.24].forEach((d) => tone(90 - d * 60, 0.12, { type: "triangle", gain: 0.14, delay: d }));
      if (kind === 4) return on ? (tone(150, 0.5, { type: "square", gain: 0.06, slide: 0.3 }), noise(0.05, 0.25, 0, 2600)) : [0, 0.3, 0.42].forEach((d) => noise(0.03, 0.14, d, 2600));
      if (kind === 5) return tone(180, on ? 1 : 0.6, { gain: 0.1, slide: 2.6 });
      if (kind === 6) return [2300, 2900, 3500].forEach((f, k) => tone(f, 0.25, { type: "triangle", gain: 0.03, delay: k * 0.07 }));
      if (kind === 7) return [0, 0.12, 0.24].forEach((d, k) => tone(160 + k * 60, 0.14, { gain: 0.14, slide: 1.9, delay: d }));
      if (kind === 8) return on ? noise(1.4, 0.14, 0, 240) : [0, 0.12, 0.26, 0.4].forEach((d) => tone(420 + (d * 700) % 160, 0.05, { type: "square", gain: 0.05, delay: d }));
      return tone(on ? 240 : 320, on ? 1.1 : 0.7, { gain: 0.14, slide: 0.35 });
    }),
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
  alert: () => inFamily("annonces", () => [0, 0.16, 0.32].forEach((d) => (tone(240, 0.07, { type: "triangle", gain: 0.1, delay: d }), noise(0.03, 0.05, d, 900)))),
};
