/* Jour de paie dans le client de playtest : affichage lisible, actions possibles, commandes. */
import { DAYS, DEALS, MAIL, JourDePaie, type JEvent, type JourDePaieMove, type JView } from "../../packages/shared/src/index.ts";

const name = (v: JView, id: string | null) => (id === null ? "la banque" : (v.players.find((p) => p.id === id)?.name ?? "?"));

export function jdpDescribe(e: JEvent, v: JView): string {
  const n = (id: string | null) => name(v, id);
  switch (e.e) {
    case "turn":
      return `— à ${n(e.p)}`;
    case "dice":
      return `${n(e.p)} · ${e.why} : ${e.d.join(" + ")}`;
    case "move":
      return `${n(e.p)} va ${e.to === 0 ? "au début du mois" : `au ${e.to} (${DAYS[e.to]!.name})`}`;
    case "pay":
      return `${n(e.from)} → ${e.pot && !e.to ? "cagnotte" : n(e.to)} : ${e.amount} (${e.why})`;
    case "pays":
      return `${e.list.map((x) => `${n(x.from)} → ${e.pot && !x.to ? "cagnotte" : n(x.to)} : ${x.amount}`).join(", ")} (${e.why})`;
    case "month":
      return `NOUVEAU MOIS ${e.month} pour tout le monde${e.first ? ` · ${n(e.first)}, le plus endetté, joue en premier` : ""}`;
    case "card":
      return `${n(e.p)} tire « ${e.title} » : ${e.text}${e.rule ? ` [${e.rule}]` : ""}`;
    case "deal":
      return e.sold ? `${n(e.p)} revend ${DEALS[e.card]!.titre} pour ${e.price}` : `${n(e.p)} acquiert ${DEALS[e.card]!.titre} (${e.price})`;
    case "loan":
      return `${n(e.p)} emprunte ${e.amount}${e.free ? " à taux zéro" : ""}`;
    case "repay":
      return `${n(e.p)} rembourse ${e.amount}`;
    case "bill":
      return `${n(e.p)} reçoit une facture : ${MAIL[e.card]!.titre}`;
    case "payday":
      return `JOUR DE PAIE de ${n(e.p)} (mois ${e.month}) : +${e.salary}, factures −${e.bills}, intérêts −${e.interest}`;
    case "skip":
      return `${n(e.p)} passe son tour`;
    case "vote":
      return `Vote « ${e.title} » : ${n(e.winner)} l'emporte (${Object.entries(e.tally).map(([id, k]) => `${n(id)} ${k}`).join(", ")})`;
    case "rps":
      return `Pierre-feuille-facture : ${n(e.a)} ${e.pa} contre ${n(e.b)} ${e.pb} → ${e.winner ? n(e.winner) : "égalité"}`;
    case "info":
      return e.text;
    case "end":
      return `FIN DE PARTIE · ${n(e.winner)} gagne`;
  }
}

export function jdpMyTurn(v: JView, me: string): boolean {
  if (v.ended) return false;
  const st = v.stage;
  if (st.k === "choice") return st.who === me;
  if (st.k === "vote") return st.voters.includes(me) && !st.votes[me];
  if (st.k === "rps") return (st.a === me || st.b === me) && !st.picks[me];
  return v.players[v.turn]?.id === me;
}

function stageText(v: JView): string {
  const st = v.stage;
  switch (st.k) {
    case "roll":
      return "lancer le dé";
    case "done":
      return "finir le tour (emprunter/rembourser si besoin)";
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

export function jdpState(v: JView, me: string | null, head: string): string {
  const cur = v.players[v.turn]!;
  const lines = [head, `Jour de paie · ${v.settings.months} mois · cagnotte ${v.pot} · c'est à ${cur.name}${cur.id === me ? " (TOI)" : ""} · étape : ${stageText(v)}`];
  for (const p of v.players) {
    const bills = p.bills.reduce((a, i) => a - MAIL[i]!.effet.montant, 0);
    lines.push(
      `- ${p.name}${p.id === me ? " (toi)" : ""} : ${p.left ? "A QUITTÉ" : `${p.cash} · mois ${p.month} · ${p.pos ? `le ${p.pos} (${DAYS[p.pos]!.name})` : "début du mois"}${p.finished ? " · FINI" : ""}${p.skip ? ` · passe ${p.skip} tour(s)` : ""}`}` +
        `${p.loan ? ` · prêt ${p.loan}` : ""}${p.freeLoan ? ` · prêt 0 % ${p.freeLoan}` : ""}${p.bills.length ? ` · ${p.bills.length} facture(s) en attente (${bills})` : ""}` +
        `${p.deals.length ? ` · affaires : ${p.deals.map((d) => `${DEALS[d.card]!.titre} (revente ${DEALS[d.card]!.prix_revente})`).join(", ")}` : ""}`,
    );
  }
  if (v.ended) lines.push(`PARTIE TERMINÉE · gagnant : ${name(v, v.ended.winner)} · scores : ${v.ended.ranking.map((id) => `${name(v, id)} ${v.ended!.scores[id]}`).join(", ")}`);
  return lines.join("\n");
}

export function jdpActions(v: JView, me: string): string {
  if (v.ended) return "Partie terminée. salon quitter · dire <texte>";
  const st = v.stage;
  const out: string[] = [];
  if (st.k === "choice" && st.who === me) out.push(`« ${st.title} » : ${st.options.map((o, k) => `jouer choisir ${k + 1} (${o.label})`).join(" · ")}`);
  if (st.k === "vote" && st.voters.includes(me) && !st.votes[me]) out.push(`vote : ${st.candidates.filter((c) => c !== me || st.candidates.length === 1).map((c) => `jouer voter ${name(v, c)}`).join(" · ")} (racontez d'abord dans le chat : dire <texte>)`);
  if (st.k === "rps" && (st.a === me || st.b === me) && !st.picks[me]) out.push("jouer pfc pierre · jouer pfc feuille · jouer pfc ciseaux (choix secret)");
  if (v.players[v.turn]?.id === me) {
    if (st.k === "roll") out.push("jouer lancer");
    if (st.k === "done") out.push("jouer fin");
    const mine = v.players[v.turn]!;
    mine.deals.forEach((_, k) => {
      const label = JourDePaie.dealAction(v, mine, k);
      if (label) out.push(`jouer utiliser ${k + 1} (${label})`);
    });
    if (st.k === "roll" || st.k === "done") out.push("banque : jouer emprunter <500|1000|…> · jouer rembourser <montant>");
  }
  if (!out.length) out.push("rien à faire pour l'instant : attendre [secondes]");
  out.push("divers : dire <texte> · etat · journal [n] · salon quitter");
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
    case "utiliser":
      return { k: "use", deal: Number(a1) - 1 };
    case "pfc":
      return a1 === "pierre" || a1 === "feuille" || a1 === "ciseaux" ? { k: "rps", pick: a1 } : "pfc pierre|feuille|ciseaux";
    case "emprunter":
      return { k: "borrow", amount: Number(a1) };
    case "rembourser":
      return { k: "repay", amount: Number(a1) };
    default:
      return "coup inconnu : tape « actions ».";
  }
}
