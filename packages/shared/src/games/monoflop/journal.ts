import { CURRENCY, LEVEL_NAMES, TILES } from "./board.js";
import { CARDS, DECK_NAMES, VOUCHER_NAMES } from "./cards.js";
import type { MEvent, MState } from "./engine.js";
import type { Offer } from "./moves.js";

/* Le journal d'une partie en français, commun à l'écran et au client de playtest. */

export const money = (n: number): string => `${Math.round(n).toLocaleString("fr-FR")} ${CURRENCY}`;

export const nameOf = (s: Pick<MState, "players">, id: string | null): string => (id === null ? "la banque" : (s.players.find((p) => p.id === id)?.name ?? "?"));

export function offerText(o: Offer): string {
  const parts = [o.cash ? money(o.cash) : "", ...o.tiles.map((i) => TILES[i]!.name), o.exits ? `${o.exits} bon${o.exits > 1 ? "s" : ""} de sortie` : ""];
  return parts.filter(Boolean).join(", ") || "rien";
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
      return `${n(e.trade.from)} propose à ${n(e.trade.to)} : ${offerText(e.trade.give)} contre ${offerText(e.trade.get)}`;
    case "trade": {
      const what = `${offerText(e.trade.give)} contre ${offerText(e.trade.get)}`;
      if (e.how === "accepted") return `Échange conclu : ${n(e.trade.from)} donne ${offerText(e.trade.give)}, ${n(e.trade.to)} donne ${offerText(e.trade.get)}`;
      return e.how === "refused" ? `${n(e.trade.to)} refuse l'offre de ${n(e.trade.from)} (${what})` : `${n(e.trade.from)} annule son offre à ${n(e.trade.to)} (${what})`;
    }
    case "debt":
      return `${n(e.p)} doit ${money(e.amount)} et n'a pas assez`;
    case "auto":
      return `Tour de ${n(e.p)} joué automatiquement`;
    case "bankrupt":
      return `${n(e.p)} fait faillite${e.to ? ` au profit de ${n(e.to)}` : ""}`;
    case "end":
      return `Fin de partie : ${e.winner ? `${n(e.winner)} gagne` : "pas de gagnant"} (${{ last: "dernier debout", rounds: "limite de tours", time: "limite de temps" }[e.reason]})`;
  }
}
