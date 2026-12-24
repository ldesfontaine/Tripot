import { beforeAll, expect, it, vi } from "vitest";

beforeAll(() => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => {} });
  vi.stubGlobal("location", { search: "" });
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
});
it("le relevé dit ce qui chauffe, en médiane, et rien sur le joueur", async () => {
  const { report } = await import("./perf-panel.js");
  const p = { source: "lieu", fps: 60, cpu: 4, cpuMax: 9, drawn: 3600, rate: 60, since: 60_000, calls: 80, triangles: 120_000, geometries: 40, textures: 12, level: "moyenne", gpu: 6, pixels: 2_073_600, limit: 60, why: "plafond" };
  const text = report(p, [{ ...p, rate: 20, cpu: 20 }, p, p], { écran: "1920 × 1080" });
  expect(text).toMatch(/images dessinées par seconde : 60 en médiane/);
  expect(text).toMatch(/processeur par image : 4,0 ms/);
  expect(text).toMatch(/processeur occupé : 24,0 % du temps/);
  expect(text).toMatch(/carte graphique par image : 6,0 ms/);
  expect(text).toMatch(/écran : 1920 × 1080/);
  expect(report({ ...p, gpu: 0, limit: Infinity, why: "libre" }, [p], {})).toMatch(/plafond : aucun \(libre\)[\s\S]*non donné par ce navigateur/);
});
