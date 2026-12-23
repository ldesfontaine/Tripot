import {
  DOUBLES, FINE, HOTELS, HOUSES, LEVEL_NAMES, MonoFlop, NIGHTS, REGIONS, TILES, TRIBE_MIN, TRIBE_SHARE,
  REGION_BONUS, levelCost, ownsRegion, pledgeOf, redeemOf, regionTiles, rentFor, type MView,
} from "@tripot/shared";
import { dot, h } from "../../ui/dom.js";

/* Fiches de cases : tout ce qu'il faut pour décider (région, propriétaires, loyers, coûts). */

const { money, specialText } = MonoFlop;
export const capital = (s: string): string => s[0]!.toUpperCase() + s.slice(1);

/** Avancée d'une région pour un joueur : « 2 sur 3 à toi ». */
export function progress(v: MView, region: number, pid: string): { owned: number; total: number } {
  const all = regionTiles(region);
  return { owned: all.filter((i) => v.tiles[i]!.owner === pid).length, total: all.length };
}

/** Celui qui possède le plus de terrains dans la région ; à égalité, celui qui regarde. */
function leader(v: MView, region: number, me: string | null): string | null {
  const count = new Map<string, number>();
  for (const i of regionTiles(region)) {
    const { owner } = v.tiles[i]!;
    if (owner) count.set(owner, (count.get(owner) ?? 0) + 1);
  }
  const best = Math.max(0, ...count.values());
  if (me && best && count.get(me) === best) return me;
  return [...count].find(([, n]) => n === best)?.[0] ?? null;
}

/** Les terrains de la région, avec leur propriétaire et ce qui y est bâti. */
function regionRow(v: MView, region: number, here: number, me: string | null): HTMLElement {
  const top = leader(v, region, me);
  const { owned, total } = progress(v, region, top ?? "");
  const whose = top === null ? "personne n'y a de terrain" : `${owned} sur ${total} à ${top === me ? "toi" : MonoFlop.nameOf(v, top)}`;
  return h(
    "div",
    { class: "region-progress" },
    h("p", { class: "small" }, h("strong", {}, REGIONS[region]!.name), ` : ${whose}${owned === total ? ", région complète" : ""}`),
    h(
      "ul",
      { class: "region-row" },
      ...regionTiles(region).map((i) => {
        const o = v.tiles[i]!;
        const owner = v.players.find((p) => p.id === o.owner);
        const state = o.pledged ? ", en gage" : o.level ? `, ${LEVEL_NAMES[o.level]}` : "";
        return h("li", { class: i === here ? "here" : "" }, owner ? dot(owner.color) : h("span", { class: "swatch free" }), h("span", {}, TILES[i]!.name), h("span", { class: "muted" }, `${owner ? (owner.id === me ? "toi" : owner.name) : "libre"}${state}`));
      }),
    ),
  );
}

/** Fiche d'un bien : loyers et coûts par niveau, avancée de la région. */
export function propertyDetails(v: MView, i: number, me: string | null = null): HTMLElement[] {
  const t = TILES[i]!;
  const o = v.tiles[i]!;
  if (t.kind === "tribe")
    return [h("p", { class: "small" }, `Le visiteur fait la coutume : ${Math.round(TRIBE_SHARE * 100)} % de son argent par tribu que tu possèdes (${money(TRIBE_MIN)} au minimum).`)];
  const full = !!o.owner && ownsRegion(v, o.owner, t.region!);
  const table = h("table", { class: "rents" }, h("tr", {}, h("th", {}, "Niveau"), h("th", {}, "Coût"), h("th", {}, "Loyer")));
  t.rents!.forEach((r, k) => {
    table.append(h("tr", { class: o.owner && o.level === k ? "on" : "" }, h("td", {}, capital(LEVEL_NAMES[k]!)), h("td", {}, k ? money(levelCost(t, k)) : ""), h("td", {}, money(full && k === 0 ? r * REGION_BONUS : r))));
  });
  return [table, regionRow(v, t.region!, i, me), ...(full && o.level === 0 ? [h("p", { class: "small accent" }, "Région complète : le loyer d'un terrain nu est doublé.")] : [])];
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
      ["Gagner", `${limit ? `Avoir le plus gros patrimoine au bout de ${limit}, ou rester seul debout` : "Être le dernier debout"}. Patrimoine : argent, prix des biens (la moitié s'ils sont en gage) et bâtiments.`],
      ["Ton tour", `Deux dés, tu avances et tu joues la case. Un double se rejoue ; au ${DOUBLES}e double de suite, Camp Est. Chaque passage à Tontouta rapporte ${money(S.lapBonus)}.`],
      ["Terrains", `Achète le terrain libre où tu t'arrêtes, au prix affiché.${S.auctions ? " Si tu le laisses, il part aux enchères : la première mise est libre, et tu peux miser aussi." : ""}`],
      ["Construire", "Il faut tous les terrains de la région, sans aucun gage. Quatre maisons, puis un hôtel, en montant toute la région ensemble. À tout moment, même pendant le tour d'un autre, sauf s'il achète, paie ou enchérit."],
      ["Région complète", "Le loyer d'un terrain encore nu y est doublé. S'il t'en manque un, propose un échange à son propriétaire."],
      ["La banque", `Elle a ${HOUSES} maisons et ${HOTELS} hôtels, pas un de plus. S'il n'y en a plus, attends qu'un joueur en revende. Le dernier, si un autre joueur peut aussi le poser, va au plus offrant.`],
      ["Tribus", "On y fait la coutume : une part de ton argent, selon le nombre de tribus du propriétaire. Les riches donnent plus."],
      ["Camp Est", `Pour sortir : un double, ${money(FINE)}, ou un bon de sortie. Au ${NIGHTS}e essai raté, tu paies et tu avances. Tu touches quand même tes loyers.`],
      ...(S.jackpot ? [["Cocotiers", "Variante : taxes et amendes, et rien d'autre, remplissent la cagnotte. S'y arrêter la rafle."] as [string, string]] : []),
      ["Gages", "La banque prête la moitié du prix d'un bien. Il reste à toi, mais ne rapporte plus rien et bloque les chantiers de sa région. Le récupérer coûte le prêt et 10 %. Bâtiments à vendre d'abord, à moitié prix."],
      ["Dettes", "Un bouton gage et vend le strict nécessaire pour payer. Tu peux aussi choisir toi-même, ou céder un bien à ton créancier."],
      ["Faillite", "Seulement si tu ne peux plus payer. Le joueur à qui tu dois prend tout. Si c'est la banque, tes biens sont vendus un par un aux enchères."],
      ["Échanges", "À tout moment, sauf pour une région déjà bâtie : argent, biens et bons de sortie. Chacun apporte quelque chose : ni don, ni prêt. Un bien en gage coûte 10 % du prêt à celui qui le reçoit."],
      ["Règles actives", `${list({ enchères: S.auctions, cagnotte: S.jackpot })}.`],
    ],
  };
}
