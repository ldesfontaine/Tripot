import { NAMES } from "./names.js";
import { daysOf } from "./board.js";
import { DEALS, MAIL } from "./cards.js";
import type { Due, JEvent, JPlayer, SaleItem } from "./engine.js";

/* Le journal d'une partie en français, commun à l'écran et au client de playtest. */

export const money = (n: number): string => `${Math.round(n).toLocaleString("fr-FR")} ¤`;
export const nameOf = (s: { players: JPlayer[] }, id: string | null): string => (id === null ? "la banque" : (s.players.find((p) => p.id === id)?.name ?? "?"));
export const DECK_NAMES = { courrier: "Courrier", affaires: NAMES.dealDeck, malus: NAMES.event, bonus: NAMES.event } as const;

/** « ses factures », « ses intérêts »… */
export const DUES: Record<Due, string> = { interest: "les intérêts des prêts", bills: "les factures", loans: "les prêts à échéance" };
export const itemTitle = (item: SaleItem, card: number): string => (item === "deal" ? DEALS : MAIL)[card]!.titre;

export function describeEvent(e: JEvent, s: { players: JPlayer[]; settings?: { houseRules: boolean } }): string {
  const DAYS = daysOf(!!s.settings?.houseRules);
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
    case "table": {
      const last = e.rounds.map((r) => r.map((x) => `${n(x.p)} ${x.d}`).join(", ")).join(" ; égalité, on relance : ");
      return `${e.why === "partie" ? NAMES.dice : "Commission"} : ${last}. ${n(e.winner)} gagne ${money(e.prize)}`;
    }
    case "jackpot":
      return `Un 6 ! ${n(e.p)} ramasse la cagnotte : ${money(e.amount)}`;
    case "clock":
      return `${NAMES.clock} : tout le monde recule d'une case${e.again.length ? `. Déjà sur ${NAMES.start}, une nouvelle paye pour ${e.again.map(n).join(", ")}` : ""}`;
    case "loan":
      return `${n(e.p)} emprunte ${money(e.amount)}${e.free ? " à taux zéro" : ""}${e.auto ? ", faute d'argent" : ""}`;
    case "repay":
      return `${n(e.p)} rembourse ${money(e.amount)}${e.auto ? ", à l'échéance" : ""}`;
    case "save":
      return `${n(e.p)} met ${money(e.amount)} sur son livret`;
    case "withdraw":
      return `${n(e.p)} retire ${money(e.amount)} de son livret${e.auto ? ", faute d'argent" : ""} (${money(e.fee)} de frais)`;
    case "gamble":
      return `${NAMES.need} : ${n(e.p)} mise ${money(e.stake)} et fait ${e.d}, ${e.won ? `la banque paie ${money(e.stake * 10)}` : "la mise va à la cagnotte"}`;
    case "bill":
      return `${n(e.p)} reçoit une facture : ${MAIL[e.card]!.titre} (${money(MAIL[e.card]!.montant!)})`;
    case "covered":
      return `L'assurance de ${n(e.p)} annule « ${MAIL[e.card]!.titre} » (${money(MAIL[e.card]!.montant!)})`;
    case "cover":
      return `${n(e.p)} prend une assurance : ${MAIL[e.card]!.titre} (${money(MAIL[e.card]!.montant!)} le jour de paye)`;
    case "tickets":
      return `${n(e.p)} fait valider ${e.cards.length > 1 ? `${e.cards.length} billets` : "son billet"} de loterie : ${money(e.amount)}`;
    case "payday":
      return `${NAMES.payday} de ${n(e.p)} (mois ${e.month}) : paye ${money(e.salary)}${e.earned ? `, intérêts du livret ${money(e.earned)}` : ""}${e.interest ? `, intérêts des prêts ${money(e.interest)}` : ""}, factures ${money(e.bills)}${e.due ? `, prêts à rendre ${money(e.due)}` : ""}`;
    case "need":
      return `Il manque ${money(e.missing)} à ${n(e.p)} pour payer ${DUES[e.due]}`;
    case "auction":
      return `${n(e.p)} met aux enchères « ${itemTitle(e.item, e.card)} »`;
    case "bid":
      return `${n(e.p)} offre ${money(e.amount)}`;
    case "sold":
      return `« ${itemTitle(e.item, e.card)} » : ${e.p ? `à ${n(e.p)}` : "personne n'en veut, la banque l'achète"} pour ${money(e.amount)}`;
    case "broke":
      return `${n(e.p)} ne peut plus payer et se retire du jeu`;
    case "done":
      return `${n(e.p)} a bouclé son dernier mois`;
    case "lastcall":
      return `${n(e.p)} a fini. Plus que ${e.turns} tours pour les autres, puis chacun touche sa dernière paye`;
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
