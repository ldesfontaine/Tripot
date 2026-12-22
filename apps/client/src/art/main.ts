import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/jetbrains-mono";
import type { JView, MView } from "@tripot/shared";
import { renderDen } from "./den.js";
import { posterJourDePaie, posterMonoflop, posterTheStick } from "./posters.js";

/* Atelier hors ligne : une scène par paramètre ?scene=…, les états viennent du script de rendu. */

declare global {
  interface Window {
    __views?: { monoflop: MView; jdp: JView };
    __ready?: boolean;
  }
}

const host = document.getElementById("stage")!;
const scene = new URLSearchParams(location.search).get("scene");
await Promise.all(["800 40px 'Bricolage Grotesque Variable'", "600 20px 'DM Sans Variable'"].map((f) => document.fonts.load(f)));
if (scene === "den") await renderDen(host);
if (scene === "monoflop") await posterMonoflop(host, window.__views!.monoflop);
if (scene === "jour-de-paie") await posterJourDePaie(host, window.__views!.jdp);
if (scene === "thestick") await posterTheStick(host);
if (scene === "bernards") {
  const { openAtelier, posterBernards } = await import("../games/bernards/still.js");
  const q = new URLSearchParams(location.search);
  if (q.has("seed") || q.has("t")) await openAtelier(host, q);
  else posterBernards(host);
}
window.__ready = true;
