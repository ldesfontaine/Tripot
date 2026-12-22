/* Jour de paie dans le client de playtest : affichage lisible, actions possibles, commandes. */
import { DAYS, DEALS, GAME_TITLES, MAIL, JourDePaie, type JourDePaieMove, type JPlayer, type JView } from "../../packages/shared/src/index.ts";

const name = JourDePaie.nameOf;

export function jdpMyTurn(v: JView, me: string): boolean {
  if (v.ended) return false;
  const st = v.stage;
  if (st.k === "choice") return st.who === me;
  if (st.k === "vote") return st.voters.includes(me) && !st.votes[me];
  if (st.k === "rps") return (st.a === me || st.b === me) && !st.picks[me];
  return v.players[v.turn]?.id === me;
}

/** Ce qu'un joueur garde en réserve. */
function guards(p: JPlayer): string {
  const kept = [p.shields ? `matelas (prochain mauvais ${JourDePaie.NAMES.anEvent} annulé)` : "", p.billCancels ? "prochaine facture annulée" : "", p.coupons ? `${p.coupons} coupon(s)` : "", p.pans ? `${p.pans} poêle(s) à revendre 20` : "", p.boost ? `+${p.boost} cases au prochain dé` : ""].filter(Boolean);
  return kept.length ? ` · en réserve : ${kept.join(", ")}` : "";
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

/** Règle d'un jour, par numéro ou morceau de nom. */
export function jdpDay(q: string): string {
  const plain = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const hits = /^\d+$/.test(q) ? DAYS.filter((d) => d.d === Number(q)) : q ? DAYS.filter((d) => plain(d.name).includes(plain(q))) : [];
  return hits.length ? hits.map((d) => `${d.d ? `le ${d.d}, ` : ""}${d.name} : ${d.rule}`).join("\n") : "usage : case <jour ou nom>, par exemple « case 12 » ou « case loterie »";
}

const sale = (pos: number): string => {
  const d = JourDePaie.nextSaleDay(pos);
  return d ? `le ${d} (en s'arrêtant ou en passant)` : "le mois prochain";
};

export function jdpState(v: JView, me: string | null, head: string): string {
  const cur = v.players[v.turn]!;
  const lines = [head, `${GAME_TITLES["jour-de-paie"]} · ${v.settings.months} mois · cagnotte ${v.pot} · c'est à ${cur.name}${cur.id === me ? " (TOI)" : ""} · étape : ${stageText(v)}`];
  for (const p of v.players) {
    const bills = p.bills.reduce((a, i) => a - MAIL[i]!.effet.montant, 0);
    lines.push(
      `- ${p.name}${p.id === me ? " (toi)" : ""} : ${p.left ? "A QUITTÉ" : `${p.cash} · mois ${p.month} · ${p.pos ? `le ${p.pos} (${DAYS[p.pos]!.name})` : JourDePaie.NAMES.start}${p.finished ? " · FINI" : ""}${p.skip ? ` · passe ${p.skip} tour(s)` : ""}`}` +
        `${p.loan ? ` · prêt ${p.loan}` : ""}${p.freeLoan ? ` · prêt 0 % ${p.freeLoan}` : ""}${p.bills.length ? ` · ${p.bills.length} facture(s) en attente (${bills})` : ""}` +
        `${p.deals.length ? ` · ${JourDePaie.NAMES.deals} : ${p.deals.map((d) => `${DEALS[d.card]!.titre} (revente ${JourDePaie.resalePrice(p, d, v.settings.months)}, gardée ${JourDePaie.keptValue(d.card)})`).join(", ")}, prochaine vente ${sale(p.pos)}` : ""}` +
        `${guards(p)}${p.left ? "" : ` · score estimé ${JourDePaie.score(p)}`}${p.lastTurns !== null && !p.finished ? ` · plus que ${p.lastTurns} tour(s)` : ""}`,
    );
  }
  const mine = v.players.find((p) => p.id === me);
  if (mine && !v.ended && !mine.finished) lines.push(`Ta case : ${jdpDay(String(mine.pos))}`);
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
  if (v.players[v.turn]?.id === me) {
    if (st.k === "roll") out.push("jouer lancer");
    if (st.k === "done") out.push("jouer fin");
    const mine = v.players[v.turn]!;
    mine.deals.forEach((_, k) => {
      const label = JourDePaie.dealAction(v, mine, k);
      if (label) out.push(`jouer utiliser ${k + 1} (${label})`);
    });
    if (st.k === "roll" || st.k === "done") {
      const [more, back] = [JourDePaie.credit(mine), Math.min(JourDePaie.debt(mine), mine.cash)];
      const bank = [more ? `jouer emprunter <montant> (encore ${more} au plus)` : "", back > 0 ? `jouer rembourser <montant> (jusqu'à ${back})` : ""].filter(Boolean);
      if (bank.length) out.push(`banque : ${bank.join(" · ")}`);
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
