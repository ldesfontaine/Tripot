import {
  BID_STEP, FINE, LEVEL_NAMES, MAX_LEVEL, MonoFlop, NIGHTS, REGIONS, TILES,
  HOTELS, HOUSES, buildRefusal, coverPlan, levelCost, liftCost, manageRefusal, netWorth, nextBid, ownedBy, pledgeOf, razeGain, regionBuilt, regionTiles, resaleOf, sellRefusal, sitesFor, stock,
  type Deck, type MEvent, type MonoFlopMove, type MPlayer, type MView,
} from "@tripot/shared";
import { sfx } from "../../sound.js";
import { h, hex } from "../../ui/dom.js";
import { BoardScreen, type SeatInfo, type Tag } from "../common/board-screen.js";
import { drawing } from "../common/card-art.js";
import { deal, turnable } from "../common/flip-card.js";
import { FAST, gentle } from "../common/prefs.js";
import type { GameScreenDeps } from "../registry.js";
import type { Board3D } from "./board3d.js";
import { faceOf } from "./card-art.js";
import { deed, deedColor } from "./deed.js";
import { emblemBadge } from "./scene/emblems.js";
import { capital, progress, regionDetails, rules, titleCard, tooltip } from "./sheet.js";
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
  /** Mise tapée à la main, et terrain choisi pour la dernière maison : gardés quand un autre surenchérit. */
  private typed = "";
  private site: number | null = null;
  /** La carte en train de rejoindre une main. */
  private dealing: { skip: () => void } | null = null;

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
    if (ev.e === "exempt") return ev.p === this.me;
    return ["buy", "dry", "sold", "build", "trade", "lapse", "camp", "debt", "bankrupt", "auto"].includes(ev.e);
  }

  protected money = money;
  protected describe = (ev: MEvent, v: MView): string | null => (ev.e === "exempt" && ev.p === this.me ? "Rien à payer : tu n'as pas de terrain" : describeEvent(ev, v));
  protected rulesOf = rules;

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
        return this.acquire(ev.tile, ev.p, next);
      case "sold":
        if (!ev.p || ev.lot === "build") return;
        return this.acquire(ev.tile, ev.p, next);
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
        if (ev.how === "refused" && ev.trade.from === this.me) this.announce(`${nameOf(next, ev.trade.to)} refuse ton offre.`);
        if (ev.how !== "accepted") return;
        sfx.coin();
        return b.swap(ev.trade.from, ev.trade.to, ev.trade.give.tiles, ev.trade.get.tiles);
      case "auto":
        this.announce(describeEvent(ev, next) ?? "");
        return;
      case "lapse":
        if (ev.trade.from === this.me || ev.trade.to === this.me) this.announce(`${describeEvent(ev, next)}.`);
        return;
      case "bankrupt":
        sfx.bankrupt();
        this.announce(`${describeEvent(ev, next)}.`);
        return b.bankrupt(ev.p, ev.to, ev.tiles ?? [], ev.freed ?? []);
      case "end":
        return this.fanfare(ev.winner);
    }
  }

  /** Le terrain change de main sur le plateau, puis son titre arrive, se retourne et rejoint la main de l'acheteur. */
  private async acquire(i: number, pid: string, v: MView): Promise<void> {
    const b = this.board!;
    await b.claim(i, pid);
    if (FAST || gentle() || document.hidden || b.hurry) return;
    sfx.card();
    const card = deal(this.el, deed(v, i), () => this.el.querySelector(`.seat[data-pid="${CSS.escape(pid)}"] .chip`), b.speed);
    this.dealing = card;
    await card.done;
    this.dealing = null;
  }

  protected override catchUp(): void {
    super.catchUp();
    this.dealing?.skip();
  }

  override destroy(): void {
    this.dealing?.skip();
    super.destroy();
  }

  /** Les titres d'un joueur, à retourner d'un clic ; un bien en gage est posé côté verso. */
  private openHand(v: MView, p: MPlayer): void {
    const mine = this.sorted(v, p.id);
    const cards = mine.map((i) => turnable(deed(v, i), TILES[i]!.name, v.tiles[i]!.pledged));
    this.openModal(
      "wide",
      h("h2", {}, p.id === this.me ? "Mes titres" : `Les titres de ${p.name}`),
      h("p", { class: "muted small" }, "Un clic retourne la carte. Un bien en gage est posé côté verso."),
      h("div", { class: "deed-grid" }, ...cards),
      h("div", { class: "row end" }, h("button", { class: "btn primary", on: { click: () => this.dismissModal() } }, "Fermer")),
    );
  }

  /** Par région, pour voir d'un coup d'œil ce qui manque. */
  private sorted(v: MView, pid: string): number[] {
    return [...ownedBy(v, pid)].sort((a, b) => (TILES[a]!.region ?? 99) - (TILES[b]!.region ?? 99) || a - b);
  }

  // --- Tour ------------------------------------------------------------------------------------

  protected title(v: MView): { over: string; title: string; mine: boolean; hint: string } {
    const cur = v.players[v.turn]!;
    if (v.ended) return { over: "Partie terminée", title: `${nameOf(v, v.ended.winner)} gagne`, mine: false, hint: "" };
    const over = `Tour ${v.round}${v.settings.maxRounds ? ` sur ${v.settings.maxRounds}` : ""}${v.settings.jackpot ? `, cagnotte ${money(v.pot)}` : ""}`;
    // Une dette peut tomber sur un autre que celui dont c'est le tour.
    const who = v.stage.k === "debt" ? this.player(v, v.stage.p)! : cur;
    const mine = who.id === this.me;
    const again = v.stage.k === "roll" && v.doubles > 0;
    // Une enchère concerne toute la table, pas seulement celui dont c'est le tour.
    const title = v.stage.k === "auction" ? "Aux enchères" : who !== cur ? (mine ? "À toi de payer" : `${who.name} doit payer`) : mine ? (again ? "Double ! Relance" : "À toi de jouer") : `Au tour de ${cur.name}`;
    return { over, title, mine, hint: this.hint(v, who, mine) };
  }

  private hint(v: MView, cur: MPlayer, mine: boolean): string {
    const st = v.stage;
    if (st.k === "auction") {
      const hotel = v.tiles[st.tile]!.level + 1 === MAX_LEVEL;
      if (st.lot === "build") return hotel ? "Le dernier hôtel de la banque." : "La dernière maison de la banque.";
      return st.lot === "estate" ? `La banque vend ${TILES[st.tile]!.name}${v.estate.length ? `, puis ${v.estate.length} autre${v.estate.length > 1 ? "s" : ""}` : ""}.` : `Enchère sur ${TILES[st.tile]!.name}.`;
    }
    const again = st.k === "roll" && v.doubles > 0;
    if (!mine) return { roll: again ? `Un double : ${cur.name} relance.` : cur.held ? "Au Camp Est." : "", buy: `Hésite à acheter ${st.k === "buy" ? TILES[st.tile]!.name : ""}.`, debt: "Cherche de quoi payer.", done: "", ended: "" }[st.k];
    switch (st.k) {
      case "roll":
        if (again) return v.doubles === 1 ? "" : "Attention : un troisième double de suite mène au Camp Est.";
        if (!cur.held) return "";
        return cur.nights + 1 >= NIGHTS ? `Camp Est, dernier essai. Sans double, tu paies ${money(FINE)} et tu avances.` : `Camp Est, essai ${cur.nights + 1} sur ${NIGHTS} : un double te libère.`;
      case "buy":
        return `${TILES[st.tile]!.name} est libre.`;
      case "debt":
        return "Trouve l'argent en vendant ou en gageant.";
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

  /** Un bouton par région réunie : le prochain chantier permis, le moins cher d'abord. Même pendant le tour d'un autre. */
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
    if (st.k === "debt" ? st.p !== me.id : v.players[v.turn]!.id !== me.id) return void box.append(...this.sites(v, me));
    switch (st.k) {
      case "roll": {
        const last = me.nights + 1 >= NIGHTS;
        box.append(this.button(me.held ? (last ? "Dernier essai" : "Tenter un double") : v.doubles ? "Relancer les dés" : "Lancer les dés", { k: "roll" }, { primary: true }));
        if (me.held) {
          box.append(this.button("Payer et sortir", { k: "bail" }, { disabled: me.cash < FINE, note: money(FINE) }));
          if (me.vouchers.exit) box.append(this.button("Utiliser un bon de sortie", { k: "exit" }));
        }
        return void box.append(...this.sites(v, me));
      }
      case "buy": {
        this.roomy = true;
        const t = TILES[st.tile]!;
        box.append(titleCard(v, st.tile));
        const cost = t.price!;
        box.append(this.button(`Acheter, ${money(cost)}`, { k: "buy" }, { primary: true, disabled: me.cash < cost, ...(me.cash < cost ? { note: `il manque ${money(cost - me.cash)}` } : {}) }));
        box.append(this.button(v.settings.auctions ? "Laisser aux enchères" : "Laisser passer", { k: "decline" }), ...regionDetails(v, st.tile, me.id));
        return;
      }
      case "debt": {
        this.roomy = true;
        const total = st.debts.reduce((a, d) => a + d.amount, 0);
        const short = Math.max(0, total - me.cash);
        const plan = coverPlan(v)!;
        const mine = ownedBy(v, me.id);
        box.append(
          h("p", { class: "debt" }, `Tu dois ${money(total)} (${st.reason}).${short ? ` Il manque ${money(short)}.` : ""}`),
          !short
            ? this.button(`Payer ${money(total)}`, { k: "pay" }, { primary: true })
            : plan.missing
              ? h("p", {}, `Même en gageant et en vendant tout, il manquera ${money(plan.missing)}. ${mine.length ? "Reste à vendre un bien à un joueur, ou la faillite." : "C'est la faillite."}`)
              : this.button("Couvrir ma dette", { k: "cover" }, { primary: true, note: capital(coverText(plan.steps)) }),
        );
        if (short && mine.length) box.append(h("p", { class: "muted small" }, "Pour choisir toi-même : clique un de tes biens, ou propose un échange. Un bien en gage reste à toi mais ne rapporte plus rien."));
        // On ne fait pas faillite tant qu'on peut payer.
        if (!plan.missing) return;
        const heir = st.debts.length === 1 ? st.debts[0]!.to : null;
        if (this.confirmBankrupt) box.append(this.button("Confirmer la faillite", { k: "bankrupt" }, { danger: true, note: heir ? `${nameOf(v, heir)} prend tout` : "tes biens sont vendus aux enchères" }));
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
    const no = manageRefusal(v, me.id);
    return this.button(`Construire à ${TILES[i]!.name}`, { k: "build", tile: i }, {
      note: `${level === MAX_LEVEL ? "hôtel" : level === 1 ? "1re maison" : `${level}e maison`}, ${money(levelCost(TILES[i]!, level))}`,
      aside: v.players[v.turn]!.id !== me.id,
      ...(no ? { disabled: true, title: no } : {}),
    });
  }

  /** Terrain refusé, biens d'un joueur ruiné, ou dernière maison de la banque : le même panneau. */
  private renderAuction(v: MView, me: MPlayer): void {
    const st = v.stage;
    if (st.k !== "auction") return;
    const build = st.lot === "build";
    const box = this.actions;
    const mine = build ? sitesFor(v, me.id, v.tiles[st.tile]!.level + 1 === MAX_LEVEL) : [];
    // La dernière maison ne regarde que ceux qui peuvent la poser.
    if (build && !st.active.includes(me.id)) return void box.append(h("p", { class: "muted small" }, `${nameOf(v, st.bidder)} et d'autres se la disputent.`));
    this.roomy = true;
    if (this.site === null || !mine.includes(this.site)) this.site = build ? (st.sites?.[me.id] ?? mine[0] ?? null) : null;
    const tile = build && this.site !== null ? this.site : st.tile;
    const t = TILES[tile]!;
    box.append(
      h("p", {}, st.bidder ? h("strong", {}, `${st.bidder === me.id ? "Tu tiens" : `${nameOf(v, st.bidder)} tient`} à ${money(st.bid)}.`) : h("strong", {}, "La première mise est libre."), build ? ` Elle vaut ${money(levelCost(t, v.tiles[tile]!.level + 1))} sur ton titre.` : ` Prix catalogue ${money(t.price!)}.`),
    );
    if (build && mine.length > 1) {
      const pick = h("select", { attrs: { "aria-label": "Où la poser" }, on: { change: () => ((this.site = Number(pick.value)), this.renderTurn()) } }, ...mine.map((i) => h("option", { attrs: { value: i, selected: i === tile } }, TILES[i]!.name)));
      box.append(h("label", { class: "field" }, h("span", { class: "field-label" }, "Où la poser"), pick));
    } else if (build) box.append(h("p", { class: "small" }, `Elle irait à ${t.name}.`));
    box.append(titleCard(v, tile));
    if (!st.active.includes(me.id)) return void box.append(h("p", { class: "muted" }, "Tu t'es retiré."));
    if (st.bidder === me.id) return void box.append(h("p", { class: "accent" }, build ? "Elle est à toi si personne ne surenchérit." : "Tu as la meilleure offre."));
    const min = nextBid(st);
    const move = (amount: number): MonoFlopMove => ({ k: "bid", amount, ...(build ? { tile } : {}) });
    // De petits pas au début, puis de quoi monter vite : selon le prix du bien.
    const step = Math.max(BID_STEP, Math.round((build ? st.bid : t.price!) / 20 / 50) * 50);
    const row = h("div", { class: "bids" });
    [min, st.bid + step, st.bid + step * 4].forEach((amount, k) => row.append(this.button(money(amount), move(amount), { primary: k === 0, disabled: amount > me.cash })));
    box.append(row, this.ownBid(min, me.cash, move), this.button(build ? "Je la laisse" : "Je me retire", { k: "pass" }));
    if (st.lot === "estate" && v.estate.length) box.append(this.button("Passer toute la vente", { k: "pass", all: true }, { note: `encore ${v.estate.length + 1} biens` }));
  }

  /** Une mise au choix. Ce qui est tapé reste, même si quelqu'un surenchérit entre-temps. */
  private ownBid(min: number, cash: number, move: (amount: number) => MonoFlopMove): HTMLElement {
    const send = () => {
      const amount = Math.floor(Number(field.value));
      if (amount < min || amount > cash) return this.deps.toast(amount > cash ? "Tu n'as pas cette somme." : `Mise minimale : ${money(min)}.`);
      this.typed = "";
      this.move(move(amount));
    };
    const field = h("input", { attrs: { type: "number", min, max: cash, step: BID_STEP, placeholder: "Ta mise", "aria-label": "Ta mise", "data-min": min }, on: { input: () => (this.typed = field.value) } });
    field.value = this.typed;
    field.addEventListener("keydown", (e) => e.key === "Enter" && send());
    if (document.activeElement?.matches(".own-bid input")) queueMicrotask(() => field.isConnected && field.focus());
    return h("div", { class: "own-bid" }, field, h("button", { class: "btn", on: { click: send } }, "Miser"));
  }

  protected override onView(v: MView): void {
    this.refreshTrade?.(v);
    // Partie finie, temps écoulé compris : la fenêtre d'échange ne reste pas devant le classement.
    if (v.ended && this.refreshTrade) {
      this.refreshTrade = null;
      this.dismissModal();
    }
    // Une décision arrive : la fiche ouverte avant elle se range.
    const now = `${v.round}.${v.turn}.${v.stage.k}${v.stage.k === "auction" ? v.stage.lot + v.estate.length : ""}`;
    if (now !== this.moment) {
      this.typed = "";
      this.site = null;
      if (this.roomy) this.selected = null;
    }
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

  protected override tableNote(v: MView): string {
    const left = stock(v);
    const till = v.bank === undefined ? "" : `\nCaisse : ${money(v.bank)}`;
    return `Banque : ${left.houses} maisons sur ${HOUSES}, ${left.hotels} hôtels sur ${HOTELS}${till}`;
  }

  protected seat(p: MPlayer, v: MView): SeatInfo {
    const mine = this.sorted(v, p.id);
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
    const hand = h("span", { class: "hand", attrs: { title: `${mine.length} titre${mine.length > 1 ? "s" : ""}` } }, ...mine.map((i) => {
      const card = h("i", { class: v.tiles[i]!.pledged ? "down" : "" });
      card.style.backgroundColor = hex(deedColor(i));
      return card;
    }));
    const estate = mine.map((i) => {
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
      // Le patrimoine ne compte que si la partie a une fin au compte.
      worth: p.bankrupt || !(v.settings.maxRounds || v.settings.timeLimitMin) ? "" : `Patrimoine ${money(netWorth(v, p))}`,
      hand: mine.length ? hand : null,
      out: p.bankrupt,
      body: [
        vouchers.length ? h("p", { class: "small" }, `Garde : ${vouchers.join(", ")}.`) : null,
        mine.length ? h("button", { class: "btn hand-open", on: { click: () => this.openHand(this.view ?? v, p) } }, `Voir ${p.id === this.me ? "mes" : "ses"} cartes`) : null,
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
      sheet.append(h("p", { class: "small" }, owner ? emblemBadge(owner.color, v.players.indexOf(owner)) : null, owner ? `Propriétaire : ${owner.name}${o.pledged ? ", bien en gage" : ""}` : "Libre"));
      // Les gestes avant le titre de propriété : visibles sans défiler, même sur un petit écran.
      if (me && owner === me && !v.ended) sheet.append(this.manage(v, me, i));
      if (me && !me.bankrupt && owner && owner !== me && !v.ended) sheet.append(h("div", { class: "row wrap" }, this.wish(v, i)));
      sheet.append(titleCard(v, i), ...regionDetails(v, i, this.me));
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
    // Le stock ne se montre que là où il compte : une région prête à bâtir.
    const bank = stock(v);
    if (t.kind === "land" && regionTiles(t.region!).every((r) => v.tiles[r]!.owner === me.id)) row.append(h("p", { class: "muted small" }, `La banque a encore ${bank.houses} maison${bank.houses > 1 ? "s" : ""} et ${bank.hotels} hôtel${bank.hotels > 1 ? "s" : ""}.`));
    const kept = sellRefusal(v, i);
    if (o.level > 0 && kept) row.append(h("p", { class: "muted small" }, kept));
    // Banque limitée : le bouton dit ce qu'elle paiera vraiment.
    const paid = (n: number) => Math.min(n, v.bank ?? n);
    const short = (n: number) => (paid(n) < n ? { note: "la banque est à court" } : {});
    if (o.level > 0 && !kept) row.append(this.button(`Vendre ${o.level === MAX_LEVEL ? "l'hôtel" : "une maison"}, +${money(paid(resaleOf(t, o.level)))}`, { k: "sell", tile: i }, short(resaleOf(t, o.level))));
    if (o.level === MAX_LEVEL && kept && bank.houses < MAX_LEVEL - 1) row.append(this.button("Vendre toute la région", { k: "raze", tile: i }, { note: `+${money(paid(razeGain(v, i)))}` }));
    if (!o.pledged && !regionBuilt(v, i)) row.append(this.button(`Mettre en gage, +${money(paid(pledgeOf(i)))}`, { k: "pledge", tile: i }, { title: pledgeText(i), disabled: v.bank === 0, ...(v.bank === 0 ? { note: "la banque est à sec" } : short(pledgeOf(i))) }));
    if (o.pledged) {
      const cost = liftCost(v, i);
      row.append(h("p", { class: "muted small" }, o.paid ? "Reçu en gage : les 10 % sont déjà payés. Le récupérer pendant ce tour ne coûte que le prêt." : pledgeText(i)), this.button(`Récupérer, ${money(cost)}`, { k: "redeem", tile: i }, { disabled: me.cash < cost || !!manageRefusal(v, me.id) }));
    }
    return row;
  }

  // --- Fin ---------------------------------------------------------------------------------------------------

  protected quitEffect(v: MView | null): string {
    if (!v || v.ended) return "Tu retournes à l'accueil.";
    return v.settings.leaveMode === "auto" ? "La partie continue : tes tours seront joués automatiquement et prudemment." : "Tu fais faillite : tes biens sont vendus aux enchères et la partie continue.";
  }

  protected podium(v: MView): { over: string; title: string; how: string; rows: [string, string, boolean][] } {
    const end = v.ended!;
    return {
      over: { last: "Dernier debout", rounds: "Limite de tours atteinte", time: "Temps écoulé" }[end.reason],
      title: `${nameOf(v, end.winner)} rafle le Caillou`,
      how: "Classement au patrimoine : argent, prix des biens (la moitié s'ils sont en gage) et bâtiments.",
      rows: end.ranking.map((id) => {
        const p = this.player(v, id)!;
        return [p.name, p.bankrupt ? "faillite" : money(netWorth(v, p)), id === this.me];
      }),
    };
  }
}
