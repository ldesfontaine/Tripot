import type { Etat } from "./coin.js";
import { Chrono } from "./compteur.js";
import { VERSIONS, autre, ouvre } from "./essai.js";
import type { Moteur } from "./moteur.js";
import { objetsTrois, type Banc } from "./objets.js";

/*
 * Étude 3D : la page que Lucas ouvre sur ses PC. Un bouton mesure tout, en trois minutes environ ; le relevé se copie.
 *
 * L'écran bride un navigateur à 60, 120 ou 144 images par seconde : au-dessus, il ne dit plus rien. On relève donc deux choses :
 * les images vraiment affichées, puis le temps d'une image sans attendre l'écran (dix images d'affilée, et on attend la carte).
 */
const H = <K extends keyof HTMLElementTagNameMap>(t: K, css = "", texte = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(t);
  e.style.cssText = css;
  e.textContent = texte;
  return e;
};
/** Mêmes plafonds de pixels que le jeu : 1,3 million au cran bas, un plein écran 1080p au cran haut. */
const TAILLES = { bas: [1520, 855], haut: [1920, 1080] } as const;
const ETATS: [Etat, string][] = [["allumee", "lampes"], ["eteinte", "éteint"], ["torche", "torche"]];
const dort = (ms: number): Promise<void> => new Promise((ok) => setTimeout(ok, ms));
const trame = (): Promise<number> => new Promise((ok) => requestAnimationFrame(ok));
const mediane = (a: number[]): number => [...a].sort((x, y) => x - y)[a.length >> 1] ?? 0;
const nb = (v: number, d = 1): string => (Number.isFinite(v) ? v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d }) : "?");

export function banc(): void {
  document.title = "Tripot, étude 3D";
  document.body.style.cssText = "margin:0;background:#17120f;color:#efe6d8;font:15px/1.5 system-ui,sans-serif";
  const page = H("main", "max-width:1180px;margin:0 auto;padding:24px");
  page.append(H("h1", "font-size:22px;margin:0 0 4px", "Étude 3D : le coin de casino"), H("p", "margin:0 0 16px;color:#bfae98", "Branche le secteur, ferme les autres onglets, puis mesure. Ne change pas d'onglet pendant ce temps."));
  const barre = H("div", "display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px");
  const bouton = (t: string, f: () => unknown, fort = false): HTMLButtonElement => {
    const b = H("button", `padding:8px 14px;border-radius:8px;border:1px solid #6b5338;font:inherit;cursor:pointer;color:${fort ? "#17120f" : "#efe6d8"};background:${fort ? "#e0a64a" : "#2a201a"}`, t);
    b.onclick = () => void f();
    return b;
  };
  const cadre = H("div", "position:relative;background:#000;border-radius:10px;overflow:hidden;aspect-ratio:16/9");
  const dit = H("div", "position:absolute;left:12px;top:10px;font:13px ui-monospace,monospace;text-shadow:0 0 4px #000;white-space:pre");
  const table = H("pre", "margin:16px 0;padding:14px;background:#211913;border-radius:10px;overflow:auto;font:13px/1.55 ui-monospace,monospace;user-select:all");
  table.textContent = "Le relevé s'écrira ici.";
  page.append(barre, cadre, table);
  document.body.append(page);

  let m: Moteur | null = null;
  let tour = 0;
  let etat: Etat = "allumee";
  const vide = (): HTMLCanvasElement => {
    m?.dispose();
    m = null;
    cadre.replaceChildren();
    const c = H("canvas", "width:100%;height:100%;display:block");
    cadre.append(c, dit);
    return c;
  };
  const prend = async (id: string): Promise<Moteur> => {
    const c = vide();
    [c.width, c.height] = TAILLES[VERSIONS[id]!.choix.haut ? "haut" : "bas"];
    dit.textContent = "ouverture…";
    await dort(30);
    return (m = await ouvre(c, id));
  };

  /** Regarder : la version tourne, avec ses images par seconde. */
  async function regarde(id: string): Promise<void> {
    const moi = ++tour;
    const q = await prend(id);
    q.etat(etat);
    let [avant, n, debut, posé] = [performance.now(), 0, performance.now(), etat];
    while (tour === moi) {
      const t = await trame();
      if (posé !== etat) q.etat((posé = etat));
      q.image(t / 1000, Math.min(0.05, Math.max(0.001, (t - avant) / 1000)));
      avant = t;
      if (++n && t - debut > 500) (dit.textContent = `${q.nom}\n${nb((n * 1000) / (t - debut), 0)} images/s`), (n = 0), (debut = t);
    }
  }

  const lignes: string[] = [];
  const montre = (): void => void (table.textContent = lignes.join("\n"));
  async function sansFrein(dessine: (t: number) => void, fini: () => Promise<void> | void, ms = 1500): Promise<{ image: number; code: number }> {
    const r: number[] = [];
    const code: number[] = [];
    const fin = performance.now() + ms;
    let t = 0;
    while (performance.now() < fin || r.length < 3) {
      const a = performance.now();
      for (let i = 0; i < 10; i++) dessine((t += 1 / 60));
      code.push((performance.now() - a) / 10);
      await fini();
      r.push((performance.now() - a) / 10);
      if (r.length % 4 === 0) await dort(0);
    }
    return { image: mediane(r), code: mediane(code) };
  }
  async function mesure(): Promise<void> {
    const moi = ++tour;
    lignes.length = 0;
    const essai = document.createElement("canvas").getContext("webgl2")!;
    const info = essai.getExtension("WEBGL_debug_renderer_info");
    lignes.push(`Carte : ${info ? essai.getParameter(info.UNMASKED_RENDERER_WEBGL) : essai.getParameter(essai.RENDERER)}`, `Navigateur : ${navigator.userAgent.match(/(Edg|Firefox|Chrome|Version)\/[\d.]+/)?.[0] ?? "?"}, écran ${screen.width} × ${screen.height}, densité ${devicePixelRatio}`, `Blocs BC5 : ${essai.getExtension("EXT_texture_compression_rgtc") ? "oui" : "non"} ; WebGPU : ${"gpu" in navigator ? "annoncé" : "absent"}`, "", "Version                               lumière   images/s  1 % lent   ms/image   ms code   ms carte   ouverture");
    essai.getExtension("WEBGL_lose_context")?.loseContext();
    montre();
    for (const id of Object.keys(VERSIONS)) {
      if (tour !== moi) return;
      let q: Moteur;
      try {
        q = await prend(id);
      } catch (e) {
        lignes.push(`${VERSIONS[id]!.nom.padEnd(38)}absent (${(e as Error).message.slice(0, 60)})`);
        montre();
        continue;
      }
      const o = q.ouverture;
      const attente = Object.entries(o).reduce((s, [k, v]) => (k === "octets" || k.includes("hors étude") ? s : s + v), 0);
      for (const [e, nom] of ETATS) {
        q.etat(e);
        dit.textContent = `${q.nom}\n${nom}`;
        for (let i = 0; i < 20; i++) q.image((await trame()) / 1000, 1 / 60);
        // D'abord au rythme de l'écran.
        const pas: number[] = [];
        const chrono = new Chrono(q.gl);
        for (let avant = await trame(), i = 0; i < 110; i++) {
          chrono.debut();
          q.image(i / 60, 1 / 60);
          chrono.fin();
          const t = await trame();
          pas.push(t - avant);
          avant = t;
        }
        chrono.fin();
        if (tour !== moi) return;
        const { image, code } = await sansFrein((t) => q.image(t, 1 / 60), () => q.gl.readPixels(0, 0, 1, 1, q.gl.RGBA, q.gl.UNSIGNED_BYTE, new Uint8Array(4)));
        const lent = [...pas].sort((a, b) => b - a)[1]!;
        lignes.push(`${VERSIONS[id]!.nom.padEnd(38)}${nom.padEnd(8)}${nb(1000 / mediane(pas), 0).padStart(8)}${nb(1000 / lent, 0).padStart(10)}${nb(image, 2).padStart(11)}${nb(code, 2).padStart(10)}${(chrono.releves.length ? nb(mediane(chrono.releves), 2) : "?").padStart(11)}${(e === "allumee" ? `${nb(attente / 1000, 1)} s, ${nb((o.octets ?? 0) / 1e6, 1)} Mo` : "").padStart(16)}`);
        montre();
      }
    }
    lignes.push("", "Objets séparés, tous en mouvement        nombre   ms/image   ms code");
    const pc = autre["./playcanvas.js"];
    const moteurs: [string, (c: HTMLCanvasElement, n: number) => Promise<Banc>][] = [["Three.js, WebGL", (c, n) => objetsTrois(c, n, false)], ["Three.js, WebGPU", (c, n) => objetsTrois(c, n, true)], ...(pc ? [["PlayCanvas, WebGL", async (c: HTMLCanvasElement, n: number) => (await pc()).objetsPlaycanvas(c, n)] as [string, (c: HTMLCanvasElement, n: number) => Promise<Banc>]] : [])];
    for (const n of [300, 1500]) for (const [nom, f] of moteurs) {
      if (tour !== moi) return;
      const c = vide();
      [c.width, c.height] = [1280, 720];
      dit.textContent = `${nom}, ${n} objets`;
      try {
        const b = await f(c, n);
        for (let i = 0; i < 20; i++) b.image((await trame()) / 1000);
        await b.fini();
        const r = await sansFrein((t) => b.image(t), () => b.fini(), 1200);
        lignes.push(`${nom.padEnd(38)}${String(n).padStart(9)}${nb(r.image, 2).padStart(11)}${nb(r.code, 2).padStart(10)}`);
        b.dispose();
      } catch (e) {
        lignes.push(`${nom.padEnd(38)}${String(n).padStart(9)}   ${(e as Error).message.slice(0, 60)}`);
      }
      montre();
    }
    lignes.push("", "Fini. Sélectionne ce texte et copie-le.");
    montre();
    dit.textContent = "Mesure finie.";
  }

  barre.append(bouton("Tout mesurer (trois minutes)", mesure, true), ...Object.entries(VERSIONS).map(([id, v]) => bouton(v.nom, () => regarde(id))));
  const lampes = H("div", "display:flex;gap:8px;margin-bottom:12px");
  lampes.append(...ETATS.map(([e, nom]) => bouton(nom[0]!.toUpperCase() + nom.slice(1), () => (etat = e))), bouton("Copier le relevé", () => navigator.clipboard.writeText(table.textContent ?? "")));
  barre.after(lampes);
  void regarde("realiste-bas");
}
