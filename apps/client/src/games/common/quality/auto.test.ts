import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Rung } from "./governor.js";

/*
 * Toute la chaîne, sans écran ni carte : le choix du joueur, l'horloge de la carte, l'écran qui se découvre, le cran et la taille appliqués, le souvenir.
 * La fausse carte met `fixed` ms, plus `per` par million de pixels pesés.
 */
const store = new Map<string, string>();
const heard = new EventTarget();
vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
vi.stubGlobal("location", { search: "" });
const screen = { width: 1440, height: 900, availLeft: 0, availTop: 0 };
vi.stubGlobal("window", Object.assign(heard, { devicePixelRatio: 2, screen }));
const page = Object.assign(new EventTarget(), { hidden: false, hasFocus: () => true, createElement: () => ({ style: {}, getContext: () => ({ drawImage() {} }), animate: () => ({ finished: Promise.resolve() }), remove() {} }) });
vi.stubGlobal("document", page);
const { AutoQuality } = await import("./auto.js");
const { announce } = await import("../cadence.js");
type Auto = InstanceType<typeof AutoQuality>;

const RUNGS: readonly Rung[] = [
  { weight: 1.2, floor: 2_200_000, blind: 2_600_000 },
  { weight: 1.12, floor: 1_600_000, blind: 2_100_000 },
  { weight: 1, floor: 0, blind: 1_300_000 },
];
interface Card {
  name: string;
  fixed: number;
  per: number;
  /** Le navigateur dit-il le temps de la carte ? */
  mute?: boolean;
}
const LAPTOP: Card = { name: "ANGLE (AMD, AMD Radeon Graphics (radeonsi), OpenGL 4.6)", fixed: 1.4, per: 2.1 };
const HIDDEN: Card = { ...LAPTOP, name: "ANGLE (AMD, Radeon R9 200 Series)" };

const open: Auto[] = [];
/** Une scène ouverte dans une page de 1440 × 900 sur une dalle deux fois plus fine. */
class Bench {
  readonly sets: { rung: number; pixels: number; clean: boolean }[] = [];
  readonly auto: Auto;
  t = 0;
  constructor(private readonly card: Card, private hz = 120, faded = false) {
    let asked = 0;
    const gl = {
      canvas: { width: 1, height: 1, after() {} },
      RENDERER: 1,
      QUERY_RESULT: 2,
      QUERY_RESULT_AVAILABLE: 3,
      getExtension: (n: string) => (n === "WEBGL_debug_renderer_info" ? { UNMASKED_RENDERER_WEBGL: 1 } : n.startsWith("EXT_disjoint") && !card.mute ? { TIME_ELAPSED_EXT: 4, GPU_DISJOINT_EXT: 5 } : null),
      getParameter: (p: number) => (p === 1 ? card.name : false),
      createQuery: () => ({}),
      beginQuery: () => void (asked = this.ms),
      endQuery() {},
      deleteQuery() {},
      getQueryParameter: (_: unknown, p: number) => (p === 3 ? true : asked * 1e6),
    };
    this.auto = new AutoQuality(
      {
        rungs: RUNGS,
        key: "essai.auto",
        oldKey: "essai.cran",
        density: 2,
        humble: 2,
        room: () => ({ w: 1440, h: 900 }),
        set: (rung, pixels, clean) => (this.sets.push({ rung, pixels: Math.round(pixels), clean }), Math.round(pixels)),
        ...(faded && { redraw: () => {}, warm: () => {} }),
      },
      gl as unknown as WebGL2RenderingContext,
    );
    open.push(this.auto);
    this.auto.read();
  }
  get ms(): number {
    const { rung, pixels } = this.sets.at(-1)!;
    return this.card.fixed + (this.card.per * RUNGS[rung]!.weight * pixels) / 1e6;
  }
  /** Joue `sec` secondes à la cadence choisie. */
  play(sec: number, quiet = true): this {
    const { auto } = this;
    const end = this.t + sec * 1000;
    let last = this.t;
    while (this.t < end) {
      this.t += Math.max(1, Math.ceil((this.ms * this.hz) / 1000 - 0.01)) * (1000 / this.hz);
      if (!auto.cadence.due(this.t)) continue;
      auto.step(this.t, { dt: this.t - last, paced: true, whole: true, quiet, cpu: 1 });
      auto.clock.around(() => {});
      last = this.t;
    }
    return this;
  }
  /** La fenêtre passe sur cet écran, à `left` du premier. */
  move(hz: number, left: number): this {
    this.hz = hz;
    screen.availLeft = left;
    return this;
  }
  get now(): { rung: number; pixels: number; clean: boolean } {
    return this.sets.at(-1)!;
  }
}

describe("la qualité automatique, de bout en bout", () => {
  beforeEach(() => (store.clear(), (screen.availLeft = 0)));
  afterEach(() => open.splice(0).forEach((a) => a.dispose()));

  it("une puce intégrée, premier lancement : fine en quelques secondes, à la moitié du temps ; le nom de la carte n'y change rien", () => {
    const ends = [LAPTOP, HIDDEN].map((card) => new Bench(card).play(8));
    for (const b of ends) {
      expect(b.now.rung).toBe(0);
      expect(b.now.clean).toBe(true);
      expect(b.now.pixels).toBeGreaterThan(2_200_000);
      expect(b.ms).toBeGreaterThan(7);
      expect(b.ms).toBeLessThan(9.4);
      expect(b.auto.level).toBe("haute");
    }
    expect(ends[0]!.now.pixels / ends[1]!.now.pixels).toBeCloseTo(1, 0);
  });

  it("la fois suivante part de ce qui a été trouvé, et n'y touche plus", () => {
    const first = new Bench(LAPTOP).play(20);
    expect(store.get("essai.cran")).toBe("0");
    const again = new Bench(LAPTOP);
    expect(again.now.rung).toBe(first.now.rung);
    expect(again.now.pixels / first.now.pixels).toBeCloseTo(1, 2);
    const before = again.sets.length;
    again.play(60);
    expect(again.sets.length).toBe(before);
    // Un souvenir abîmé ne casse rien.
    store.set("essai.auto", "{oups");
    expect(new Bench(LAPTOP).play(8).now.rung).toBe(0);
  });

  it("la limite d'images change : la taille suit d'un coup, sans tout recommencer ; le même réglage relu ne change rien", () => {
    const b = new Bench(LAPTOP).play(20);
    const at60 = b.now.pixels;
    const n = b.sets.length;
    b.auto.read();
    expect(b.now.pixels).toBe(at60);
    b.sets.length = n;
    store.set("tripot.images", "120");
    announce();
    expect(b.now.pixels * RUNGS[b.now.rung]!.weight).toBeLessThan(at60 * 1.2 * 0.65);
    b.play(10);
    expect(b.ms).toBeGreaterThan(8.33 * 0.36);
    expect(b.ms).toBeLessThan(8.33 * 0.68);
    store.set("tripot.images", "60");
    announce();
    b.play(10);
    expect(b.now.pixels / at60).toBeGreaterThan(0.85);
  });

  it("un écran rapide, découvert après coup : sans limite, la carte garde la moitié du temps de cet écran-là ; retrouvé d'emblée la fois suivante", () => {
    store.set("tripot.images", "sans limite");
    const b = new Bench(LAPTOP).play(15);
    expect(b.auto.cadence.budget).toBeCloseTo(1000 / 120, 1);
    expect(b.ms).toBeLessThan(8.33 * 0.68);
    const again = new Bench(LAPTOP);
    const n = again.sets.length;
    again.play(20);
    expect(again.sets.length).toBe(n);
  });

  it("trois écrans, 120, 60 et 144 Hz : la moitié du temps d'une image sur chacun, en un ou deux changements", () => {
    const b = new Bench(LAPTOP).play(20);
    for (const [hz, left, beat] of [[144, 1440, 1000 / 72], [60, 3360, 1000 / 60], [120, 0, 1000 / 60], [60, 3360, 1000 / 60], [144, 1440, 1000 / 72]] as const) {
      const n = b.sets.length;
      b.move(hz, left).play(15);
      expect(b.auto.cadence.budget, `${hz} Hz`).toBeCloseTo(beat, 1);
      expect(b.ms / beat, `${hz} Hz`).toBeGreaterThan(0.38);
      expect(b.ms / beat, `${hz} Hz`).toBeLessThan(0.66);
      expect(b.now.rung).toBe(0);
      expect(b.sets.length - n, `${hz} Hz`).toBeLessThanOrEqual(3);
    }
    // Sans limite, l'écran le plus lent laisse deux fois plus de temps que le premier.
    store.set("tripot.images", "sans limite");
    announce();
    b.move(120, 0).play(15);
    expect(b.auto.cadence.budget).toBeCloseTo(1000 / 120, 1);
    b.move(60, 3360).play(15);
    expect(b.auto.cadence.budget).toBeCloseTo(1000 / 60, 1);
  });

  it("sans carte, ou en « Mode économie » : le plus léger, pour de bon", () => {
    const none = new Bench({ name: "Google SwiftShader", fixed: 2, per: 1 }).play(20);
    expect(none.sets).toHaveLength(1);
    expect(none.now).toMatchObject({ rung: 2, clean: false });
    store.set("tripot.econome", "oui");
    const eco = new Bench(LAPTOP).play(20);
    expect(eco.now).toEqual({ rung: 2, pixels: 1_000_000, clean: false });
  });

  it("une carte faible descend au plus léger et n'en bouge plus", () => {
    store.set("essai.cran", "0");
    const b = new Bench({ name: "Intel(R) HD Graphics 4000", fixed: 5, per: 11 }).play(15);
    expect(b.now.rung).toBe(2);
    expect(b.now.pixels).toBe(900_000);
    const n = b.sets.length;
    b.play(120);
    expect(b.sets.length).toBe(n);
  });

  it("choisie à la main : ce cran et rien d'autre ; de retour en automatique, on retrouve sa place", () => {
    const b = new Bench(LAPTOP).play(20);
    const { rung, pixels } = b.now;
    store.set("tripot.qualite", "moyenne");
    b.auto.read();
    expect(b.now).toEqual({ rung: 1, pixels: 1440 * 900, clean: true });
    const n = b.sets.length;
    b.play(20);
    expect(b.sets.length).toBe(n);
    store.set("tripot.qualite", "auto");
    b.auto.read();
    expect(b.now.rung).toBe(rung);
    expect(b.now.pixels / pixels).toBeCloseTo(1, 2);
  });

  it("en pleine action, un changement qui se verrait attend le calme", () => {
    const b = new Bench(LAPTOP, 120, true);
    b.play(6, false);
    expect(b.now.rung).toBe(2);
    expect(b.auto.waiting).toBe(true);
    b.play(8);
    expect(b.now.rung).toBe(0);
  });

  it("la carte ne dit pas son temps : la cadence seule décide, avec moins de pixels", () => {
    store.set("essai.cran", "0");
    const b = new Bench({ ...LAPTOP, fixed: 8, per: 9, mute: true }, 60).play(60);
    expect(b.now.rung).toBeGreaterThan(0);
    const quick = new Bench({ ...LAPTOP, fixed: 0.5, per: 0.5, mute: true }, 60).play(20);
    expect(quick.now.pixels).toBeLessThanOrEqual(2_600_000);
  });
});
