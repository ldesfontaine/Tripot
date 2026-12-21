import {
  CAFAT_MIN, CAFAT_PER_TILE, DECK_NAMES, DOUBLE_BONUS, FINE, LEVEL_NAMES, MonoFlop, REGIONS, RUAMM, SUGAR_TAX, TILES, TRIBE_MIN, TRIBE_SHARE,
  levelCost, ownsRegion, pledgeOf, redeemOf, regionTiles, rentFor, type MView, type Tile,
} from "@tripot/shared";
import { dot, h } from "../../ui/dom.js";

/* Fiches de cases : tout ce qu'il faut pour décider (région, propriétaires, loyers, coûts). */

const { money } = MonoFlop;
export const capital = (s: string): string => s[0]!.toUpperCase() + s.slice(1);

/** Ce que fait une case sans propriétaire. */
export function specialText(t: Tile, v: MView): string {
  switch (t.kind) {
    case "airport":
      return `Départ. Chaque retour à Tontouta rapporte ${money(v.settings.lapBonus)}.`;
    case "event":
    case "custom":
      return `Tire une carte « ${DECK_NAMES[t.kind]} ».`;
    case "police":
      return `Contrôle au dé. 1 ou 2 : Camp Est. 3 ou 4 : ${money(FINE)} d'amende. 5 ou 6 : bonne route.`;
    case "camp":
      return "Simple visite, sauf si la gendarmerie t'y a déposé.";
    case "plaza":
      return `${v.settings.jackpot ? `Rafle la cagnotte (${money(v.pot)}), puis` : "Tu peux"} prendre le bus vers un de tes biens.`;
    case "tax":
      return {
        cafat: `Paie ${money(CAFAT_PER_TILE)} par bien possédé (${money(CAFAT_MIN)} au minimum).`,
        tgc: "Paie 22 % du prix de ton bien le plus cher.",
        sugar: `Paie ${money(SUGAR_TAX)}.`,
        ruamm: `Chaque joueur donne ${money(RUAMM)} au plus pauvre.`,
      }[t.tax!];
    default:
      return "";
  }
}

/** Les cases de la région, avec leur propriétaire. */
function regionRow(v: MView, region: number, here: number): HTMLElement {
  return h(
    "ul",
    { class: "region-row" },
    ...regionTiles(region).map((i) => {
      const owner = v.players.find((p) => p.id === v.tiles[i]!.owner);
      return h("li", { class: i === here ? "here" : "" }, owner ? dot(owner.color) : h("span", { class: "swatch free" }), h("span", {}, TILES[i]!.name), h("span", { class: "muted" }, owner?.name ?? "libre"));
    }),
  );
}

/** Fiche d'un bien : loyers et coûts par niveau, région, propriétaire. */
export function propertyDetails(v: MView, i: number): HTMLElement[] {
  const t = TILES[i]!;
  const o = v.tiles[i]!;
  if (t.kind === "tribe")
    return [h("p", { class: "small" }, `Le visiteur fait la coutume : ${Math.round(TRIBE_SHARE * 100)} % de son argent par tribu que tu possèdes (${money(TRIBE_MIN)} au minimum).`)];
  const bonus = !!o.owner && v.settings.regionBonus && ownsRegion(v, o.owner, t.region!);
  const table = h("table", { class: "rents" }, h("tr", {}, h("th", {}, "Niveau"), h("th", {}, "Coût"), h("th", {}, "Loyer")));
  t.rents!.forEach((r, k) => {
    const shown = bonus ? Math.round((r * 1.5) / 10) * 10 : r;
    table.append(h("tr", { class: o.owner && o.level === k ? "on" : "" }, h("td", {}, capital(LEVEL_NAMES[k]!)), h("td", {}, k ? money(levelCost(t, k)) : ""), h("td", {}, money(shown))));
  });
  return [table, regionRow(v, t.region!, i), ...(bonus ? [h("p", { class: "small accent" }, "Région complète : loyers majorés de moitié.")] : [])];
}

export function priceLine(i: number): string {
  return `Prix ${money(TILES[i]!.price!)}, gage ${money(pledgeOf(i))}, rachat du gage ${money(redeemOf(i))}`;
}

/** Infobulle : l'essentiel en un coup d'œil. */
export function tooltip(v: MView, i: number): (Node | null)[] {
  const t = TILES[i]!;
  const o = v.tiles[i]!;
  const owner = v.players.find((p) => p.id === o.owner);
  const lines: (Node | null)[] = [h("strong", {}, t.name)];
  if (t.region !== undefined) lines.push(h("span", { class: "tip-region" }, dot(REGIONS[t.region]!.color), REGIONS[t.region]!.name));
  if (t.price === undefined) lines.push(h("span", {}, specialText(t, v)));
  else if (!owner) lines.push(h("span", {}, `Libre, ${money(t.price)}`));
  else {
    const cash = v.players.find((p) => p.id !== owner.id && !p.bankrupt)?.cash ?? 0;
    lines.push(h("span", { class: "tip-region" }, dot(owner.color), `${owner.name}${o.level ? `, ${LEVEL_NAMES[o.level]}` : ""}`));
    lines.push(h("span", {}, o.pledged ? "En gage : ne rapporte rien" : t.kind === "tribe" ? "Coutume : une part de l'argent du visiteur" : `Loyer actuel ${money(rentFor(v, i, cash))}`));
  }
  const here = v.players.filter((p) => p.pos === i && !p.bankrupt).map((p) => p.name);
  if (here.length) lines.push(h("span", { class: "muted" }, `Ici : ${here.join(", ")}`));
  return lines;
}

export function rules(v: MView): { title: string; items: [string, string][] } {
  const S = v.settings;
  const limit = [S.maxRounds ? `${S.maxRounds} tours` : "", S.timeLimitMin ? `${S.timeLimitMin} minutes` : ""].filter(Boolean).join(" ou ");
  const list = (o: Record<string, boolean>) => Object.entries(o).filter(([, on]) => on).map(([k]) => k).join(", ") || "aucune";
  return {
    title: "Le Tour du Caillou",
    items: [
      ["Gagner", limit ? `Avoir le plus gros patrimoine au bout de ${limit}, ou rester seul debout. Patrimoine : argent, prix des biens et bâtiments.` : "Être le dernier debout. Patrimoine : argent, prix des biens et bâtiments."],
      ["Ton tour", `Deux dés, tu avances et tu joues la case. Un double est une bonne pêche : ${money(DOUBLE_BONUS)} par point, sans rejouer.`],
      ["Terrains", `Achète le terrain libre où tu t'arrêtes${S.buyBuilt ? ", nu ou déjà bâti d'une case ou d'une maison" : ""}.${S.auctions ? " Si tu le laisses, il part aux enchères." : ""}`],
      ["Construire", [S.buildOnLanding ? "En t'arrêtant chez toi, tu améliores ce terrain." : "", S.regionBonus ? "Avec une région complète, tu construis partout chez toi, à tout moment, et les loyers prennent moitié en plus." : ""].filter(Boolean).join(" ") || "Désactivé."],
      ["Niveaux", "Case, maison, villa, hôtel : le bâtiment se transforme à chaque fois."],
      ["Tribus", "On y fait la coutume : une part de ton argent, selon le nombre de tribus du propriétaire. Les riches donnent plus."],
      ["Camp Est", "Sortie à la bonne conduite (9 aux dés, puis 7, puis libre), en payant une caution qui baisse chaque nuit, ou avec un bon."],
      ["Cocotiers", `${S.jackpot ? "Taxes et amendes, et rien d'autre, remplissent la cagnotte. S'y arrêter la rafle. " : ""}Le bus emmène ensuite vers un de tes biens.`],
      ["Dettes", "Vends des bâtiments (60 % du coût), mets en gage (60 % du prix, rachat à 75 %) ou négocie. Sinon, faillite."],
      ["Échanges", "À tout moment : argent, biens nus et bons de sortie, par le bouton sous le nom d'un joueur."],
      ["Règles actives", `${list({ enchères: S.auctions, "achat déjà bâti": S.buyBuilt, "construire chez soi": S.buildOnLanding, "région complète": S.regionBonus, cagnotte: S.jackpot })}.`],
    ],
  };
}
