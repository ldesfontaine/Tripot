import { capPref, ecoPref, qualityPref } from "../games/common/prefs.js";
import { readPerf, type PerfSample } from "../perf.js";
import { h } from "./dom.js";

/*
 * Mesures de rendu à l'écran (F2) : images vraiment dessinées, temps du processeur et de la carte graphique par image, appels de dessin,
 * triangles, objets sur la carte, tas JavaScript et nœuds DOM. « Copier le relevé » donne la même chose en texte, à envoyer.
 * Rien ne tourne quand le panneau est fermé.
 */

const n = (v: number, d = 0): string => v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
/** Une ligne de relevé toutes les demi-secondes ; on garde la dernière minute. */
const EVERY = 500;
const KEPT = 120;

/** Fréquence de l'écran, d'après une trentaine d'appels du navigateur. */
async function screenRate(): Promise<number> {
  const at: number[] = [];
  await new Promise<void>((done) => {
    const step = (t: number): void => void (at.push(t) < 31 ? requestAnimationFrame(step) : done());
    requestAnimationFrame(step);
    // Une page qui rame ne fait pas attendre le relevé.
    setTimeout(done, 1000);
  });
  if (at.length < 3) return 0;
  const gaps = at.slice(1).map((t, i) => t - at[i]!).sort((a, b) => a - b);
  return 1000 / Math.max(1, gaps[gaps.length >> 1]!);
}
/** Nom de la carte graphique, demandé seulement pour le relevé que le joueur copie lui-même. */
function card(): string {
  const gl = document.createElement("canvas").getContext("webgl2");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  const name = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : "aucune";
  gl?.getExtension("WEBGL_lose_context")?.loseContext();
  return name;
}
const heapOf = (): number => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize ?? 0;
/** Part du temps où le processeur prépare des images. */
const busy = (p: PerfSample): number => (p.cpu * p.rate) / 10;

/** Le relevé, en texte. `past` : un point toutes les demi-secondes. */
export function report(p: PerfSample, past: readonly PerfSample[], more: Record<string, string>): string {
  const mid = (f: (q: PerfSample) => number): number => past.map(f).sort((a, b) => a - b)[past.length >> 1] ?? 0;
  const top = (f: (q: PerfSample) => number): number => past.reduce((m, q) => Math.max(m, f(q)), 0);
  const rows: [string, string][] = [
    ["jeu", p.source || "aucun"],
    ["images dessinées par seconde", `${n(mid((q) => q.rate))} en médiane, ${n(top((q) => q.rate))} au plus`],
    ["images dessinées en tout", `${n(p.drawn)} en ${n(p.since / 1000)} s`],
    ["plafond", `${p.limit === Infinity ? "aucun" : n(p.limit ?? 0)} (${p.why ?? ""})`],
    ["processeur par image", `${n(mid((q) => q.cpu), 1)} ms, pire ${n(top((q) => q.cpuMax), 1)} ms`],
    ["processeur occupé", `${n(mid(busy), 1)} % du temps`],
    ["carte graphique par image", p.gpu ? `${n(mid((q) => q.gpu ?? 0), 1)} ms` : "non donné par ce navigateur"],
    ["qualité", `${p.level ?? "-"} (réglage ${qualityPref.get()}, économe ${ecoPref.get()}, images ${capPref.get()})`],
    ["pixels calculés", `${n(p.pixels ?? 0)}, ${n((p.scale ?? 1) * 100)} % de la finesse de l'écran`],
    ["appels de dessin, triangles", `${n(p.calls)}, ${n(p.triangles)}`],
    ["géométries, textures", `${n(p.geometries)}, ${n(p.textures)}`],
    ...Object.entries(more),
  ];
  return ["Relevé Tripot", ...rows.map(([k, v]) => `${k} : ${v}`)].join("\n");
}

export class PerfPanel {
  readonly el = h("aside", { class: "perf", attrs: { hidden: true, "aria-label": "Mesures de rendu" } });
  private readonly list = h("dl", {});
  private readonly copyButton = h("button", { class: "btn small", attrs: { type: "button" }, on: { click: () => void this.copy() } }, "Copier le relevé");
  private readonly text = h("textarea", { attrs: { hidden: true, readonly: true, rows: 8, "aria-label": "Relevé à copier" } });
  private readonly past: PerfSample[] = [];
  private timer = 0;

  constructor() {
    this.el.append(this.list, this.copyButton, this.text, h("p", { class: "muted" }, "Un plateau ne se dessine que s'il change. Joue une minute, puis copie (Échap libère la souris)."));
    window.addEventListener("keydown", (e) => {
      if (e.key !== "F2") return;
      e.preventDefault();
      this.toggle();
    });
  }

  private toggle(): void {
    this.el.hidden = !this.el.hidden;
    clearInterval(this.timer);
    if (this.el.hidden) return;
    this.past.length = 0;
    this.text.hidden = true;
    this.copyButton.textContent = "Copier le relevé";
    this.timer = window.setInterval(() => this.draw(), EVERY);
    this.draw();
  }

  private draw(): void {
    const p = readPerf();
    if (p.source !== this.past.at(-1)?.source) this.past.length = 0;
    if (p.source) this.past.push(p);
    if (this.past.length > KEPT) this.past.shift();
    const rows: [string, string][] = p.source
      ? [
          ["images dessinées", `${n(p.rate)}/s, ${n(p.drawn)} en tout`],
          ["plafond", `${p.limit === Infinity ? "aucun" : n(p.limit ?? 0)}, ${p.why ?? ""}`],
          ...(p.level ? [["qualité", p.level] as [string, string]] : []),
          ["processeur par image", `${n(p.cpu, 1)} ms, max ${n(p.cpuMax, 1)}`],
          ["processeur occupé", `${n(busy(p), 1)} %`],
          ...(p.gpu ? [["carte graphique", `${n(p.gpu, 1)} ms`] as [string, string]] : []),
          ["pixels calculés", `${n(p.pixels ?? 0)}, ${n((p.scale ?? 1) * 100)} %`],
          ["appels de dessin", n(p.calls)],
          ["triangles", n(p.triangles)],
          ["géométries, textures", `${n(p.geometries)}, ${n(p.textures)}`],
        ]
      : [["rendu", "aucun canvas"]];
    if (heapOf()) rows.push(["tas JavaScript", `${n(heapOf() / 1048576)} Mo`]);
    rows.push(["nœuds DOM", n(document.getElementsByTagName("*").length)]);
    this.list.replaceChildren(...rows.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)]));
  }

  private async copy(): Promise<void> {
    const p = this.past.at(-1) ?? readPerf();
    const hz = await screenRate();
    const text = report(p, this.past, {
      écran: `${window.innerWidth} × ${window.innerHeight}, densité ${n(window.devicePixelRatio, 2)}, ${hz ? `${n(hz)} Hz` : "fréquence inconnue"}`,
      carte: card(),
      processeur: `${navigator.hardwareConcurrency} cœurs`,
      ...(heapOf() ? { mémoire: `${n(heapOf() / 1048576)} Mo` } : {}),
      navigateur: navigator.userAgent,
    });
    try {
      await navigator.clipboard.writeText(text);
      this.copyButton.textContent = "Copié";
    } catch {
      // Presse-papiers refusé : le texte s'affiche, prêt à copier à la main.
      (this.text as HTMLTextAreaElement).value = text;
      this.text.hidden = false;
      (this.text as HTMLTextAreaElement).select();
    }
  }
}
