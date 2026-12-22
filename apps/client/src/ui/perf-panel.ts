import { readPerf } from "../perf.js";
import { h } from "./dom.js";

/*
 * Mesures de rendu à l'écran (F2) : images par seconde, temps CPU par image, appels de dessin,
 * triangles, objets sur la carte graphique, tas JavaScript et nœuds DOM. Rien ne tourne quand le
 * panneau est fermé.
 */

export class PerfPanel {
  readonly el = h("aside", { class: "perf", attrs: { hidden: true, "aria-label": "Mesures de rendu" } });
  private timer = 0;

  constructor() {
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
    this.timer = window.setInterval(() => this.draw(), 500);
    this.draw();
  }

  private draw(): void {
    const p = readPerf();
    const heap = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;
    const n = (v: number, d = 0) => v.toLocaleString("fr-FR", { minimumFractionDigits: d, maximumFractionDigits: d });
    const rows: [string, string][] = p.source
      ? [
          ["images/s", n(p.fps)],
          ...(p.level ? [["qualité", p.level] as [string, string]] : []),
          ["CPU par image", `${n(p.cpu, 1)} ms, max ${n(p.cpuMax, 1)}`],
          ["appels de dessin", n(p.calls)],
          ["triangles", n(p.triangles)],
          ["géométries, textures", `${n(p.geometries)}, ${n(p.textures)}`],
        ]
      : [["rendu", "aucun canvas"]];
    if (heap) rows.push(["tas JavaScript", `${n(heap / 1048576)} Mo`]);
    rows.push(["nœuds DOM", n(document.getElementsByTagName("*").length)]);
    this.el.replaceChildren(h("dl", {}, ...rows.flatMap(([k, v]) => [h("dt", {}, k), h("dd", {}, v)])), h("p", { class: "muted" }, "Immobile, le plateau ralentit exprès à 24 images/s, puis s'arrête."));
  }
}
