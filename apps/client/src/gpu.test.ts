import { describe, expect, it } from "vitest";
import { NO_GPU, warnWithoutGpu, withoutGpu } from "./gpu.js";

/** Un navigateur de théâtre : sa carte, et s'il accepte un contexte quand on refuse la lenteur. */
function browser(renderer: string | null, strict = true) {
  let lost = 0;
  let opened = 0;
  const make = (o?: WebGLContextAttributes) => {
    if (renderer === null || (o?.failIfMajorPerformanceCaveat && !strict)) return null;
    opened++;
    return {
      RENDERER: 1,
      getExtension: (name: string) => (name === "WEBGL_lose_context" ? { loseContext: () => void lost++ } : null),
      getParameter: () => renderer,
    } as unknown as WebGL2RenderingContext;
  };
  return { make, left: () => opened - lost };
}

describe("dessin sans carte graphique", () => {
  it.each([
    ["une vraie carte", browser("ANGLE (NVIDIA GeForce RTX 3060)"), false],
    ["SwiftShader", browser("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)"), true],
    ["llvmpipe", browser("llvmpipe (LLVM 19.1, 256 bits)"), true],
    ["un nom masqué, mais très lent de l'aveu du navigateur", browser("Mozilla", false), true],
    ["aucun contexte 3D", browser(null), true],
  ])("%s", (_, b, slow) => {
    expect(withoutGpu(b.make)).toBe(slow);
    expect(b.left()).toBe(0);
  });

  it("prévient une seule fois, et pas du tout quand tout va bien", () => {
    const kept = new Map<string, string>();
    const store = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v) };
    const said: string[] = [];
    const say = (t: string) => void said.push(t);
    warnWithoutGpu(say, store, () => false);
    expect(said).toEqual([]);
    warnWithoutGpu(say, store, () => true);
    warnWithoutGpu(say, store, () => true);
    expect(said).toEqual([NO_GPU]);
  });
});
