import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/jetbrains-mono";
import type { JView, MView } from "@tripot/shared";
import { renderDen } from "./den.js";
import { SLOT, renderDoor } from "./door.js";
import { posterJourDePaie, posterMonoflop, posterTheStick } from "./posters.js";

/* Atelier hors ligne : une scène par paramètre ?scene=…, les états viennent du script de rendu. */

declare global {
  interface Window {
    __views?: { monoflop: MView; jdp: JView };
    /** Morceau de l'image à garder, en fraction ; sinon tout. */
    __crop?: { x: number; y: number; w: number; h: number };
    __ready?: boolean;
  }
}

const host = document.getElementById("stage")!;
const scene = new URLSearchParams(location.search).get("scene");
await Promise.all(["800 40px 'Bricolage Grotesque Variable'", "600 20px 'DM Sans Variable'"].map((f) => document.fonts.load(f)));
if (scene === "den") await renderDen(host);
if (scene === "porte") await renderDoor(host, false);
if (scene === "judas") {
  await renderDoor(host, true);
  window.__crop = SLOT;
}
if (scene === "monoflop") await posterMonoflop(host, window.__views!.monoflop);
if (scene === "jour-de-paie") await posterJourDePaie(host, window.__views!.jdp);
if (scene === "thestick") await posterTheStick(host);
if (scene === "modeles") await (await import("./modeles.js")).reviewModels(host, new URLSearchParams(location.search));
if (scene === "passages") await (await import("./passages.js")).reviewPassages(host, new URLSearchParams(location.search));
if (scene === "vedette") await (await import("./vedette.js")).heroScene(host, new URLSearchParams(location.search));
if (scene === "perso") await (await import("./perso.js")).persoScene(host, new URLSearchParams(location.search));
if (scene === "classes") await (await import("./classes.js")).reviewClasses(host, new URLSearchParams(location.search));
if (scene === "stick-planche") await (await import("./stick-sheet.js")).stickSheet(host);
window.__ready = true;
