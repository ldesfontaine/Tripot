/*
 * Une carte graphique qui ne pardonne rien. Le GLSL laisse au choix de chaque carte ce que valent la puissance ou la racine d'un nombre négatif, et la
 * normale d'un vecteur nul : le rendu logiciel d'ici rend souvent un nombre, une vraie carte rend « pas un nombre », et le halo l'étale en tache. Ici, ces
 * opérations rendent toujours « pas un nombre », dans tous les programmes de la page. À passer à `page.addInitScript`.
 */
export function strictGl(): void {
  const kinds = ["float", "vec2", "vec3", "vec4"];
  const bad = "uintBitsToFloat(0x7fc00000u + sBad)";
  const each = (t: string, f: (c: string) => string): string => (t === "float" ? f("") : `${t}(${[..."xyzw"].slice(0, Number(t[3])).map((c) => f(`.${c}`)).join(", ")})`);
  const code = `
uniform highp uint sBad;
${kinds
    .map((t) => `
highp ${t} sPow(highp ${t} a, highp ${t} b) { return ${each(t, (c) => `(a${c} < 0.0 || (a${c} == 0.0 && b${c} <= 0.0) ? ${bad} : pow(a${c}, b${c}))`)}; }
highp ${t} sSqrt(highp ${t} a) { return ${each(t, (c) => `(a${c} < 0.0 ? ${bad} : sqrt(a${c}))`)}; }
highp ${t} sInv(highp ${t} a) { return ${each(t, (c) => `(a${c} <= 0.0 ? ${bad} : inversesqrt(a${c}))`)}; }
highp ${t} sLog(highp ${t} a) { return ${each(t, (c) => `(a${c} <= 0.0 ? ${bad} : log(a${c}))`)}; }
highp ${t} sLog2(highp ${t} a) { return ${each(t, (c) => `(a${c} <= 0.0 ? ${bad} : log2(a${c}))`)}; }
highp ${t} sAcos(highp ${t} a) { return ${each(t, (c) => `(abs(a${c}) > 1.0 ? ${bad} : acos(a${c}))`)}; }
highp ${t} sAsin(highp ${t} a) { return ${each(t, (c) => `(abs(a${c}) > 1.0 ? ${bad} : asin(a${c}))`)}; }
${t === "float" ? "" : `highp ${t} sNorm(highp ${t} a) { return dot(a, a) == 0.0 ? ${t}(${bad}) : normalize(a); }`}`)
    .join("")}
#define pow sPow
#define sqrt sSqrt
#define inversesqrt sInv
#define log sLog
#define log2 sLog2
#define acos sAcos
#define asin sAsin
#define normalize sNorm
`;
  const P = WebGL2RenderingContext.prototype;
  const set = P.shaderSource;
  P.shaderSource = function (shader, source) {
    const head = /^\s*#version 300 es[^\n]*\n/.exec(source);
    // Après les réglages de précision et d'extension, qui doivent rester en tête.
    if (!head) return set.call(this, shader, source);
    const lines = source.split("\n");
    let at = 0;
    lines.forEach((l, i) => /^\s*(#version|#extension|precision )/.test(l) && i < 60 && (at = Math.max(at, i + 1)));
    set.call(this, shader, [...lines.slice(0, at), code, ...lines.slice(at)].join("\n"));
  };
}

/** Pixels d'une cible flottante qui ne sont pas des nombres (`bad`), éblouissants et seuls (`huge`), ou négatifs. Se lit dans la page. */
export interface Sain {
  bad: number;
  huge: number;
  below: number;
  pixels: number;
  at: [number, number, string][];
}
