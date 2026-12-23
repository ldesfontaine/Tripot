/* Jour de paie dans le client de playtest : affichage lisible, actions possibles, commandes. */
import { DEALS, GAME_TITLES, MAIL, JourDePaie, type JourDePaieMove, type JView } from "../../packages/shared/src/index.ts";

const name = JourDePaie.nameOf;

export const jdpMyTurn = (v: JView, me: string): boolean => JourDePaie.waitingFor(v).includes(me);

function stageText(v: JView): string {
  const st = v.stage;
  switch (st.k) {
    case "roll":
      return "lancer le dé";
    case "done":
      return "le tour passe";
    case "need":
      return `${name(v, st.who)} doit ${st.amount} pour ${JourDePaie.DUES[st.due]} et n'a pas de quoi payer`;
    case "payday":
      return `${name(v, st.who)} a tout réglé : rendre des prêts, épargner, puis commencer le mois suivant`;
    case "auction":
      return `enchère sur « ${JourDePaie.itemTitle(st.item, st.card)} » (valeur ${JourDePaie.fairValue(st.item, st.card)}), vendue par ${name(v, st.seller)}, ${st.bidder ? `${name(v, st.bidder)} tient à ${st.bid}` : "aucune offre"}`;
    case "choice":
      return `${name(v, st.who)} choisit « ${st.title} » : ${st.text}`;
    case "vote":
      return `vote « ${st.title} » : ${st.text} (en attente de ${st.voters.filter((x) => !st.votes[x]).map((x) => name(v, x)).join(", ")})`;
    case "rps":
      return `pierre-feuille-ciseaux entre ${name(v, st.a)} et ${name(v, st.b)} (manche ${st.round})`;
    case "ended":
      return "partie terminée";
  }
}

/** Règle d'un jour, par numéro ou morceau de nom. */
export function jdpDay(q: string, house = false): string {
  const DAYS = JourDePaie.daysOf(house);
  const plain = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const hits = /^\d+$/.test(q) ? DAYS.filter((d) => d.d === Number(q)) : q ? DAYS.filter((d) => plain(d.name).includes(plain(q))) : [];
  return hits.length ? hits.map((d) => `${d.d ? `le ${d.d}, ` : ""}${d.name} : ${d.rule}`).join("\n") : "usage : case <jour ou nom>, par exemple « case 12 » ou « case loterie »";
}

const sale = (pos: number, house: boolean): string => {
  const d = JourDePaie.nextSaleDay(pos, house);
  return d ? `le ${d} (en s'y arrêtant)` : "le mois prochain";
};

export function jdpState(v: JView, me: string | null, head: string): string {
  const cur = v.players[v.turn]!;
  const lines = [head, `${GAME_TITLES["jour-de-paie"]} · ${v.settings.months} mois · cagnotte ${v.pot} · c'est à ${cur.name}${cur.id === me ? " (TOI)" : ""} · étape : ${stageText(v)}`];
  const house = v.settings.houseRules;
  const DAYS = JourDePaie.daysOf(house);
  for (const p of v.players) {
    const bills = JourDePaie.billsOf(p);
    const kept = p.mail.map((i) => MAIL[i]!).filter((c) => c.type === "loterie" || c.type === "besoin" || c.type.startsWith("assurance"));
    lines.push(
      `- ${p.name}${p.id === me ? " (toi)" : ""} : ${p.left ? (p.broke ? "RETIRÉ, INSOLVABLE" : "A QUITTÉ") : `${p.cash} · livret ${p.savings} · mois ${p.month} · ${p.pos ? `le ${p.pos} (${DAYS[p.pos]!.name})` : JourDePaie.NAMES.start}${p.finished ? " · FINI" : ""}${p.skip ? ` · passe ${p.skip} tour(s)` : ""}`}` +
        `${p.loans.length ? ` · ${p.loans.length} prêt(s) de ${JourDePaie.LOAN}, pris aux mois ${p.loans.join(", ")}` : ""}${p.freeLoan ? ` · prêt 0 % ${p.freeLoan}` : ""}${bills ? ` · à payer le 31 : ${bills}` : ""}` +
        `${kept.length ? ` · en main : ${kept.map((c) => `${c.titre}${c.montant ? ` (${c.montant})` : ""}`).join(", ")}` : ""}` +
        `${p.deals.length ? ` · ${JourDePaie.NAMES.deals} : ${p.deals.map((d) => `${DEALS[d]!.titre} (vaut ${DEALS[d]!.prix_revente})`).join(", ")}, prochaine vente ${sale(p.pos, house)}` : ""}` +
        `${p.left ? "" : ` · bilan estimé ${JourDePaie.score(p)}`}${p.lastTurns !== null && !p.finished ? ` · plus que ${p.lastTurns} tour(s)` : ""}`,
    );
  }
  const mine = v.players.find((p) => p.id === me);
  if (mine && !v.ended && !mine.finished) lines.push(`Ta case : ${jdpDay(String(mine.pos), house)}`);
  if (v.ended) lines.push(`PARTIE TERMINÉE · gagnant : ${name(v, v.ended.winner)} · scores : ${v.ended.ranking.map((id) => `${name(v, id)} ${v.ended!.scores[id]}`).join(", ")}`);
  return lines.join("\n");
}

export function jdpActions(v: JView, me: string, host: boolean): string {
  if (v.ended) return `Partie terminée. ${host ? "salon retour (relancer une partie) · " : "l'hôte peut relancer · "}dire <texte>`;
  const st = v.stage;
  const out: string[] = [];
  if (st.k === "choice" && st.who === me) out.push(`« ${st.title} » ${st.text}\n${st.options.map((o, k) => `jouer choisir ${k + 1} (${o.label})`).join(" · ")}`);
  if (st.k === "vote" && st.voters.includes(me) && !st.votes[me]) out.push(`vote : ${st.candidates.filter((c) => c !== me || st.candidates.length === 1).map((c) => `jouer voter ${name(v, c)}`).join(" · ")} (racontez d'abord dans le chat : dire <texte>)`);
  if (st.k === "rps" && (st.a === me || st.b === me) && !st.picks[me]) out.push("jouer pfc pierre · jouer pfc feuille · jouer pfc ciseaux (choix secret)");
  if (st.k === "roll" && v.players[v.turn]?.id === me) out.push("jouer lancer");
  if (st.k === "payday" && st.who === me) out.push("jouer fin (commencer le mois suivant)");
  if (st.k === "auction" && st.active.includes(me) && st.bidder !== me) out.push(`jouer encherir <montant> (${JourDePaie.nextBid(st)} au moins) · jouer passer`);
  const mine = v.players.find((p) => p.id === me);
  if (mine && JourDePaie.handsOn(v, me)) {
    const no = [JourDePaie.saveRefusal(v, mine), JourDePaie.loanRefusal(v, mine), JourDePaie.gambleRefusal(v, mine)];
    const money = [
      no[0] ? "" : "jouer epargner <montant>",
      mine.savings ? `jouer retirer <montant> (jusqu'à ${mine.savings}, ${JourDePaie.WITHDRAW_FEE} de frais)` : "",
      no[1] ? "" : `jouer emprunter (${JourDePaie.LOAN})`,
      st.k === "payday" && mine.loans.length && mine.cash >= JourDePaie.LOAN ? "jouer rembourser <nombre de prêts>" : "",
      no[2] ? "" : `jouer miser <montant> (« ${JourDePaie.NAMES.need} », moins de ${JourDePaie.MAX_STAKE})`,
    ].filter(Boolean);
    if (money.length) out.push(`argent : ${money.join(" · ")}`);
    if (st.k === "need") {
      const can = JourDePaie.rescues(v, mine, st.amount);
      if (can.sell) out.push([...mine.deals.map((d, k) => `jouer vendre carte ${k + 1} (${DEALS[d]!.titre})`), ...JourDePaie.covers(mine).map((c, k) => `jouer vendre assurance ${k + 1} (${MAIL[c]!.titre})`)].join(" · "));
      if (!can.sell && !can.withdraw && !can.borrow) out.push("jouer abandonner (se retirer du jeu)");
    }
  }
  if (!out.length) out.push("rien à faire pour l'instant : attendre [secondes]");
  out.push("divers : case <jour> (sa règle) · dire <texte> · etat · journal [n] · salon quitter");
  return out.join("\n");
}

export function jdpParse(args: string[], v: JView): JourDePaieMove | string {
  const [k, a1] = args;
  const st = v.stage;
  switch (k) {
    case "lancer":
      return { k: "roll" };
    case "fin":
      return { k: "end" };
    case "choisir": {
      if (st.k !== "choice") return "aucun choix en cours";
      const opt = st.options[Number(a1) - 1] ?? st.options.find((o) => o.id === a1);
      return opt ? { k: "choose", option: opt.id } : `option inconnue : ${a1} (1 à ${st.options.length})`;
    }
    case "voter": {
      const p = v.players.find((x) => x.name.toLowerCase() === (a1 ?? "").toLowerCase());
      return p ? { k: "vote", for: p.id } : `joueur inconnu : ${a1}`;
    }
    case "pfc":
      return a1 === "pierre" || a1 === "feuille" || a1 === "ciseaux" ? { k: "rps", pick: a1 } : "pfc pierre|feuille|ciseaux";
    case "epargner":
      return { k: "save", amount: Number(a1) };
    case "retirer":
      return { k: "withdraw", amount: Number(a1) };
    case "emprunter":
      return { k: "borrow" };
    case "rembourser":
      return { k: "repay", loans: Number(a1 ?? 1) };
    case "miser":
      return { k: "gamble", amount: Number(a1) };
    case "vendre":
      return { k: "auction", item: a1 === "assurance" ? "cover" : "deal", index: Number(args[2]) - 1 };
    case "encherir":
      return { k: "bid", amount: Number(a1) };
    case "passer":
      return { k: "pass" };
    case "abandonner":
      return { k: "giveup" };
    default:
      return "coup inconnu : tape « actions ».";
  }
}
