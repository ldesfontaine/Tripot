import type { Etat } from "./coin.js";
import type { Choix, Moteur } from "./moteur.js";

/*
 * Étude 3D : la page d'essai (etude.html, absente du site). Sans paramètre, elle propose les versions et relève les images par
 * seconde ; avec ?photo, elle attend les scripts, qui passent par window.__etude.
 */

export const VERSIONS: Record<string, { nom: string; moteur: "trois" | "playcanvas"; choix: Choix }> = {
  "actuel-bas": { nom: "Actuelle, cran bas", moteur: "trois", choix: { realiste: false, haut: false } },
  "realiste-bas": { nom: "Réaliste, cran bas", moteur: "trois", choix: { realiste: true, haut: false } },
  "actuel-haut": { nom: "Actuelle, cran haut", moteur: "trois", choix: { realiste: false, haut: true } },
  "realiste-haut": { nom: "Réaliste, cran haut", moteur: "trois", choix: { realiste: true, haut: true } },
  "playcanvas-bas": { nom: "Réaliste, cran bas, par PlayCanvas", moteur: "playcanvas", choix: { realiste: true, haut: false } },
};
/** Présent seulement quand scripts/etude fournit le moteur : ce n'est pas une dépendance du site. */
const autre = import.meta.glob<{ playcanvas(c: HTMLCanvasElement, o: Choix): Promise<Moteur> }>("./playcanvas.js");

export async function ouvre(canvas: HTMLCanvasElement, id: string, plus: Partial<Choix> = {}): Promise<Moteur> {
  const v = VERSIONS[id]!;
  if (v.moteur === "playcanvas") return (await autre["./playcanvas.js"]!()).playcanvas(canvas, { ...v.choix, ...plus });
  const { trois } = await import("./trois.js");
  return trois(canvas, { ...v.choix, ...plus });
}

const photo = new URLSearchParams(location.search).has("photo");
if (photo) {
  document.body.style.cssText = "margin:0;background:#000";
  let m: Moteur | null = null;
  const api = {
    async ouvre(id: string, w: number, h: number, plus: Partial<Choix> = {}): Promise<Record<string, number>> {
      m?.dispose();
      document.querySelector("canvas")?.remove();
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      c.style.cssText = `display:block;width:${w}px;height:${h}px`;
      document.body.append(c);
      m = await ouvre(c, id, plus);
      return m.ouverture;
    },
    photo(e: Etat, t = 0): Record<string, number> {
      m!.etat(e);
      m!.image(t, 0.016);
      const c = m!.compte;
      const avant = [c.appels, c.triangles] as const;
      m!.image(t, 0.016);
      m!.gl.finish();
      return { appels: c.appels - avant[0], triangles: Math.round(c.triangles - avant[1]), textures: c.textures, cibles: c.cibles, tampons: c.tampons, inconnus: c.inconnus.size };
    },
    /** Temps du code par image, dessin compris, pixels non : médiane en millisecondes. */
    calcul(e: Etat, n = 60): number {
      m!.etat(e);
      const r: number[] = [];
      for (let i = 0; i < n; i++) {
        const t = performance.now();
        m!.image(i / 60, 1 / 60);
        r.push(performance.now() - t);
      }
      return r.sort((a, b) => a - b)[n >> 1]!;
    },
    get moteur(): Moteur | null {
      return m;
    },
  };
  (window as unknown as { __etude: typeof api }).__etude = api;
} else void import("./banc.js").then((b) => b.banc());
