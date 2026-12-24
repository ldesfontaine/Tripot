import { LEVEL_NAMES, MAX_LEVEL, MonoFlop, REGIONS, TILES, TRIBE_MIN, TRIBE_SHARE, levelCost, pledgeOf, redeemOf, type MView } from "@tripot/shared";
import { h, hex } from "../../ui/dom.js";
import { flipCard } from "../common/flip-card.js";
import { motif } from "./motifs.js";

/*
 * Les titres de propriété, façon carton : bandeau à la couleur et au dessin de la région, loyers et prix au recto ; au
 * verso, ce que la banque prête contre le titre. Le dessin est à nous.
 */

const { money } = MonoFlop;
const TRIBE_COLOR = 0x7a4a34;

export const deedColor = (i: number): number => (TILES[i]!.region === undefined ? TRIBE_COLOR : REGIONS[TILES[i]!.region!]!.color);
/** Sur le jaune, l'ocre ou le rose clair, l'encre ; ailleurs, le blanc cassé. */
const inkOn = (c: number): string => (((c >> 16) * 299 + ((c >> 8) & 255) * 587 + (c & 255) * 114) / 1000 > 140 ? "#241a22" : "#fbf5e8");

function band(i: number, over: string): HTMLElement {
  const el = h("header", { class: "deed-band" }, motif(TILES[i]!.region) as unknown as HTMLElement, h("div", {}, h("span", { class: "deed-over" }, over), h("strong", {}, TILES[i]!.name)));
  el.style.backgroundColor = hex(deedColor(i));
  el.style.color = inkOn(deedColor(i));
  return el;
}

/** Ce qui est bâti, en petits signes : un carré par maison, une barre pour l'hôtel. */
const pips = (level: number): HTMLElement => h("span", { class: "deed-pips", attrs: { "aria-hidden": "true" } }, ...(level === MAX_LEVEL ? [h("i", { class: "hotel" })] : Array.from({ length: level }, () => h("i"))));

const rent = (level: number, value: number, on: boolean): HTMLElement =>
  h("p", { class: on ? "deed-rent on" : "deed-rent" }, pips(level), h("span", {}, level ? LEVEL_NAMES[level]! : "terrain nu"), h("b", {}, money(value)));

/** Une somme en grand sous son nom. */
const figure = (label: string, value: number): HTMLElement => h("p", { class: "deed-figure" }, h("span", {}, label), h("b", {}, money(value)));

export function deed(v: Pick<MView, "tiles">, i: number): HTMLElement {
  const t = TILES[i]!;
  const region = t.region === undefined ? null : REGIONS[t.region]!;
  const level = v.tiles[i]!.level;
  const front = h(
    "article",
    { class: "deed-front" },
    band(i, region ? region.name : "Tribu"),
    t.rents
      ? h("div", { class: "deed-body" }, h("p", { class: "deed-head" }, "Loyers"), ...t.rents.map((r, k) => rent(k, r, k === level)), h("p", { class: "deed-note" }, "Toute la région à toi : le loyer du terrain nu double."))
      : h(
          "div",
          { class: "deed-body tribe" },
          h("p", { class: "deed-head" }, "La coutume"),
          h("p", { class: "deed-big" }, `${Math.round(TRIBE_SHARE * 100)} %`),
          h("p", { class: "deed-note" }, `de l'argent du visiteur, par tribu que tu possèdes. ${money(TRIBE_MIN)} au moins.`),
        ),
    t.rents ? h("div", { class: "deed-pair" }, figure("Une maison", levelCost(t, 1)), figure("Un hôtel", levelCost(t, MAX_LEVEL))) : null,
    h("footer", { class: "deed-pair deed-foot" }, figure("Prix", t.price!), figure("Hypothèque", pledgeOf(i))),
  );
  const back = h(
    "article",
    { class: "deed-back" },
    band(i, "En gage"),
    h(
      "div",
      { class: "deed-body" },
      h("div", { class: "deed-seal" }, motif(t.region) as unknown as HTMLElement),
      figure("La banque prête", pledgeOf(i)),
      figure("Pour le récupérer", redeemOf(i)),
      h("p", { class: "deed-note" }, "Le prêt et 10 %. Tant qu'il est en gage, ce titre ne rapporte rien."),
    ),
    h("footer", { class: "deed-pair deed-foot" }, figure("Prix", t.price!), h("p", { class: "deed-figure" }, h("span", {}, region ? "Région" : "Titre"), h("b", {}, region ? region.name : "Tribu"))),
  );
  return flipCard(front, back, "deed");
}
