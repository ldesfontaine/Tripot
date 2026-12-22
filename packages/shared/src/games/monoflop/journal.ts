import { CAFAT_MIN, CAFAT_PER_TILE, CURRENCY, FINE, LEVEL_NAMES, RUAMM, SUGAR_TAX, TILES, pledgeOf, redeemOf, type Tile } from "./board.js";
import { CARDS, DECK_NAMES, VOUCHER_NAMES } from "./cards.js";
import type { CoverStep, MEvent, MState } from "./engine.js";
import type { Offer } from "./moves.js";

/* Le journal d'une partie en français, commun à l'écran et au client de playtest. */

export const money = (n: number): string => `${Math.round(n).toLocaleString("fr-FR")} ${CURRENCY}`;

export const nameOf = (s: Pick<MState, "players">, id: string | null): string => (id === null ? "la banque" : (s.players.find((p) => p.id === id)?.name ?? "?"));

/** Contenu d'un côté de l'offre ; un bien en gage est toujours signalé. */
export function offerText(o: Offer, pledged: number[] = []): string {
  const parts = [o.cash ? money(o.cash) : "", ...o.tiles.map((i) => `${TILES[i]!.name}${pledged.includes(i) ? " (en gage)" : ""}`), o.exits ? `${o.exits} bon${o.exits > 1 ? "s" : ""} de sortie` : ""];
  return parts.filter(Boolean).join(", ") || "rien";
}

const listText = (names: string[]): string => (names.length > 1 ? `${names.slice(0, -1).join(", ")} et ${names.at(-1)}` : (names[0] ?? ""));

/** Dans l'ordre où ça se passe : « gager Tomo et Voh, vendre 2 niveaux à Koné, gager Koné ». */
export function coverText(steps: CoverStep[]): string {
  const parts: string[] = [];
  for (let k = 0; k < steps.length; ) {
    const { how } = steps[k]!;
    const count = new Map<number, number>();
    for (; steps[k]?.how === how; k++) count.set(steps[k]!.tile, (count.get(steps[k]!.tile) ?? 0) + 1);
    const names = [...count].map(([i, n]) => (how === "pledge" ? TILES[i]!.name : `${n} niveau${n > 1 ? "x" : ""} à ${TILES[i]!.name}`));
    parts.push(`${how === "pledge" ? "gager" : "vendre"} ${listText(names)}`);
  }
  return parts.join(", ");
}

/** Ce que veut dire un gage, avec les montants de ce bien. */
export const pledgeText = (i: number): string =>
  `En gage : la banque avance ${money(pledgeOf(i))}, le bien reste à toi mais ne rapporte rien. Le récupérer coûte ${money(redeemOf(i))} ; d'ici là, il ne compte que pour ${money(TILES[i]!.price! - redeemOf(i))} dans ton patrimoine.`;

/** Ce que fait une case qui ne s'achète pas. */
export function specialText(t: Tile, s: Pick<MState, "settings" | "pot">): string {
  switch (t.kind) {
    case "airport":
      return `Départ. Chaque retour à Tontouta rapporte ${money(s.settings.lapBonus)}.`;
    case "event":
    case "custom":
      return `Tire une carte « ${DECK_NAMES[t.kind]} ».`;
    case "police":
      return `Contrôle au dé. 1 ou 2 : Camp Est. 3 ou 4 : ${money(FINE)} d'amende. 5 ou 6 : bonne route.`;
    case "camp":
      return "Simple visite, sauf si la gendarmerie t'y a déposé.";
    case "plaza":
      return `${s.settings.jackpot ? `Rafle la cagnotte (${money(s.pot)}), puis` : "Tu peux"} prendre le bus vers un de tes biens.`;
    case "tax":
      return {
        cafat: `Paie ${money(CAFAT_PER_TILE)} par bien possédé (${money(CAFAT_MIN)} au minimum).`,
        tgc: "Paie 22 % du prix de ton bien le plus cher.",
        sugar: `Paie ${money(SUGAR_TAX)}.`,
        ruamm: `Solidarité : chaque joueur donne ${money(RUAMM)} à celui qui a le moins d'argent liquide.`,
      }[t.tax!];
    default:
      return "";
  }
}

/** Une ligne de journal, ou null si l'événement n'y a pas sa place. */
export function describeEvent(e: MEvent, s: Pick<MState, "players">): string | null {
  const n = (id: string | null) => nameOf(s, id);
  const t = (i: number) => TILES[i]!.name;
  switch (e.e) {
    case "turn":
      return `Tour ${e.round}, à ${n(e.p)}`;
    case "dice": {
      const roll = e.d.join(" + ");
      if (e.why === "police") return `Contrôle de gendarmerie : ${n(e.p)} fait ${roll}`;
      if (e.why === "parole") return `${n(e.p)} tente la bonne conduite : ${roll}`;
      return `${n(e.p)} fait ${roll}${e.why === "move" && e.d[0] === e.d[1] ? ", bonne pêche !" : ""}`;
    }
    case "move":
      return `${n(e.p)} arrive à ${t(e.to)}`;
    case "pay":
      return `${n(e.from)} → ${e.pot && !e.to ? "la cagnotte" : n(e.to)} : ${money(e.amount)} (${e.why})`;
    case "buy":
      return `${n(e.p)} achète ${t(e.tile)} (${money(e.price)})`;
    case "card": {
      const c = CARDS[e.deck][e.card]!;
      return `${DECK_NAMES[e.deck]} pour ${n(e.p)} : « ${c.title} ». ${c.rule}`;
    }
    case "voucher":
      return `${n(e.p)} ${e.used ? "utilise" : "garde"} un bon « ${VOUCHER_NAMES[e.v]} »`;
    case "camp":
      return `${n(e.p)} dort au Camp Est`;
    case "free":
      return `${n(e.p)} sort du Camp Est (${{ parole: "bonne conduite", bail: "caution payée", exit: "bon de sortie", served: "peine purgée" }[e.how]})`;
    case "build":
      return `${n(e.p)} a maintenant ${e.level === 4 ? "un hôtel" : `une ${LEVEL_NAMES[e.level]}`} à ${t(e.tile)}`;
    case "sell":
      return `${n(e.p)} revend un niveau à ${t(e.tile)} (reste : ${LEVEL_NAMES[e.level]})`;
    case "pledge":
      return `${n(e.p)} ${e.on ? "met en gage" : "récupère"} ${t(e.tile)}`;
    case "auction":
      return `Enchère ouverte : ${t(e.tile)}, prix catalogue ${money(TILES[e.tile]!.price ?? 0)}`;
    case "bid":
      return `${n(e.p)} mise ${money(e.amount)}`;
    case "pass":
      return `${n(e.p)} se retire de l'enchère`;
    case "sold":
      return e.p ? `${t(e.tile)} adjugé à ${n(e.p)} pour ${money(e.amount)}` : `${t(e.tile)} : aucun preneur`;
    case "offer":
      return `${n(e.trade.from)} propose à ${n(e.trade.to)} : ${offerText(e.trade.give, e.trade.pledged)} contre ${offerText(e.trade.get, e.trade.pledged)}`;
    case "lapse":
      return `L'offre de ${n(e.trade.from)} à ${n(e.trade.to)} tombe : ${e.why}`;
    case "trade": {
      const [give, get] = [offerText(e.trade.give, e.trade.pledged), offerText(e.trade.get, e.trade.pledged)];
      const what = `${give} contre ${get}`;
      if (e.how === "accepted") return `Échange conclu : ${n(e.trade.from)} donne ${give}, ${n(e.trade.to)} donne ${get}`;
      return e.how === "refused" ? `${n(e.trade.to)} refuse l'offre de ${n(e.trade.from)} (${what})` : `${n(e.trade.from)} annule son offre à ${n(e.trade.to)} (${what})`;
    }
    case "debt":
      return `${n(e.p)} doit ${money(e.amount)} et n'a pas assez`;
    case "auto":
      return `Tour de ${n(e.p)} joué automatiquement`;
    case "bankrupt": {
      const names = (l: number[] | undefined) => listText((l ?? []).map((i) => TILES[i]!.name));
      return `${n(e.p)} fait faillite${e.to ? ` envers ${n(e.to)}` : ""}${e.tiles?.length ? `, qui reçoit ${names(e.tiles)}` : ""}${e.freed?.length ? `. De nouveau libre${e.freed.length > 1 ? "s" : ""} : ${names(e.freed)}` : ""}`;
    }
    case "end":
      return `Fin de partie : ${e.winner ? `${n(e.winner)} gagne` : "pas de gagnant"} (${{ last: "dernier debout", rounds: "limite de tours", time: "limite de temps" }[e.reason]})`;
  }
}
