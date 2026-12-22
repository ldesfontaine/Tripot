import { NAMES } from "./names.js";
import { DAYS } from "./board.js";
import { DEALS, MAIL } from "./cards.js";
import type { JEvent, JPlayer } from "./engine.js";

/* Le journal d'une partie en français, commun à l'écran et au client de playtest. */

export const money = (n: number): string => `${Math.round(n).toLocaleString("fr-FR")} ¤`;
export const nameOf = (s: { players: JPlayer[] }, id: string | null): string => (id === null ? "la banque" : (s.players.find((p) => p.id === id)?.name ?? "?"));
export const DECK_NAMES = { courrier: "Courrier", affaires: NAMES.dealDeck, malus: NAMES.event, bonus: NAMES.event } as const;

export function describeEvent(e: JEvent, s: { players: JPlayer[] }): string {
  const n = (id: string | null) => nameOf(s, id);
  const to = (id: string | null, pot: boolean | undefined) => (pot && !id ? "la cagnotte" : n(id));
  switch (e.e) {
    case "turn":
      return `À ${n(e.p)}`;
    case "dice":
      return e.why === "déplacement" ? `${n(e.p)} fait ${e.d[0]}` : `${n(e.p)}, ${e.why} : ${e.result ?? e.d.join(" et ")}`;
    case "move":
      if (e.to > 0 && e.to < e.from) return `${n(e.p)} recule au ${e.to} (${DAYS[e.to]!.name}), sans jouer la case`;
      return `${n(e.p)} arrive ${e.to ? `au ${e.to} (${DAYS[e.to]!.name})` : `au ${NAMES.start}`}`;
    case "pay":
      return `${n(e.from)} → ${to(e.to, e.pot)} : ${money(e.amount)} (${e.why})`;
    case "pays":
      return `${e.why[0]!.toUpperCase()}${e.why.slice(1)} : ${e.list.map((x) => `${n(x.from)} → ${to(x.to, e.pot)} ${money(x.amount)}`).join(", ")}`;
    case "month":
      return `Mois ${e.month} pour tout le monde${e.first ? ` : ${n(e.first)}, le plus endetté, joue en premier` : ""}`;
    case "card":
      return `${DECK_NAMES[e.deck]} pour ${n(e.p)} : « ${e.title} ».${e.rule ? ` ${e.rule}` : ""}`;
    case "deal":
      if (e.sold) return `${n(e.p)} revend « ${DEALS[e.card]!.titre} » ${money(e.price)}`;
      return `${n(e.p)} acquiert « ${DEALS[e.card]!.titre} » (${e.price ? money(e.price) : "gratuit"})`;
    case "loan":
      return `${n(e.p)} emprunte ${money(e.amount)}${e.free ? " à taux zéro" : ""}`;
    case "repay":
      return `${n(e.p)} rembourse ${money(e.amount)}`;
    case "bill":
      return `${n(e.p)} reçoit une facture : ${MAIL[e.card]!.titre}`;
    case "payday":
      return `${NAMES.payday} de ${n(e.p)} (mois ${e.month}) : salaire ${money(e.salary)}, factures ${money(e.bills)}, intérêts ${money(e.interest)}`;
    case "lastcall":
      return `${n(e.p)} a fini. Plus que ${e.turns} tours pour les autres, puis chacun touche sa dernière paie`;
    case "auto":
      return `Tour de ${n(e.p)} joué automatiquement`;
    case "skip":
      return `${n(e.p)} passe son tour`;
    case "vote":
      return `${e.title} : ${n(e.winner)} l'emporte (${Object.entries(e.tally).map(([id, k]) => `${n(id)} ${k}`).join(", ")})`;
    case "rps":
      return `Pierre-feuille-facture : ${n(e.a)} ${e.pa}, ${n(e.b)} ${e.pb}, ${e.winner ? `${n(e.winner)} gagne` : "égalité"}`;
    case "info":
      return e.text;
    case "end":
      return `Fin de partie : ${n(e.winner)} gagne`;
  }
}
