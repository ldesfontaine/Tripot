/* MonoFlop dans le client de playtest : état lisible, actions possibles, commandes. */
import {
  CURRENCY,
  FINE,
  LEVEL_NAMES,
  MAX_LEVEL,
  MonoFlop,
  NIGHTS,
  REGIONS,
  TILES,
  buildRefusal,
  coverPlan,
  levelCost,
  manageRefusal,
  liftCost,
  ownsRegion,
  netWorth,
  nextBid,
  ownedBy,
  pledgeOf,
  razeGain,
  redeemOf,
  regionTiles,
  sellRefusal,
  sitesFor,
  stock,
  tradeRefusal,
  type MonoFlopMove,
  type MView,
  type Offer,
} from "../../packages/shared/src/index.ts";

const { coverText, money, nameOf, offerText, pledgeText, specialText } = MonoFlop;
const T = (i: number) => TILES[i]!.name;

export function monoMyTurn(v: MView, me: string): boolean {
  if (v.ended) return false;
  if (v.stage.k === "auction") return v.stage.active.includes(me) && v.stage.bidder !== me;
  return v.trades.some((t) => t.to === me) || (v.stage.k === "debt" ? v.stage.p : v.players[v.turn]?.id) === me;
}

/** Tout ce qu'il faut pour décider d'un achat : prix, loyers par niveau, chantiers, région et ses propriétaires. */
export function tileSheet(v: MView, i: number): string {
  const t = TILES[i]!;
  const o = v.tiles[i]!;
  if (!t.price) return `${i} ${t.name} : ${specialText(t, v)}`;
  const lines = [`${i} ${t.name} · ${money(t.price)} · ${o.owner ? `à ${nameOf(v, o.owner)} (${LEVEL_NAMES[o.level]}${o.pledged ? ", en gage" : ""})` : "libre"} · gage ${money(pledgeOf(i))}, rachat ${money(redeemOf(i))}`];
  if (t.kind === "tribe") lines.push("  coutume : 4 % de l'argent du visiteur par tribu possédée (100 au minimum)");
  else {
    const full = !!o.owner && ownsRegion(v, o.owner, t.region!);
    lines.push(`  loyers${full ? " (région complète, terrain nu doublé)" : ""} : ${t.rents!.map((r, k) => `${LEVEL_NAMES[k]} ${full && k === 0 ? r * 2 : r}`).join(" · ")}`);
    lines.push(`  chantiers : ${t.costs!.slice(1).map((c, k) => `${LEVEL_NAMES[k + 1]} ${c}`).join(" · ")}`);
    lines.push(`  région ${REGIONS[t.region!]!.name} : ${regionTiles(t.region!).map((r) => `${T(r)} (${v.tiles[r]!.owner ? nameOf(v, v.tiles[r]!.owner) : "libre"})`).join(", ")}`);
  }
  if (o.pledged) lines.push(`  ${pledgeText(i)}`);
  return lines.join("\n");
}

function stageText(v: MView): string {
  const st = v.stage;
  switch (st.k) {
    case "roll":
      return v.doubles ? "relancer les dés après un double" : "lancer les dés";
    case "buy":
      return `acheter ou non ${T(st.tile)}`;
    case "auction":
      return `${st.lot === "build" ? "dernière maison (ou dernier hôtel) de la banque, à poser à" : st.lot === "estate" ? `biens d'un joueur ruiné (encore ${v.estate.length} après) :` : "enchère sur"} ${T(st.tile)} (prix catalogue ${money(TILES[st.tile]!.price!)}) · meilleure offre : ${st.bidder ? `${money(st.bid)} par ${nameOf(v, st.bidder)}` : "aucune"} · mise minimale ${money(nextBid(st))} · en lice : ${st.active.map((id) => nameOf(v, id)).join(", ")}`;
    case "debt":
      return `${nameOf(v, st.p)} : dette de ${money(st.debts.reduce((a, d) => a + d.amount, 0))} (${st.reason})`;
    case "done":
      return "gérer ses biens puis finir le tour";
    case "ended":
      return "partie terminée";
  }
}

export function monoState(v: MView, me: string | null, head: string): string {
  const cur = v.players[v.turn]!;
  const S = v.settings;
  const goal = S.maxRounds || S.timeLimitMin ? `le plus gros patrimoine ${S.maxRounds ? `au bout de ${S.maxRounds} tours` : `après ${S.timeLimitMin} min`}` : "le dernier debout";
  const lines = [
    head,
    v.ended ? `Tour ${v.round}, partie terminée` : `Tour ${v.round}${S.maxRounds ? ` sur ${S.maxRounds}` : ""} · à ${cur.name}${cur.id === me ? " (TOI)" : ""} · étape : ${stageText(v)}`,
    `Gagne : ${goal} (patrimoine = argent + prix des biens + bâtiments ; un bien en gage compte pour la moitié de son prix) · ${S.jackpot ? `cagnotte de la Place des Cocotiers : ${money(v.pot)}` : "pas de cagnotte"}`,
    `Règles : enchères ${S.auctions ? "oui" : "non"} · construire : région complète, sans gage, un étage d'écart au plus, à tout moment · double : on relance, au 3e Camp Est · retour à Tontouta +${S.lapBonus}`,
    `Banque : ${stock(v).houses} maisons, ${stock(v).hotels} hôtels`,
  ];
  const rank = [...v.players].filter((p) => !p.bankrupt).sort((a, b) => netWorth(v, b) - netWorth(v, a));
  for (const p of v.players) {
    const bons = Object.entries(p.vouchers).filter(([, n]) => n > 0).map(([k, n]) => `${n} bon ${{ exit: "sortie", rent: "loyer", build: "chantier" }[k]}`);
    const biens = ownedBy(v, p.id).map((i) => `${i}:${T(i)}${v.tiles[i]!.level ? `[${LEVEL_NAMES[v.tiles[i]!.level]}]` : ""}${v.tiles[i]!.pledged ? "(gage)" : ""}`);
    lines.push(
      p.bankrupt
        ? `- ${p.name} : FAILLITE`
        : `- ${rank.indexOf(p) + 1}. ${p.name}${p.id === me ? " (toi)" : ""} : ${money(p.cash)} · patrimoine ${money(netWorth(v, p))} · case ${p.pos} ${T(p.pos)}${p.held ? ` · AU CAMP EST (essai ${p.nights + 1} sur ${NIGHTS} : un double libère ; sinon ${FINE}${p.nights === NIGHTS - 1 ? ", dernier essai" : ""})` : ""}${bons.length ? ` · ${bons.join(", ")}` : ""}${biens.length ? ` · biens : ${biens.join(", ")}` : ""}`,
    );
  }
  if (v.stage.k === "buy" || v.stage.k === "auction") lines.push(tileSheet(v, v.stage.tile));
  for (const t of v.trades) {
    if (t.to === me) lines.push(`Offre #${t.id} de ${nameOf(v, t.from)} : tu reçois ${offerText(t.give, t.pledged)}, tu donnes ${offerText(t.get, t.pledged)}${tradeRefusal(v, t) ? ` (${tradeRefusal(v, t)})` : ""}`);
    else lines.push(`Offre #${t.id} de ${nameOf(v, t.from)} à ${nameOf(v, t.to)} : ${nameOf(v, t.from)} donne ${offerText(t.give, t.pledged)} et reçoit ${offerText(t.get, t.pledged)}`);
  }
  if (v.ended) lines.push(`PARTIE TERMINÉE · ${nameOf(v, v.ended.winner)} gagne · patrimoines : ${v.ended.ranking.map((id, k) => `${k + 1}. ${nameOf(v, id)} ${money(netWorth(v, v.players.find((p) => p.id === id)!))}`).join(", ")}`);
  return lines.join("\n");
}

export function monoActions(v: MView, meId: string, host: boolean): string {
  if (v.ended) return `Partie terminée. ${host ? "salon retour (relancer une partie) · " : "l'hôte peut relancer · "}dire <texte>`;
  const me = v.players.find((p) => p.id === meId);
  if (!me || me.bankrupt) return "Tu ne joues plus dans cette partie : etat · journal · dire <texte>";
  const out: string[] = [];
  const st = v.stage;
  const missing = (cost: number) => (me.cash < cost ? ` (il manque ${cost - me.cash})` : "");
  if (st.k === "auction") {
    if (st.active.includes(me.id)) out.push(`jouer encherir <montant>${st.lot === "build" ? " [case]" : ""} (au moins ${nextBid(st)}) · ${st.bidder === me.id ? "tu mènes" : `jouer retirer${v.estate.length ? " · jouer retirer tout (aucun des biens restants)" : ""}`}`);
    if (st.lot === "build" && st.active.includes(me.id)) out.push(`où la poser : ${sitesFor(v, me.id, v.tiles[st.tile]!.level + 1 === MAX_LEVEL).map((i) => `${i}:${T(i)}`).join(", ")}`);
  } else if ((st.k === "debt" ? st.p : v.players[v.turn]!.id) === me.id) {
    if (st.k === "roll") {
      if (me.held) out.push(`jouer lancer (un double te libère) · jouer amende (${FINE})${missing(FINE)}${me.vouchers.exit ? " · jouer bon-sortie" : ""}`);
      else out.push("jouer lancer");
    }
    if (st.k === "buy") {
      const t = TILES[st.tile]!;
      out.push(`jouer acheter (${t.price})${missing(t.price!)}`);
      out.push(`jouer passer${v.settings.auctions ? ` (enchère, première mise libre)` : ""}`);
    }
    const plan = coverPlan(v);
    if (plan?.steps.length) out.push(plan.missing ? `même en gageant et en vendant tout, il manquera ${plan.missing} : négocie ou jouer faillite` : `jouer couvrir (${coverText(plan.steps)}, puis payer)`);
    if (st.k === "debt") out.push(`jouer payer${missing(st.debts.reduce((a, d) => a + d.amount, 0))} · jouer vendre <case> · jouer gager <case>${plan?.missing ? " · jouer faillite" : ""}`);
    if (st.k === "done") out.push("jouer fin");
  }
  const busy = manageRefusal(v, me.id) !== null;
  const sites = busy ? [] : ownedBy(v, me.id).filter((i) => !buildRefusal(v, me.id, i));
  const blocked = busy ? [] : REGIONS.flatMap((_, r) => regionTiles(r).filter((i) => v.tiles[i]!.owner === me.id).slice(0, 1)).filter((i) => buildRefusal(v, me.id, i));
  if (blocked.length) out.push(`pas encore constructible : ${blocked.map((i) => `${REGIONS[TILES[i]!.region!]!.name} (${buildRefusal(v, me.id, i)})`).join(" · ")}`);
  if (sites.length) out.push(`chantiers possibles : ${sites.map((i) => `jouer construire ${i} (${T(i)}, ${LEVEL_NAMES[v.tiles[i]!.level + 1]}, ${me.vouchers.build ? "offert" : levelCost(TILES[i]!, v.tiles[i]!.level + 1)})`).join(" · ")}`);
  const mine = ownedBy(v, me.id);
  if (st.k !== "auction" && mine.some((i) => v.tiles[i]!.level)) out.push(`revendre : ${mine.filter((i) => !sellRefusal(v, i)).map((i) => `jouer vendre ${i}`).join(" · ") || mine.filter((i) => razeGain(v, i)).slice(0, 1).map((i) => `jouer raser ${i} (toute la région, +${razeGain(v, i)})`).join("")}`);
  if (!busy && mine.some((i) => v.tiles[i]!.pledged)) out.push(`racheter un gage : ${mine.filter((i) => v.tiles[i]!.pledged).map((i) => `jouer racheter ${i} (${liftCost(v, i)})`).join(" · ")}`);
  for (const t of v.trades) {
    if (t.to === me.id) out.push(`offre #${t.id} de ${nameOf(v, t.from)} (tu reçois ${offerText(t.give, t.pledged)}, tu donnes ${offerText(t.get, t.pledged)}) : jouer accepter ${t.id} · jouer refuser ${t.id}`);
    if (t.from === me.id) out.push(`ton offre #${t.id} : jouer annuler ${t.id}`);
  }
  out.push("échanger : jouer echanger <joueur> donne=argent:500,cases:3+5,bons:1 recoit=cases:6");
  out.push("divers : case <nom> (fiche complète) · dire <texte> · etat · journal [n] · attendre [s] · salon quitter");
  return out.join("\n");
}

/** Case par numéro ou par morceau de nom (« citrons », « goro »). */
export function findTile(s: string | undefined): number | string {
  if (!s) return "case manquante";
  if (/^\d+$/.test(s)) return TILES[Number(s)] ? Number(s) : `case inconnue : ${s}`;
  const plain = (x: string) => x.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const hits = TILES.filter((t) => plain(t.name).includes(plain(s)));
  if (hits.length === 1) return hits[0]!.i;
  return hits.length ? `plusieurs cases : ${hits.map((t) => `${t.i}:${t.name}`).join(", ")}` : `case inconnue : ${s}`;
}

function parseOffer(s: string | undefined): Offer | string {
  const o: Offer = { cash: 0, tiles: [], exits: 0 };
  for (const part of (s ?? "").split(",").filter(Boolean)) {
    const [k, val = ""] = part.split(":");
    if (k === "argent") o.cash = Number(val) || 0;
    else if (k === "bons") o.exits = Number(val) || 0;
    else if (k === "cases") {
      for (const c of val.split("+").filter(Boolean)) {
        const i = findTile(c);
        if (typeof i === "string") return i;
        o.tiles.push(i);
      }
    } else return `élément d'offre inconnu : ${k} (argent, cases ou bons)`;
  }
  return o;
}

export function monoParse(args: string[], v: MView): MonoFlopMove | string {
  const [k, a1, a2, a3] = args;
  const onTile = (kind: "build" | "sell" | "pledge" | "redeem" | "raze"): MonoFlopMove | string => {
    const i = findTile(args.slice(1).join(" "));
    return typeof i === "string" ? i : { k: kind, tile: i };
  };
  const simple: Record<string, MonoFlopMove> = {
    lancer: { k: "roll" },
    passer: { k: "decline" },
    retirer: { k: "pass" },
    fin: { k: "end" },
    payer: { k: "pay" },
    couvrir: { k: "cover" },
    faillite: { k: "bankrupt" },
    amende: { k: "bail" },
    "bon-sortie": { k: "exit" },
  };
  if (k === "retirer" && a1 === "tout") return { k: "pass", all: true };
  if (k && simple[k]) return simple[k];
  switch (k) {
    case "acheter":
      return { k: "buy" };
    case "encherir":
      if (!a2) return { k: "bid", amount: Number(a1) };
      {
        const tile = findTile(a2);
        return typeof tile === "string" ? tile : { k: "bid", amount: Number(a1), tile };
      }
    case "raser":
      return onTile("raze");
    case "construire":
      return onTile("build");
    case "vendre":
      return onTile("sell");
    case "gager":
      return onTile("pledge");
    case "racheter":
      return onTile("redeem");
    case "accepter":
      return { k: "accept", trade: Number(a1) };
    case "refuser":
      return { k: "reject", trade: Number(a1) };
    case "annuler":
      return { k: "cancel", trade: Number(a1) };
    case "echanger": {
      const to = v.players.find((p) => p.name.toLowerCase() === (a1 ?? "").toLowerCase());
      if (!to) return `joueur inconnu : ${a1}`;
      const give = parseOffer([a2, a3].find((x) => x?.startsWith("donne="))?.slice(6));
      const get = parseOffer([a2, a3].find((x) => x?.startsWith("recoit="))?.slice(7));
      if (typeof give === "string") return give;
      return typeof get === "string" ? get : { k: "propose", to: to.id, give, get };
    }
    default:
      return "coup inconnu : tape « actions » pour la liste.";
  }
}

export const MONO_HELP = `jouer <coup> (MonoFlop) :
    lancer · acheter · passer · encherir <n> [case] · retirer [tout] · fin · payer · couvrir (gage et vend le nécessaire, puis paie) · faillite
    amende · bon-sortie · construire|vendre|raser|gager|racheter <case>
    echanger <joueur> donne=argent:500,cases:3+5 recoit=cases:6 · accepter|refuser|annuler <id>
  <case> = numéro (0-${TILES.length - 1}) ou morceau du nom ; niveaux : ${LEVEL_NAMES.slice(1, MAX_LEVEL + 1).join(", ")} ; monnaie : ${CURRENCY}`;
