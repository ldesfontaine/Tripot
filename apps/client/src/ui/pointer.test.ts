import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/* La souris du jeu, face à un navigateur qui fait comme Chrome : Échap la libère, et il refuse de la rendre pendant 1,25 s. */

const listeners = new Map<string, Set<() => void>>();
const fire = (e: string) => listeners.get(e)?.forEach((f) => f());
let now = 0;
let escaped = -Infinity;
let asked = 0;
const page = {
  pointerLockElement: null as unknown,
  focus: true,
  addEventListener: (e: string, f: () => void) => void (listeners.get(e) ?? listeners.set(e, new Set()).get(e)!).add(f),
  removeEventListener: (e: string, f: () => void) => void listeners.get(e)?.delete(f),
  hasFocus: () => page.focus,
  exitPointerLock() {
    page.pointerLockElement = null;
    fire("pointerlockchange");
  },
};
/** `activated` : le joueur vient de cliquer ou de presser une touche autre qu'Échap. */
let activated = true;
const el = {
  requestPointerLock: () => {
    asked++;
    if (!activated || now - escaped < 1250) return Promise.reject(new Error("refusé"));
    page.pointerLockElement = el;
    fire("pointerlockchange");
    return Promise.resolve();
  },
};
/** Échap, vu du navigateur : la page n'en voit que le résultat. */
const escape = () => {
  escaped = now;
  page.pointerLockElement = null;
  fire("pointerlockchange");
};
const wait = async (ms: number) => {
  for (const end = now + ms; now < end; ) (now += 10), await vi.advanceTimersByTimeAsync(10);
};

beforeEach(() => {
  vi.resetModules();
  vi.useFakeTimers();
  listeners.clear();
  Object.assign(page, { pointerLockElement: null, focus: true });
  (now = 10_000), (escaped = -Infinity), (asked = 0), (activated = true);
  vi.stubGlobal("document", page);
  vi.stubGlobal("window", globalThis);
  vi.spyOn(performance, "now").mockImplementation(() => now);
});
afterEach(() => (vi.useRealTimers(), vi.restoreAllMocks(), vi.unstubAllGlobals()));

const make = async () => {
  const { Capture, freePointer } = await import("./pointer.js");
  const freed: boolean[] = [];
  return { c: new Capture(el as unknown as HTMLElement, (byPlayer) => freed.push(byPlayer)), freed, freePointer };
};

describe("la souris du jeu", () => {
  it("distingue Échap de notre propre geste, et d'une autre fenêtre passée devant", async () => {
    const { c, freed, freePointer } = await make();
    c.take();
    await wait(20);
    expect(c.held).toBe(true);
    freePointer();
    expect(freed).toEqual([false]);
    c.take();
    await wait(20);
    escape();
    expect(freed).toEqual([false, true]);
    await wait(2000);
    c.take();
    await wait(20);
    page.focus = false;
    escape();
    expect(freed).toEqual([false, true, false]);
  });

  it("reprise juste après Échap : le regard suit tout de suite, et la capture vient seule, sans harceler le navigateur", async () => {
    const { c } = await make();
    c.take();
    await wait(20);
    escape();
    await wait(200);
    asked = 0;
    c.take();
    expect([c.held, c.coming]).toEqual([false, true]);
    await wait(900);
    expect([c.held, asked]).toEqual([false, 0]);
    await wait(500);
    expect([c.held, c.coming, asked]).toEqual([true, false, 1]);
  });

  it("rouverte par Échap, qui ne vaut pas un geste : la première touche rend la souris", async () => {
    const { c } = await make();
    c.take();
    await wait(20);
    escape();
    activated = false;
    c.take();
    await wait(1500);
    expect([c.held, c.coming]).toEqual([false, true]);
    activated = true;
    c.gesture();
    await wait(20);
    expect(c.held).toBe(true);
  });

  it("jamais rendue : au bout de six secondes, le jeu cesse de faire semblant ; menu rouvert, il ne demande plus", async () => {
    const { c } = await make();
    activated = false;
    c.take();
    await wait(6100);
    expect(c.coming).toBe(false);
    c.drop();
    activated = true;
    asked = 0;
    c.gesture();
    await wait(50);
    expect([c.held, asked]).toEqual([false, 0]);
  });
});
