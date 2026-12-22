import {
  BAIL, LEVEL_NAMES, MAX_LEVEL, MonoFlop, PAROLE, REGIONS, TILES,
  buildRefusal, coverPlan, levelCost, manageRefusal, netWorth, nextBid, ownedBy, pledgeOf, redeemOf, regionBuilt, regionTiles, resaleOf, sellRefusal,
  type Deck, type MEvent, type MonoFlopMove, type MPlayer, type MView,
} from "@tripot/shared";
import { sfx } from "../../sound.js";
import { h, hex } from "../../ui/dom.js";
import { BoardScreen, type SeatInfo, type Tag } from "../common/board-screen.js";
import { drawing } from "../common/card-art.js";
import { FAST } from "../common/prefs.js";
import type { GameScreenDeps } from "../registry.js";
import type { Board3D } from "./board3d.js";
import { faceOf } from "./card-art.js";
import { emblemBadge } from "./scene/emblems.js";
import { capital, priceLine, progress, propertyDetails, rules, tooltip } from "./sheet.js";
import { tradeCard, tradeForm } from "./trade.js";

/* Écran de MonoFlop : actions du tour, enchères, fiches de cases et échanges. */

const { money, coverText, describeEvent, nameOf, pledgeText, specialText } = MonoFlop;
const CARD_TONE: Record<Deck, string> = { event: "amber", custom: "mauve" };

export class MonoFlopScreen extends BoardScreen<MView, MEvent, MonoFlopMove, Board3D> {
  private selected: number | null = null;
  private confirmBankrupt = false;
  /** Tient la fenêtre d'échange à jour pendant que les autres jouent. */
  private refreshTrade: ((v: MView) => void) | null = null;
  private moment = "";

  constructor(deps: GameScreenDeps) {
    super(deps);
  }

  protected async createBoard(host: HTMLElement): Promise<Board3D> {
    const [{ Board3D }, pieces] = await Promise.all([import("./board3d.js"), FAST ? null : import("../common/three/pieces.js").then((m) => m.loadPieces("monoflop", m.MONOFLOP_PAWNS, m.MONOFLOP_BUILDINGS))]);
    return new Board3D(host, pieces, this.me);
  }

  protected notable(ev: MEvent): boolean {
    // Les loyers comptent, et tout ce qui touche à mon argent sans que je l'aie décidé.
    if (ev.e === "pay") return (!!ev.from && !!ev.to && ev.why !== "échange") || (!!ev.pot && !!ev.to) || ((ev.from === this.me || ev.to === this.me) && !["achat", "construction", "échange"].includes(ev.why));
    if (ev.e === "offer") return ev.trade.from === this.me || ev.trade.to === this.me;
    return ["buy", "sold", "build", "trade", "lapse", "camp", "debt", "bankrupt", "auto"].includes(ev.e);
  }

  protected money = money;
  protected describe = describeEvent;
  protected rules = rules;

  private player(v: MView, id: string | null = this.me): MPlayer | undefined {
    return v.players.find((p) => p.id === id);
  }

  // --- Animations --------------------------------------------------------------------------

  protected suspense(ev: MEvent): boolean {
    return ev.e === "dice" || ev.e === "move" || ev.e === "card" || ev.e === "camp";
  }

  protected async animate(ev: MEvent, prev: MView, next: MView): Promise<void> {
    const b = this.board!;
    const color = (id: string | null) => this.player(next, id)?.color;
    switch (ev.e) {
      case "turn":
        b.setTurn(ev.p);
        if (ev.p === this.me) sfx.turn();
        return;
      case "dice":
        return b.showDice(ev.d);
      case "move":
        return b.moveToken(ev.p, ev.from, ev.to, ev.steps);
      case "pay":
        // L'un paie tout de suite, l'autre touche quand les billets arrivent.
        if (ev.from) this.cash(ev.from, -ev.amount, prev);
        if (ev.from === this.me) sfx.pay();
        if (ev.pot && ev.to) b.setPot(next.pot);
        return b.pay(ev.from, ev.to, ev.amount, !!ev.pot, () => {
          if (ev.to) this.cash(ev.to, ev.amount, prev);
          if (ev.to === this.me) sfx.coin();
          if (ev.pot && !ev.to) b.setPot(next.pot);
        });
      case "buy":
        return b.claim(ev.tile, ev.p);
      case "sold":
        if (!ev.p) return;
        return b.claim(ev.tile, ev.p);
      case "card": {
        sfx.card();
        await b.drawCard(ev.deck);
        const c = MonoFlop.CARDS[ev.deck][ev.card]!;
        const { art, amount, plain } = faceOf(ev.deck, ev.card);
        return this.showCard({ art: drawing(art), amount, over: `${MonoFlop.DECK_NAMES[ev.deck]}, pour ${nameOf(next, ev.p)}`, title: c.title, text: c.text, rule: plain ? undefined : c.rule, tone: CARD_TONE[ev.deck], ms: 5200, dealt: true });
      }
      case "camp":
        sfx.jail();
        return b.showCamp(ev.p);
      case "free":
        return b.release(ev.p);
      case "build":
      case "sell":
        sfx.build();
        return b.buildAnim(ev.tile, ev.level);
      case "pledge":
        return b.pledge(ev.tile, ev.p, ev.on);
      case "auction":
        sfx.turn();
        return b.auction(ev.tile);
      case "bid":
        return b.bid(color(ev.p) ?? 0xffffff);
      case "debt":
      case "offer":
        return b.nudge(ev.e === "debt" ? ev.p : ev.trade.from, ev.e === "debt" ? -4.5 : 3);
      case "trade":
        if (ev.how === "refused" && ev.trade.from === this.me) this.deps.toast(`${nameOf(next, ev.trade.to)} refuse ton offre.`);
        if (ev.how !== "accepted") return;
        sfx.coin();
        return b.swap(ev.trade.from, ev.trade.to, ev.trade.give.tiles, ev.trade.get.tiles);
      case "auto":
        this.deps.toast(describeEvent(ev, next) ?? "");
        return;
      case "lapse":
        if (ev.trade.from === this.me || ev.trade.to === this.me) this.deps.toast(`${describeEvent(ev, next)}.`);
        return;
      case "bankrupt":
        sfx.bankrupt();
        this.deps.toast(`${describeEvent(ev, next)}.`);
        return b.bankrupt(ev.p, ev.to, ev.tiles ?? [], ev.freed ?? []);
      case "end":
        return this.fanfare(ev.winner);
    }
  }

  // --- Tour ------------------------------------------------------------------------------------

  protected title(v: MView): { over: string; title: string; mine: boolean; hint: string } {
    const cur = v.players[v.turn]!;
    const mine = cur.id === this.me;
    if (v.ended) return { over: "Partie terminée", title: `${nameOf(v, v.ended.winner)} gagne`, mine: false, hint: "" };
    const over = `Tour ${v.round}${v.settings.maxRounds ? ` sur ${v.settings.maxRounds}` : ""}${v.settings.jackpot ? `, cagnotte ${money(v.pot)}` : ""}`;
    const alive = v.players.filter((p) => !p.bankrupt).sort((a, b) => netWorth(v, b) - netWorth(v, a));
    const rank = alive.findIndex((p) => p.id === this.me) + 1;
    return { over: rank ? `${over}\nTu es ${rank === 1 ? "en tête" : `${rank}e`}` : over, title: mine ? "À toi de jouer" : `Au tour de ${cur.name}`, mine, hint: this.hint(v, cur, mine) };
  }

  private hint(v: MView, cur: MPlayer, mine: boolean): string {
    const st = v.stage;
    if (st.k === "auction") return `Enchère sur ${TILES[st.tile]!.name}.`;
    if (!mine) return { roll: "", buy: `Hésite à acheter ${st.k === "buy" ? TILES[st.tile]!.name : ""}.`, debt: "Cherche de quoi payer.", bus: "Attend le bus.", done: "", ended: "" }[st.k];
    switch (st.k) {
      case "roll":
        return !cur.held ? "" : PAROLE[cur.nights]! <= 2 ? "Camp Est, dernière nuit : tu sors au prochain lancer." : `Camp Est, nuit ${cur.nights + 1} : il faut ${PAROLE[cur.nights]} ou plus aux dés.`;
      case "buy":
        return `${TILES[st.tile]!.name} est libre.`;
      case "debt":
        return "Trouve l'argent, ou déclare faillite.";
      case "bus":
        return "Le bus passe : choisis un de tes biens, ou reste.";
      default:
        return this.nearly(v, cur);
    }
  }

  /** La région la plus avancée où il ne manque qu'un terrain : ce qui sépare le joueur de sa première maison. */
  private nearly(v: MView, p: MPlayer): string {
    for (let r = REGIONS.length - 1; r >= 0; r--) {
      const missing = regionTiles(r).filter((i) => v.tiles[i]!.owner !== p.id);
      if (missing.length !== 1) continue;
      const { owner } = v.tiles[missing[0]!]!;
      return `Il te manque ${TILES[missing[0]!]!.name}${owner ? ` (à ${nameOf(v, owner)})` : ", encore libre,"} pour construire : ${REGIONS[r]!.name}.`;
    }
    return "";
  }

  /** Un bouton par région réunie : le prochain chantier permis, le moins cher d'abord. */
  private sites(v: MView, me: MPlayer): HTMLElement[] {
    return REGIONS.flatMap((_, r) => {
      const next = regionTiles(r).filter((i) => !buildRefusal(v, me.id, i)).sort((a, b) => TILES[a]!.price! - TILES[b]!.price!)[0];
      return next === undefined ? [] : [this.buildButton(v, me, next)];
    });
  }

  protected override gameClock(v: MView, now: number): string | null {
    if (v.stage.k !== "auction") return null;
    return `Fin de l'enchère dans ${Math.max(0, Math.ceil((v.stage.deadline - now) / 1000))} s`;
  }

  protected override limitClock(v: MView, now: number): string | null {
    const limit = v.settings.timeLimitMin;
    if (!limit) return null;
    // Dernière minute à la seconde ; avant, à la minute.
    const left = Math.max(0, Math.ceil((v.startedAt + limit * 60_000 - now) / 1000));
    return left > 60 ? `Fin de la partie dans ${Math.round(left / 60)} min` : `Fin de la partie dans ${left} s`;
  }

  protected override move(m: MonoFlopMove): void {
    this.confirmBankrupt = false;
    super.move(m);
  }

  protected override anticipate(m: MonoFlopMove): void {
    if (m.k === "roll") this.board?.startShake();
  }

  protected renderActions(v: MView): void {
    const me = this.player(v);
    const box = this.actions;
    if (!me || me.bankrupt) return void box.append(h("p", { class: "muted" }, "Tu regardes la partie."));
    const st = v.stage;
    if (st.k === "auction") return this.renderAuction(v, me);
    if (v.players[v.turn]!.id !== me.id) return;
    switch (st.k) {
      case "roll": {
        box.append(this.button(me.held ? (PAROLE[me.nights]! <= 2 ? "Lancer et sortir" : "Tenter la bonne conduite") : "Lancer les dés", { k: "roll" }, { primary: true }));
        if (!me.held) return void box.append(...this.sites(v, me));
        // La dernière nuit, on sort de toute façon : rien à payer.
        if (PAROLE[me.nights]! <= 2) return;
        const bail = BAIL[me.nights]!;
        box.append(this.button(`Payer la caution, ${money(bail)}`, { k: "bail" }, { disabled: me.cash < bail }));
        if (me.vouchers.exit) box.append(this.button("Utiliser un bon de sortie", { k: "exit" }));
        return;
      }
      case "buy": {
        this.roomy = true;
        const t = TILES[st.tile]!;
        box.append(...propertyDetails(v, st.tile, me.id));
        const cost = t.price!;
        box.append(this.button(`Acheter, ${money(cost)}`, { k: "buy" }, { primary: true, disabled: me.cash < cost, ...(me.cash < cost ? { note: `il manque ${money(cost - me.cash)}` } : {}) }));
        box.append(this.button(v.settings.auctions ? "Laisser aux enchères" : "Laisser passer", { k: "decline" }));
        return;
      }
      case "bus":
        this.roomy = true;
        for (const i of st.options) if (i !== me.pos) box.append(this.button(TILES[i]!.name, { k: "bus", tile: i }));
        box.append(this.button("Rester aux Cocotiers", { k: "stay" }, { primary: true }));
        return;
      case "debt": {
        this.roomy = true;
        const total = st.debts.reduce((a, d) => a + d.amount, 0);
        const short = Math.max(0, total - me.cash);
        const plan = coverPlan(v)!;
        box.append(
          h("p", { class: "debt" }, `Tu dois ${money(total)} (${st.reason}).${short ? ` Il manque ${money(short)}.` : ""}`),
          !short
            ? this.button(`Payer ${money(total)}`, { k: "pay" }, { primary: true })
            : plan.missing
              ? h("p", {}, `Même en gageant et en vendant tout, il manquera ${money(plan.missing)}. Reste à négocier un échange.`)
              : this.button("Couvrir ma dette", { k: "cover" }, { primary: true, note: capital(coverText(plan.steps)) }),
        );
        if (short) box.append(h("p", { class: "muted small" }, "Pour choisir toi-même : clique un de tes biens, ou propose un échange. Un bien en gage reste à toi mais ne rapporte plus rien."));
        if (this.confirmBankrupt) box.append(this.button("Confirmer la faillite", { k: "bankrupt" }, { danger: true }));
        else box.append(h("button", { class: "btn danger", on: { click: () => ((this.confirmBankrupt = true), this.renderTurn()) } }, "Déclarer faillite"));
        return;
      }
      case "done": {
        box.append(this.button("Finir le tour", { k: "end" }, { primary: true }), ...this.sites(v, me));
      }
    }
  }

  private buildButton(v: MView, me: MPlayer, i: number): HTMLElement {
    const level = v.tiles[i]!.level + 1;
    const free = me.vouchers.build > 0;
    return this.button(`Construire à ${TILES[i]!.name}`, { k: "build", tile: i }, { note: `${LEVEL_NAMES[level]}, ${free ? "offert par ton bon" : money(levelCost(TILES[i]!, level))}` });
  }

  private renderAuction(v: MView, me: MPlayer): void {
    const st = v.stage;
    if (st.k !== "auction") return;
    this.roomy = true;
    const t = TILES[st.tile]!;
    const min = nextBid(st);
    this.actions.append(
      h("p", {}, st.bidder ? h("strong", {}, `${nameOf(v, st.bidder)} tient à ${money(st.bid)}.`) : "Aucune offre.", ` Prix catalogue ${money(t.price!)}.`),
      ...propertyDetails(v, st.tile, me.id),
    );
    if (!st.active.includes(me.id)) return void this.actions.append(h("p", { class: "muted" }, "Tu t'es retiré."));
    if (st.bidder === me.id) return void this.actions.append(h("p", { class: "accent" }, "Tu as la meilleure offre."));
    const row = h("div", { class: "bids" });
    [0, 200, 600].forEach((inc, k) => row.append(this.button(money(min + inc), { k: "bid", amount: min + inc }, { primary: k === 0, disabled: min + inc > me.cash })));
    this.actions.append(row, this.button("Je me retire", { k: "pass" }));
  }

  protected override onView(v: MView): void {
    this.refreshTrade?.(v);
    // Une décision arrive : la fiche ouverte avant elle se range.
    const now = `${v.round}.${v.turn}.${v.stage.k}`;
    if (now !== this.moment && this.roomy) this.selected = null;
    this.moment = now;
    // Une offre reçue se montre d'elle-même ; celle que j'ai faite attend dans le dossier du joueur.
    const { me } = this;
    this.fill(this.extra, v.trades.filter((t) => t.to === me).map((t) => {
      const card = tradeCard(v, t, me!, (k) => this.move({ k, trade: t.id }));
      card.dataset.k = String(t.id);
      return card;
    }));
    this.renderSheet();
  }

  // --- Joueurs -------------------------------------------------------------------------------------

  /** Le même signe que sur ses terrains : la couleur n'est jamais seule à dire qui possède quoi. */
  protected override badge(p: MPlayer, v: MView): Node {
    return emblemBadge(p.color, v.players.indexOf(p));
  }

  protected seat(p: MPlayer, v: MView): SeatInfo {
    const alive = v.players.filter((x) => !x.bankrupt).sort((a, b) => netWorth(v, b) - netWorth(v, a));
    const rank = alive.indexOf(p) + 1;
    const mine = ownedBy(v, p.id);
    const tags: Tag[] = [];
    if (p.held) tags.push({ text: "Camp Est", warn: true });
    if (p.bankrupt) tags.push({ text: "faillite" });
    const sent = v.trades.filter((t) => t.from === this.me && t.to === p.id);
    if (sent.length) tags.push({ text: "offre en attente" });
    const vouchers = (Object.entries(p.vouchers) as [MonoFlop.Voucher, number][]).filter(([, n]) => n).map(([k, n]) => `${MonoFlop.VOUCHER_NAMES[k]}${n > 1 ? ` ×${n}` : ""}`);
    /** Avancée de la région : ce qui sépare ce joueur de ses premiers chantiers. */
    const reach = (i: number) => {
      const { region } = TILES[i]!;
      if (region === undefined) return "";
      const { owned, total } = progress(v, region, p.id);
      return owned === total ? "complète" : `${owned} sur ${total}`;
    };
    // Par région, pour voir d'un coup d'œil ce qui manque.
    const estate = [...mine].sort((a, b) => (TILES[a]!.region ?? 99) - (TILES[b]!.region ?? 99) || a - b).map((i) => {
      const t = TILES[i]!;
      const o = v.tiles[i]!;
      const swatch = h("span", { class: "swatch" });
      swatch.style.backgroundColor = hex(t.region !== undefined ? REGIONS[t.region]!.color : 0x8a5a44);
      return h("li", {}, h("button", { class: `estate${o.pledged ? " pledged" : ""}`, on: { click: () => this.zoneClicked(i) } }, swatch, h("span", {}, t.name), h("span", { class: "muted" }, o.pledged ? "en gage" : o.level ? LEVEL_NAMES[o.level]! : reach(i))));
    });
    const me = this.player(v);
    const canTrade = me && !me.bankrupt && p !== me && !p.bankrupt && !v.ended;
    return {
      tags,
      worth: p.bankrupt ? "" : `${rank === 1 ? "1er" : `${rank}e`}, patrimoine ${money(netWorth(v, p))}`,
      out: p.bankrupt,
      body: [
        vouchers.length ? h("p", { class: "small" }, `Garde : ${vouchers.join(", ")}.`) : null,
        estate.length ? h("ul", { class: "estates" }, ...estate) : p.bankrupt ? null : h("p", { class: "muted small" }, "Aucun bien."),
        ...sent.map((t) => tradeCard(v, t, this.me!, (k) => this.move({ k, trade: t.id }))),
        canTrade ? h("button", { class: "btn propose", on: { click: () => this.openTrade(p.id) } }, "Proposer un échange") : null,
      ],
      key: JSON.stringify([canTrade, vouchers, sent, mine.map((i) => [i, v.tiles[i]!.level, v.tiles[i]!.pledged])]),
    };
  }

  private openTrade(to: string, wanted?: number): void {
    const v = this.view;
    const me = v && this.player(v);
    const other = v && this.player(v, to);
    if (!v || !me || !other) return;
    const send = (give: MonoFlop.Offer, get: MonoFlop.Offer) => {
      this.move({ k: "propose", to, give, get });
      this.dismissModal();
    };
    const form = tradeForm(v, me, other, wanted, send, () => this.dismissModal());
    this.openModal("wide", ...form.content);
    this.refreshTrade = form.refresh;
  }

  // --- Fiche d'une case --------------------------------------------------------------------------------

  protected tooltip(i: number, v: MView): (Node | null)[] {
    return tooltip(v, i);
  }

  protected zoneClicked(i: number | null): void {
    this.selected = i === this.selected ? null : i;
    this.renderSheet();
  }

  private renderSheet(): void {
    const v = this.view;
    const i = this.selected;
    this.board?.select(i);
    if (!v || i === null) {
      this.fill(this.overlay, []);
      return this.reframe();
    }
    const t = TILES[i]!;
    const o = v.tiles[i]!;
    const me = this.player(v);
    const owner = this.player(v, o.owner);
    const region = t.region !== undefined ? REGIONS[t.region]! : null;
    const band = h("div", { class: "sheet-band" });
    band.style.backgroundColor = region ? hex(region.color) : "";
    const sheet = h(
      "div",
      { class: "sheet", attrs: { "data-k": i } },
      band,
      h("button", { class: "close", attrs: { "aria-label": "Fermer" }, on: { click: () => this.zoneClicked(null) } }, "×"),
      region ? h("p", { class: "over" }, region.name) : null,
      h("h2", {}, t.name),
    );
    if (t.price === undefined) sheet.append(h("p", {}, specialText(t, v)));
    else {
      sheet.append(h("p", { class: "small" }, owner ? emblemBadge(owner.color, v.players.indexOf(owner)) : null, owner ? `Propriétaire : ${owner.name}${o.pledged ? ", bien en gage" : ""}` : "Libre"), ...propertyDetails(v, i, this.me), o.pledged && owner === me ? "" : h("p", { class: "muted small" }, priceLine(i)));
      if (me && owner === me && !v.ended) sheet.append(this.manage(v, me, i));
      if (me && !me.bankrupt && owner && owner !== me && !v.ended) sheet.append(h("div", { class: "row wrap" }, this.wish(v, i)));
    }
    this.fill(this.overlay, [sheet]);
    this.reframe();
  }

  /** Demander un terrain à son propriétaire : la fenêtre d'échange s'ouvre, le terrain déjà coché. */
  private wish(v: MView, i: number): HTMLElement {
    const owner = v.tiles[i]!.owner!;
    const built = regionBuilt(v, i);
    return h("button", { class: "btn", attrs: { disabled: built, title: built ? "Ses bâtiments doivent d'abord être vendus" : "" }, on: { click: () => this.openTrade(owner, i) } }, `Demander ${TILES[i]!.name} à ${nameOf(v, owner)}`);
  }

  private manage(v: MView, me: MPlayer, i: number): HTMLElement {
    const t = TILES[i]!;
    const o = v.tiles[i]!;
    const row = h("div", { class: "row wrap" });
    if (t.kind === "land" && o.level < MAX_LEVEL) {
      const no = buildRefusal(v, me.id, i) ?? manageRefusal(v, me.id);
      row.append(no ? h("p", { class: "muted small" }, no) : this.buildButton(v, me, i));
      // Ce qui manque appartient à quelqu'un : l'échange est à un clic.
      for (const r of regionTiles(t.region!)) if (v.tiles[r]!.owner && v.tiles[r]!.owner !== me.id) row.append(this.wish(v, r));
    }
    const kept = sellRefusal(v, i);
    if (o.level > 0 && kept) row.append(h("p", { class: "muted small" }, kept));
    if (o.level > 0 && !kept) row.append(this.button(`Vendre : ${capital(LEVEL_NAMES[o.level]!)}, +${money(resaleOf(t, o.level))}`, { k: "sell", tile: i }));
    if (!o.pledged && !regionBuilt(v, i)) row.append(this.button(`Mettre en gage, +${money(pledgeOf(i))}`, { k: "pledge", tile: i }, { title: pledgeText(i) }));
    if (o.pledged) row.append(h("p", { class: "muted small" }, pledgeText(i)), this.button(`Récupérer, ${money(redeemOf(i))}`, { k: "redeem", tile: i }, { disabled: me.cash < redeemOf(i) || !!manageRefusal(v, me.id) }));
    return row;
  }

  // --- Fin ---------------------------------------------------------------------------------------------------

  protected quitEffect(v: MView | null): string {
    if (!v || v.ended) return "Tu retournes à l'accueil.";
    return v.settings.leaveMode === "auto" ? "La partie continue : tes tours seront joués automatiquement et prudemment." : "Tu fais faillite : tes biens retournent à la banque et la partie continue.";
  }

  protected podium(v: MView): { over: string; title: string; how: string; rows: [string, string][] } {
    const end = v.ended!;
    return {
      over: { last: "Dernier debout", rounds: "Limite de tours atteinte", time: "Temps écoulé" }[end.reason],
      title: `${nameOf(v, end.winner)} rafle le Caillou`,
      how: "Classement au patrimoine : argent, prix des biens (moins les gages) et bâtiments.",
      rows: end.ranking.map((id) => {
        const p = this.player(v, id)!;
        return [`${p.name}${id === this.me ? " (toi)" : ""}`, p.bankrupt ? "faillite" : money(netWorth(v, p))];
      }),
    };
  }
}
