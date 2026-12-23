import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";

const src = dirname(fileURLToPath(import.meta.url));

describe("un seul mélangeur", () => {
  const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  const code = (f: string) => readFileSync(join(src, f), "utf8");

  it("aucun autre fichier ne fabrique de son ni ne se branche sur la sortie", () => {
    const direct = /\b(webkit)?AudioContext\b|\.destination\b|\bnew Audio\b|["'`<]audio\b|speechSynthesis/;
    expect(files.filter((f) => relative(src, join(src, f)) !== "sound.ts" && direct.test(code(f)))).toEqual([]);
  });

  it("sound.ts n'a qu'un branchement sur la sortie", () => {
    expect(code("sound.ts").match(/\.destination\b/g)).toHaveLength(1);
  });
});

/* Faux navigateur : juste ce que le mélangeur appelle. */
class Param {
  value = 1;
  setTargetAtTime(v: number) {
    this.value = v;
  }
  setValueAtTime(v: number) {
    this.value = v;
  }
  cancelScheduledValues() {}
  exponentialRampToValueAtTime() {}
  linearRampToValueAtTime() {}
}
class Node_ {
  to: Node_[] = [];
  gain = new Param();
  frequency = new Param();
  curve: Float32Array | null = null;
  constructor(readonly kind: string) {}
  connect(n: Node_) {
    this.to.push(n);
    return n;
  }
  start() {}
  stop() {}
}
let made: Node_[] = [];
const node = (kind: string) => {
  const n = new Node_(kind);
  made.push(n);
  return n;
};
class Context {
  currentTime = 0;
  state = "running";
  destination = node("sortie");
  createGain = () => node("gain");
  createOscillator = () => node("osc");
  createWaveShaper = () => node("écrêteur");
}

let stored: Map<string, string>;
let page: { hidden: boolean; visibility: () => void };

beforeEach(() => {
  made = [];
  stored = new Map();
  page = { hidden: false, visibility: () => {} };
  vi.resetModules();
  vi.stubGlobal("localStorage", { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => void stored.set(k, v), removeItem: (k: string) => void stored.delete(k) });
  vi.stubGlobal("document", { get hidden() { return page.hidden; }, addEventListener: (_: string, f: () => void) => (page.visibility = f) });
  vi.stubGlobal("AudioContext", Context);
});

/** Le volume réellement appliqué à un son de la famille jouée : bus puis général. */
function heard(): number {
  const osc = made.filter((n) => n.kind === "osc").at(-1)!;
  const bus = osc.to[0]!.to[0]!;
  return bus.gain.value * bus.to[0]!.gain.value;
}

describe("réglages", () => {
  it("reprend l'ancien « coupé » une fois", async () => {
    stored.set("tripot.muted", "1");
    const s = await import("./sound.js");
    expect(s.isMuted()).toBe(true);
    expect(stored.has("tripot.muted")).toBe(false);
    s.toggleMute();
    expect(s.isMuted()).toBe(false);
    expect(s.soundSettings().master).toBe(100);
  });

  it("ignore une préférence illisible ou hors bornes", async () => {
    stored.set("tripot.son", '{"master":900,"families":{"jeu":-4,"tour":"fort"}}');
    const s = await import("./sound.js");
    expect(s.soundSettings()).toMatchObject({ master: 100, muted: false, quietHidden: true, families: { jeu: 0, annonces: 100, tour: 100 } });
    stored.set("tripot.son", "{");
    expect(s.loadSettings(localStorage).master).toBe(100);
  });

  it("couper puis remettre retrouve le volume d'avant, gardé sur ce navigateur", async () => {
    const s = await import("./sound.js");
    s.setMaster(40);
    s.toggleMute();
    expect(s.isMuted()).toBe(true);
    s.toggleMute();
    expect(s.soundSettings().master).toBe(40);
    expect(JSON.parse(stored.get("tripot.son")!).master).toBe(40);
  });
});

describe("mélange", () => {
  it("à 100 % le son garde son niveau, chaque curseur ne fait que baisser sa famille", async () => {
    const s = await import("./sound.js");
    s.sfx.step();
    expect(heard()).toBe(1);
    s.setMaster(50);
    expect(heard()).toBeCloseTo(0.25);
    s.setFamily("annonces", 0);
    expect(heard()).toBeCloseTo(0.25);
    s.sfx.error();
    expect(heard()).toBe(0);
    s.sfx.turn();
    expect(heard()).toBeCloseTo(0.25);
  });

  it("onglet caché : tout se tait sauf « à toi de jouer », sauf si on a décoché", async () => {
    const s = await import("./sound.js");
    page.hidden = true;
    s.sfx.step();
    expect(heard()).toBe(0);
    s.sfx.turn();
    expect(heard()).toBe(1);
    s.setQuietHidden(false);
    s.sfx.step();
    expect(heard()).toBe(1);
  });

  it("l'écrêteur laisse passer les sons seuls et ne dépasse jamais 1", async () => {
    const { soften, KNEE } = await import("./sound.js");
    for (let x = -4; x <= 4; x += 0.01) {
      expect(Math.abs(soften(x))).toBeLessThanOrEqual(Math.min(1, Math.abs(x)) + 1e-12);
      if (Math.abs(x) <= KNEE) expect(soften(x)).toBe(x);
      expect(soften(x + 0.01)).toBeGreaterThanOrEqual(soften(x));
    }
  });
});
