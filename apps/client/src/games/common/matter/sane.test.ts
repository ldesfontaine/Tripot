import { readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SANE } from "./sane.glsl.js";

/*
 * Aucun programme des quatre jeux ne demande à la carte graphique ce qui n'a pas de réponse. Le rendu logiciel des essais le pardonne, une vraie carte non :
 * au bord d'un triangle, l'anticrénelage lit les valeurs un peu en dehors, une couleur nulle y devient négative, et sa puissance n'est plus un nombre.
 */
const SRC = fileURLToPath(new URL("../../../", import.meta.url));
const files = ["games", "art"].flatMap((d) => (readdirSync(join(SRC, d), { recursive: true }) as string[]).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts")).map((f) => join(d, f)));

/** Les arguments d'un appel dont la parenthèse s'ouvre en `at`. */
function args(s: string, at: number): string[] {
  const out: string[] = [];
  let [depth, from] = [0, at + 1];
  for (let i = at; i < s.length; i++) {
    if (s[i] === "(") depth++;
    else if (s[i] === ")" && --depth === 0) return [...out, s.slice(from, i).trim()];
    else if (s[i] === "," && depth === 1) out.push(s.slice(from, i).trim()), (from = i + 1);
  }
  return out;
}
/** Les appels d'une fonction GLSL dans un texte : ceux de `Math`, et les méthodes, n'en sont pas. */
export function calls(s: string, name: string): string[][] {
  return [...s.matchAll(new RegExp(`(?<![\\w.])${name}\\(`, "g"))].map((m) => args(s, m.index + m[0].length - 1));
}
const zero = (a: string): boolean => /^0(\.0+)?$|^vec[234]\(0\.0\)$/.test(a);
const positive = (a: string): boolean => /^\d+(\.\d+)?(e-?\d+)?$/.test(a) && Number(a) > 0;
/** Jamais négatif à la seule lecture (jamais nul non plus, si `strict`) : tout l'argument est un appel qui le borne par le bas. */
export function safe(a: string, strict = false): boolean {
  const name = /^(\w+)\(/.exec(a)?.[1];
  if (!name) return false;
  const p = args(a, name.length);
  if (`${name}(${p.join()})`.replace(/\s/g, "") !== a.replace(/\s/g, "")) return false;
  const low = (x?: string): boolean => !!x && (positive(x) || (!strict && zero(x)));
  if (name === "max") return p.some(low);
  if (name === "clamp") return low(p[1]);
  return !strict && ["smoothstep", "saturate", "sqrt"].includes(name);
}
/** Ce qui n'est pas borné sur place, fichier par fichier, et pourquoi c'est sûr. */
const KNOWN: Record<string, Record<string, string>> = {
  "postfx.ts": { "radius": "constante, 0,55", "(float(i) + 0.5) / float(N)": "rang d'un point" },
  "matter.glsl.ts": { "a2": "rugosité, bornée", "m.a2": "rugosité, bornée", "l": "comparé à zéro juste avant" },
  "surface.ts": { "was / 0.05": "was vaut au moins 0,02" },
  "perso.glsl.ts": { "max(grey, 0.004) / 0.05": "borné" },
  "cones.ts": { "thick": "valeur absolue", "c * 0.8": "lueur, jamais négative" },
  "haze.ts": { "d": "comparé à zéro juste avant" },
  "air.ts": { "c * 0.8": "lueur, jamais négative", "n": "nombre de couches" },
  "beams.ts": { "(k + 0.5) / uCuts": "rang d'une tranche" },
  "brush-mesh.ts": { "edge": "moitié d'un carré" },
  "place.ts": { "1.0 - saturate(dot(normalize(vNormal), normalize(vViewPosition)))": "un moins une part de 0 à 1" },
  "lointain-casino.ts": { "skyH": "borné juste avant", "md": "borné juste avant", "1.0 - clamp(abs(dot(N, V)), 0.0, 1.0)": "un moins une part de 0 à 1" },
  "lointain-rue.ts": { "min(1.0, h * 2.2)": "h borné juste avant", "1.0 - clamp(abs(dot(N, V)), 0.0, 1.0)": "un moins une part de 0 à 1" },
};

describe("programmes de la carte graphique", () => {
  const found = files.flatMap((f) => {
    const s = readFileSync(join(SRC, f), "utf8");
    return ["pow", "sqrt", "inversesqrt", "log", "log2", "acos", "asin"].flatMap((name) => calls(s, name).map((p) => ({ f, name, first: p[0] ?? "" })));
  }).filter(({ f, first }) => /glsl|gl_FragColor|onBeforeCompile/.test(readFileSync(join(SRC, f), "utf8")) && first !== "ev" && first !== "e");

  it("les trouve bien", () => {
    expect(found.length).toBeGreaterThan(30);
    expect(calls("x = pow(max(0.0, a), 2.0) + Math.pow(b, 2);", "pow")).toEqual([["max(0.0, a)", "2.0"]]);
  });

  it("n'élèvent, n'extraient ni ne cherchent rien d'un nombre qui peut être négatif", () => {
    const wrong = found.filter(({ f, name, first }) => !(safe(first, name === "inversesqrt" || name.startsWith("log")) || first in (KNOWN[basename(f)] ?? {})));
    expect(wrong.map((w) => `${w.f} : ${w.name}(${w.first})`)).toEqual([]);
  });

  it("bornent à zéro la lumière avant de l'adoucir : négative, elle deviendrait éblouissante", () => {
    for (const f of ["games/theheist/light/surface.ts", "games/theheist/light/shader.ts"]) {
      const s = readFileSync(join(SRC, f), "utf8");
      expect(s.indexOf("light = max(light, vec3(0.0));"), f).toBeGreaterThan(0);
      expect(s.indexOf("light = max(light, vec3(0.0));"), f).toBeLessThan(s.indexOf("light *= most *"));
    }
    // Les valeurs peintes sur les sommets de la salle ne se lisent que bornées : creux, teinte, lumière des lustres.
    const salle = readFileSync(join(SRC, "games/theheist/salle/salle.glsl.ts"), "utf8");
    const body = salle.slice(salle.indexOf("export const SALLE_PARS"));
    expect(body.match(/vInk\b/g)).toHaveLength(2);
    expect(body).toContain("max(vInk, vec4(0.0))");
    expect(body).toContain("max(vCrown.rgb, vec3(0.0))");
  });

  it("ne laissent ni le halo, ni l'image finale, ni les reflets lire une couleur sans la vérifier", () => {
    const post = readFileSync(join(SRC, "games/common/three/postfx.ts"), "utf8");
    expect(SANE).toContain("floatBitsToUint");
    const reads = [...post.matchAll(/^.*texture2D\(tColor.*$/gm)].map((m) => m[0]).filter((l) => !l.includes("gl_FragDepth"));
    // Le halo ; le pixel et ses voisins, vérifiés juste après.
    expect(reads).toHaveLength(3);
    expect(reads[0]).toContain("sane(texture2D(tColor");
    expect(post).toMatch(/if \(!sick\(c\)\) return c;[\s\S]*if \(!sick\(b\)\)/);
    const matter = readFileSync(join(SRC, "games/common/matter/matter.glsl.ts"), "utf8");
    expect(calls(matter, "textureLod").length).toBe(2);
    expect(calls(matter, "sane").length).toBe(2);
  });
});
