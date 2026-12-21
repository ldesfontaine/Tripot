/*
 * Client de playtest en ligne de commande (pour agents ou humains).
 *
 * Il se connecte au VRAI serveur par le VRAI protocole, avec une invitation, exactement comme
 * un navigateur : il ne voit que ce qu'un joueur voit (vue publique de la partie) et ne peut
 * qu'envoyer des intentions que le serveur valide. Aucun accès au moteur ni à l'état serveur.
 *
 *   pnpm playtest serve <nom> --invite <lien|jeton> [--salon <lien>] [--url http://127.0.0.1:8787]
 *   pnpm playtest do <nom> "<commande>"        (une commande, réponse texte, puis rend la main)
 *   pnpm playtest repl <nom> --invite …         (interactif, une commande par ligne)
 *   pnpm playtest stop <nom>
 *
 * Voir docs/PLAYTEST.md.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { WebSocket } from "ws";
import { jdpActions, jdpDescribe, jdpMyTurn, jdpParse, jdpState } from "./jdp.ts";
import type { JEvent, JView } from "../../packages/shared/src/index.ts";
import {
  PROTOCOL_VERSION,
  buildingsValue,
  levelCost,
  maxLevel,
  theme,
  type ActionInput,
  type CEvent,
  type CView,
  type MonoFlopMove,
  type Offer,
  type RoomView,
  type ServerMessage,
} from "../../packages/shared/src/index.ts";

const DIR = join(tmpdir(), "tripot-playtest");

// --- Arguments -------------------------------------------------------------------------

function parseArgs(argv: string[]): { pos: string[]; opt: Record<string, string> } {
  const pos: string[] = [];
  const opt: Record<string, string> = {};
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k]!;
    if (a.startsWith("--")) opt[a.slice(2)] = argv[++k] ?? "";
    else pos.push(a);
  }
  return { pos, opt };
}

const tokenOf = (s: string | undefined, key: string): string | undefined => {
  if (!s) return undefined;
  const m = new RegExp(`${key}=([A-Za-z0-9_-]+)`).exec(s);
  return m ? m[1] : /^[A-Za-z0-9_-]{16,128}$/.test(s) ? s : undefined;
};

// --- Session joueur ------------------------------------------------------------------------

class PlaytestPlayer {
  private ws: WebSocket | null = null;
  private nextId = 1;
  private resume: string | undefined;
  private pending = new Map<number, (r: string) => void>();
  private changeWaiters: (() => void)[] = [];
  me: string | null = null;
  admin = false;
  room: RoomView | null = null;
  view: CView | null = null;
  jview: JView | null = null;
  /** Journal complet vu depuis la connexion (événements de partie, chat, système). */
  journal: string[] = [];
  private unread = 0;
  private chatSeen = 0;

  constructor(
    private readonly url: string,
    private readonly auth: { invite?: string; salon?: string },
    private readonly name: string,
  ) {}

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const u = new URL(this.url);
      const ws = new WebSocket(`${u.protocol === "https:" ? "wss" : "ws"}://${u.host}/ws`, { headers: { Origin: u.origin } });
      this.ws = ws;
      let welcomed = false;
      ws.on("open", () => ws.send(JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, ...this.auth, name: this.name, ...(this.resume ? { resume: this.resume } : {}) })));
      ws.on("message", (d, bin) => {
        if (bin) return;
        const m = JSON.parse(d.toString()) as ServerMessage;
        if (m.t === "welcome" && !welcomed) {
          welcomed = true;
          resolve();
        }
        this.onMessage(m);
      });
      ws.on("close", (code) => {
        if (!welcomed) reject(new Error(`connexion refusée (code ${code})`));
        else if (code !== 4001 && code !== 4004) setTimeout(() => void this.connect().catch(() => {}), 1000);
        this.log(`[système] connexion fermée (${code})`);
      });
      ws.on("error", () => {});
    });
  }

  private log(line: string): void {
    this.journal.push(line);
    this.unread++;
    this.changeWaiters.splice(0).forEach((w) => w());
  }

  private onMessage(m: ServerMessage): void {
    switch (m.t) {
      case "welcome":
        this.me = m.playerId;
        this.resume = m.resume;
        this.admin = m.admin;
        this.nextId = Math.max(this.nextId, m.lastAck + 1);
        break;
      case "room":
        this.room = m.room;
        if (!m.room || m.room.phase !== "playing") {
          this.view = null;
          this.jview = null;
        }
        for (const c of m.room?.chat ?? []) {
          if (c.at > this.chatSeen) {
            this.chatSeen = c.at;
            this.log(`[chat] ${c.name} : ${c.text}`);
          }
        }
        this.changeWaiters.splice(0).forEach((w) => w());
        break;
      case "game": {
        if (this.room?.game === "jour-de-paie") {
          const first = !this.jview;
          this.jview = m.state as JView;
          const events = (first ? this.jview.log : (m.events as JEvent[])) ?? [];
          for (const e of events) this.log(jdpDescribe(e, this.jview));
          if (!events.length) this.changeWaiters.splice(0).forEach((w) => w());
          break;
        }
        const first = !this.view;
        this.view = m.state as CView;
        const events = (first ? this.view.log : (m.events as CEvent[])) ?? [];
        for (const e of events) this.log(describe(e, this.view));
        if (!events.length) this.changeWaiters.splice(0).forEach((w) => w());
        break;
      }
      case "ack": {
        const done = this.pending.get(m.id);
        this.pending.delete(m.id);
        done?.(m.ok ? "ok" : `refusé : ${m.msg ?? m.code}`);
        break;
      }
      case "error":
        this.log(`[erreur] ${m.code}`);
        break;
      case "bye":
        this.log(`[système] le serveur ferme la session (${m.reason})`);
        break;
    }
  }

  act(a: ActionInput): Promise<string> {
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.ws?.send(JSON.stringify({ ...a, id }));
      setTimeout(() => this.pending.has(id) && (this.pending.delete(id), resolve("pas de réponse du serveur (10 s)")), 10_000);
    });
  }

  /** Attend un changement, ou que ce soit à moi d'agir. */
  async wait(seconds: number): Promise<string> {
    const deadline = Date.now() + seconds * 1000;
    const startLen = this.journal.length;
    while (Date.now() < deadline) {
      if (this.myTurnToAct()) break;
      if (this.journal.length > startLen && !this.view) break;
      await new Promise<void>((r) => {
        this.changeWaiters.push(r);
        setTimeout(r, Math.max(0, deadline - Date.now()));
      });
      if (this.myTurnToAct()) break;
    }
    const fresh = this.journal.slice(startLen);
    return [fresh.length ? fresh.join("\n") : "(rien de nouveau)", "", this.stateText()].join("\n");
  }

  myTurnToAct(): boolean {
    if (this.jview && this.me) return jdpMyTurn(this.jview, this.me);
    const v = this.view;
    if (!v || v.ended || !this.me) return false;
    if (v.stage.k === "auction") return v.stage.active.includes(this.me) && v.stage.bidder !== this.me;
    if (v.trades.some((t) => t.to === this.me)) return true;
    return v.players[v.turn]?.id === this.me;
  }

  // --- Affichage --------------------------------------------------------------------

  stateText(): string {
    const r = this.room;
    if (!r) return "Tu n'es dans aucun salon. Commandes : salon creer [nom] · salon rejoindre <CODE> · observer <CODE> (admin).";
    const head = `Salon « ${r.name} » (${r.code}) · ${r.game} · ${r.phase === "playing" ? (r.paused ? "partie en pause" : "partie en cours") : "en attente"} · joueurs : ${r.players.map((p) => `${p.name}${p.host ? "*" : ""}${p.ready ? "✓" : ""}${p.connected ? "" : "(absent)"}`).join(", ")}${r.spectators.length ? ` · observateurs : ${r.spectators.map((s) => s.name).join(", ")}` : ""}`;
    if (this.jview && r.phase === "playing") return jdpState(this.jview, this.me, head);
    const v = this.view;
    if (!v) return `${head}\n(* = hôte, ✓ = prêt) · lien d'invitation du salon : ${new URL(this.url).origin}/#salon=${r.salon}`;
    const th = theme(v.settings.board);
    const T = (i: number) => th.tiles[i]!.name;
    const cur = v.players[v.turn]!;
    const lines = [head, `Plateau ${th.name} · tour ${v.round} · c'est à ${cur.name}${cur.id === this.me ? " (TOI)" : ""} · étape : ${stageText(v)}`];
    for (const p of v.players) {
      const props = v.tiles
        .map((o, i) => ({ o, i }))
        .filter(({ o }) => o.owner === p.id)
        .map(({ o, i }) => `${i}:${T(i)}${o.houses ? `[${o.houses === maxLevel(th.tiles[i]!) ? "hôtel" : `${o.houses}m`}]` : ""}${o.mortgaged ? "(hyp)" : ""}`);
      lines.push(
        `- ${p.name}${p.id === this.me ? " (toi)" : ""} : ${p.bankrupt ? "FAILLITE" : `${p.cash} ${th.currency} · case ${p.pos} ${T(p.pos)}${p.inJail ? " · EN PRISON" : ""}${p.jailCards.length ? ` · ${p.jailCards.length} bon(s)` : ""}`}${props.length ? ` · biens : ${props.join(", ")}` : ""}`,
      );
    }
    if (v.trades.length) for (const t of v.trades) lines.push(`Offre #${t.id} de ${pname(v, t.from)} à ${pname(v, t.to)} : donne ${offerText(v, t.give)} contre ${offerText(v, t.get)}`);
    if (v.ended) lines.push(`PARTIE TERMINÉE · gagnant : ${pname(v, v.ended.winner)}`);
    return lines.join("\n");
  }

  actionsText(): string {
    const v = this.view;
    const r = this.room;
    if (!r) return "salon creer [nom] · salon rejoindre <CODE>" + (this.admin ? " · observer <CODE>" : "");
    if (r.spectators.some((s) => s.id === this.me)) return "Observateur : etat · journal [n] · attendre [s] · dire <texte> · salon quitter";
    if (this.jview && r.phase === "playing" && this.me) return jdpActions(this.jview, this.me);
    if (!v) {
      const me = r.players.find((p) => p.id === this.me);
      return [me?.host ? "lancer-partie · regle <clé> <valeur> · regles" : "pret · non-pret", "dire <texte> · salon quitter"].join("\n");
    }
    if (v.ended) return "Partie terminée. salon quitter · dire <texte>";
    const me = v.players.find((p) => p.id === this.me);
    if (!me || me.bankrupt) return "Tu ne joues plus dans cette partie : etat · journal · dire <texte>";
    const th = theme(v.settings.board);
    const out: string[] = [];
    const st = v.stage;
    const mine = v.players[v.turn]!.id === this.me;
    if (st.k === "auction") {
      if (st.active.includes(me.id)) out.push(`jouer encherir <montant> (> ${st.bid}) · ${st.bidder === me.id ? "(tu mènes, impossible de te retirer)" : "jouer retirer"}`);
    } else if (mine) {
      if (st.k === "roll") out.push(me.inJail ? "jouer lancer (tenter un double) · jouer prison-payer · jouer prison-bon" : "jouer lancer");
      if (st.k === "buy") {
        const t = th.tiles[st.tile]!;
        out.push(`jouer acheter (${t.price} ${th.currency})`);
        if (v.settings.buyWithHouses && t.kind === "street") out.push(`jouer acheter 1 (${t.price! + buildingsValue(t, 1)}) · jouer acheter 2 (${t.price! + buildingsValue(t, 2)})`);
        out.push(`jouer passer${v.settings.auctions ? " (mise aux enchères)" : ""}`);
      }
      if (st.k === "debt") out.push(`jouer payer (${st.debts.reduce((a, d) => a + d.amount, 0)}) · jouer faillite · vendre/hypothéquer d'abord si besoin`);
      if (st.k === "done") out.push("jouer fin");
      if (v.landedOwn != null && v.settings.buildOnLanding && (st.k === "done" || st.k === "roll")) {
        const t = th.tiles[v.landedOwn]!;
        const o = v.tiles[v.landedOwn]!;
        if (o.houses < maxLevel(t)) out.push(`jouer construire ${v.landedOwn} (${levelCost(t, o.houses + 1)} ${th.currency}, niveau ${o.houses + 1})`);
      }
    }
    out.push("gestion à tout moment : jouer vendre <case> · jouer hypothequer <case> · jouer lever <case> · jouer construire <case> (si permis)");
    out.push("échanges : jouer echanger <joueur> donne=argent:100,cases:3+5,bons:0 recoit=argent:0,cases:6 · jouer accepter <id> · jouer refuser <id> · jouer annuler <id>");
    out.push("divers : dire <texte> · etat · journal [n] · attendre [secondes] · salon quitter");
    return out.join("\n");
  }

  // --- Commandes ----------------------------------------------------------------------

  async command(line: string): Promise<string> {
    const [cmd = "", ...rest] = line.trim().split(/\s+/);
    const arg = rest.join(" ");
    switch (cmd) {
      case "":
      case "aide":
      case "help":
        return HELP;
      case "etat":
      case "état":
        return this.stateText();
      case "actions":
        return this.actionsText();
      case "journal": {
        const n = Number(rest[0]) || 30;
        return this.journal.slice(-n).join("\n") || "(journal vide)";
      }
      case "attendre":
        return this.wait(Number(rest[0]) || 120);
      case "dire":
        return this.act({ t: "room.chat", text: arg });
      case "pret":
        return this.act({ t: "room.ready", ready: true });
      case "non-pret":
        return this.act({ t: "room.ready", ready: false });
      case "lancer-partie":
        return this.act({ t: "room.start" });
      case "observer":
        return this.act({ t: "room.watch", code: rest[0] ?? "" });
      case "regles":
        return this.room ? JSON.stringify(this.room.settings, null, 1) : "pas de salon";
      case "regle": {
        const [key, raw] = rest;
        if (!key || raw === undefined) return "usage : regle <clé> <valeur>";
        const value = raw === "oui" || raw === "true" ? true : raw === "non" || raw === "false" ? false : Number.isFinite(Number(raw)) ? Number(raw) : raw;
        return this.act({ t: "room.settings", settings: { [key]: value } });
      }
      case "salon": {
        const sub = rest[0];
        if (sub === "creer" || sub === "créer") {
          const game = rest[1] && !rest[1].includes(" ") && ["monoflop", "jour-de-paie", "thestick"].includes(rest[1]) ? rest[1] : "monoflop";
          const name = rest.slice(game === rest[1] ? 2 : 1).join(" ");
          const r = await this.act({ t: "room.create", game: game as "monoflop" });
          if (r === "ok" && name) await this.act({ t: "room.rename", name });
          return `${r}\n${this.stateText()}`;
        }
        if (sub === "rejoindre") return this.act({ t: "room.join", code: rest[1] ?? "" });
        if (sub === "quitter") return this.act({ t: "room.leave" });
        return "usage : salon creer [jeu] [nom] · salon rejoindre <CODE> · salon quitter";
      }
      case "jouer": {
        if (this.jview && this.room?.phase === "playing") {
          const jm = jdpParse(rest, this.jview);
          return typeof jm === "string" ? jm : this.act({ t: "game.move", move: jm });
        }
        const move = this.parseMove(rest);
        if (typeof move === "string") return move;
        const r = await this.act({ t: "game.move", move });
        return r;
      }
      default:
        return `Commande inconnue : ${cmd}. Tape « aide ».`;
    }
  }

  private tileArg(s: string | undefined): number | string {
    const v = this.view;
    if (!s || !v) return "case manquante";
    if (/^\d+$/.test(s)) return Number(s);
    const th = theme(v.settings.board);
    const i = th.tiles.findIndex((t) => t.name.toLowerCase().startsWith(s.toLowerCase()));
    return i >= 0 ? i : `case inconnue : ${s}`;
  }

  private parseOffer(s: string | undefined): Offer | string {
    const o: Offer = { cash: 0, tiles: [], jailCards: 0 };
    if (!s) return o;
    for (const part of s.split(",")) {
      const [k, val = ""] = part.split(":");
      if (k === "argent") o.cash = Number(val) || 0;
      else if (k === "bons") o.jailCards = Number(val) || 0;
      else if (k === "cases") {
        for (const c of val.split("+").filter(Boolean)) {
          const i = this.tileArg(c);
          if (typeof i === "string") return i;
          o.tiles.push(i);
        }
      } else return `élément d'offre inconnu : ${k}`;
    }
    return o;
  }

  private parseMove(args: string[]): MonoFlopMove | string {
    const [k, a1, a2, a3] = args;
    const tileMove = (kind: "build" | "sell" | "mortgage" | "unmortgage"): MonoFlopMove | string => {
      const i = this.tileArg(a1);
      return typeof i === "string" ? i : { k: kind, tile: i };
    };
    switch (k) {
      case "lancer":
        return { k: "roll" };
      case "acheter":
        return a1 ? { k: "buy", houses: Number(a1) } : { k: "buy" };
      case "passer":
        return { k: "decline" };
      case "encherir":
        return { k: "bid", amount: Number(a1) };
      case "retirer":
        return { k: "pass" };
      case "fin":
        return { k: "end" };
      case "payer":
        return { k: "pay" };
      case "faillite":
        return { k: "bankrupt" };
      case "prison-payer":
        return { k: "jailPay" };
      case "prison-bon":
        return { k: "jailCard" };
      case "construire":
        return tileMove("build");
      case "vendre":
        return tileMove("sell");
      case "hypothequer":
        return tileMove("mortgage");
      case "lever":
        return tileMove("unmortgage");
      case "accepter":
        return { k: "accept", trade: Number(a1) };
      case "refuser":
        return { k: "reject", trade: Number(a1) };
      case "annuler":
        return { k: "cancel", trade: Number(a1) };
      case "echanger": {
        const v = this.view;
        const to = v?.players.find((p) => p.name.toLowerCase() === (a1 ?? "").toLowerCase());
        if (!to) return `joueur inconnu : ${a1}`;
        const give = this.parseOffer([a2, a3].find((x) => x?.startsWith("donne="))?.slice(6));
        const get = this.parseOffer([a2, a3].find((x) => x?.startsWith("recoit="))?.slice(7));
        if (typeof give === "string") return give;
        if (typeof get === "string") return get;
        return { k: "propose", to: to.id, give, get };
      }
      default:
        return "coup inconnu : tape « actions » pour la liste.";
    }
  }
}

function pname(v: CView, id: string | null): string {
  return id === null ? "la banque" : (v.players.find((p) => p.id === id)?.name ?? "?");
}

function offerText(v: CView, o: Offer): string {
  const th = theme(v.settings.board);
  return [o.cash ? `${o.cash} ${th.currency}` : "", ...o.tiles.map((i) => th.tiles[i]!.name), o.jailCards ? `${o.jailCards} bon(s)` : ""].filter(Boolean).join(", ") || "rien";
}

function stageText(v: CView): string {
  const th = theme(v.settings.board);
  const st = v.stage;
  switch (st.k) {
    case "roll":
      return "lancer les dés";
    case "buy":
      return `acheter ou non ${th.tiles[st.tile]!.name} (${th.tiles[st.tile]!.price} ${th.currency})`;
    case "auction":
      return `enchère sur ${th.tiles[st.tile]!.name} · meilleure offre ${st.bid} (${st.bidder ? pname(v, st.bidder) : "aucune"}) · encore en lice : ${st.active.map((id) => pname(v, id)).join(", ")}`;
    case "debt":
      return `dette de ${st.debts.reduce((a, d) => a + d.amount, 0)} (${st.reason})`;
    case "done":
      return "gérer ses biens puis finir le tour";
    case "ended":
      return "partie terminée";
  }
}

function describe(e: CEvent, v: CView): string {
  const th = theme(v.settings.board);
  const n = (id: string | null) => pname(v, id);
  const T = (i: number) => th.tiles[i]!.name;
  switch (e.e) {
    case "turn":
      return `— Tour ${e.round} · à ${n(e.p)}`;
    case "dice":
      return `${n(e.p)} fait ${e.d[0]} + ${e.d[1]}${e.d[0] === e.d[1] ? " (double)" : ""}`;
    case "move":
      return `${n(e.p)} va de ${T(e.from)} à ${T(e.to)}`;
    case "pay":
      return `${n(e.from)} → ${e.pot && e.from ? "cagnotte" : n(e.to)} : ${e.amount} ${th.currency} (${e.why})`;
    case "buy":
      return `${n(e.p)} achète ${T(e.tile)} (${e.price})`;
    case "card":
      return `${n(e.p)} tire « ${th.deckNames[e.deck]} » : ${e.text}`;
    case "jail":
      return `${n(e.p)} va en prison`;
    case "free":
      return `${n(e.p)} sort de prison (${e.how})`;
    case "build":
      return `${n(e.p)} construit sur ${T(e.tile)} → niveau ${e.houses}`;
    case "sell":
      return `${n(e.p)} démolit sur ${T(e.tile)} → niveau ${e.houses}`;
    case "mortgage":
      return `${n(e.p)} ${e.on ? "hypothèque" : "lève l'hypothèque de"} ${T(e.tile)}`;
    case "auction":
      return `Enchère ouverte sur ${T(e.tile)}`;
    case "bid":
      return `${n(e.p)} enchérit ${e.amount}`;
    case "pass":
      return `${n(e.p)} se retire de l'enchère`;
    case "sold":
      return e.p ? `${T(e.tile)} adjugé à ${n(e.p)} pour ${e.amount}` : `${T(e.tile)} : aucun preneur`;
    case "offer":
      return `Offre #${e.id} de ${n(e.from)} à ${n(e.to)}`;
    case "trade":
      return e.done ? `Échange #${e.id} conclu (${n(e.from)} ↔ ${n(e.to)})` : `Échange #${e.id} annulé`;
    case "debt":
      return `${n(e.p)} doit ${e.amount} et n'a pas assez`;
    case "bankrupt":
      return `${n(e.p)} FAIT FAILLITE${e.to ? ` au profit de ${n(e.to)}` : ""}`;
    case "end":
      return `FIN DE PARTIE · ${e.winner ? `${n(e.winner)} gagne` : "pas de gagnant"} (${e.reason})`;
  }
}

const HELP = `Commandes (une par appel) :
  etat                      état lisible du salon et de la partie
  actions                   ce que tu peux faire maintenant
  attendre [secondes]       bloque jusqu'à ton tour ou un changement (120 s par défaut)
  journal [n]               n dernières lignes du journal (défaut 30)
  dire <texte>              message dans le chat du salon
  salon creer [jeu] [nom]   salon rejoindre <CODE>   salon quitter
  pret / non-pret           lancer-partie (hôte)     regle <clé> <valeur> (hôte)   regles
  observer <CODE>           mode maître du jeu (invitation admin) : voir sans agir
  jouer <coup>              lancer · acheter [0|1|2] · passer · encherir <n> · retirer · fin · payer
                            faillite · prison-payer · prison-bon · construire|vendre|hypothequer|lever <case>
                            echanger <joueur> donne=argent:100,cases:3+5 recoit=cases:6
                            accepter|refuser|annuler <id>
  <case> = numéro (0-39) ou début du nom.`;

// --- Démon et commandes ---------------------------------------------------------------------

function sessionFile(name: string): string {
  return join(DIR, `${name.replace(/[^\w-]/g, "_")}.json`);
}

async function serve(name: string, opt: Record<string, string>): Promise<void> {
  const url = opt.url ?? "http://127.0.0.1:8787";
  const invite = tokenOf(opt.invite, "invite");
  const salon = tokenOf(opt.salon ?? opt.invite, "salon");
  if (!invite && !salon) throw new Error("--invite <lien d'invitation ou de salon> requis");
  const p = new PlaytestPlayer(url, { ...(invite ? { invite } : {}), ...(salon && !invite ? { salon } : salon ? { salon } : {}) }, opt.pseudo ?? name);
  await p.connect();
  if (opt.watch) console.log(await p.command(`observer ${opt.watch}`));
  const http = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", async () => {
      if (body === "__stop__") {
        res.end("arrêt");
        setTimeout(() => process.exit(0), 50);
        return;
      }
      const out = await p.command(body).catch((e: Error) => `erreur : ${e.message}`);
      res.setHeader("Content-Type", "text/plain; charset=utf-8");
      res.end(out);
    });
  });
  await new Promise<void>((r) => http.listen(0, "127.0.0.1", () => r()));
  const port = (http.address() as { port: number }).port;
  mkdirSync(DIR, { recursive: true, mode: 0o700 });
  writeFileSync(sessionFile(name), JSON.stringify({ port, pid: process.pid }), { mode: 0o600 });
  console.log(`playtest « ${name} » connecté (${p.admin ? "admin" : "joueur"}), commandes : pnpm playtest do ${name} "<commande>"`);
}

async function send(name: string, command: string): Promise<string> {
  const f = sessionFile(name);
  if (!existsSync(f)) return `Aucune session « ${name} ». Lance d'abord : pnpm playtest serve ${name} --invite <lien>`;
  const { port } = JSON.parse(readFileSync(f, "utf8")) as { port: number };
  const res = await fetch(`http://127.0.0.1:${port}/`, { method: "POST", body: command }).catch(() => null);
  if (!res) {
    rmSync(f, { force: true });
    return `La session « ${name} » ne répond plus (relance serve).`;
  }
  return res.text();
}

async function main(): Promise<void> {
  const [mode, name, ...rest] = process.argv.slice(2);
  const { pos, opt } = parseArgs(rest);
  if (!mode || !name) {
    console.log(`Usage :
  pnpm playtest serve <nom> --invite <lien|jeton> [--salon <lien>] [--url http://127.0.0.1:8787] [--pseudo P] [--watch CODE]
  pnpm playtest do <nom> "<commande>"
  pnpm playtest repl <nom> --invite <lien> [...]
  pnpm playtest stop <nom>

${HELP}`);
    return;
  }
  if (mode === "serve") {
    if (opt.foreground !== undefined || process.env.TRIPOT_PLAYTEST_CHILD) return serve(name, opt);
    // Détaché : la session survit à la commande ; sortie dans un fichier journal.
    mkdirSync(DIR, { recursive: true, mode: 0o700 });
    rmSync(sessionFile(name), { force: true });
    const child = spawn(process.execPath, [...process.execArgv, process.argv[1]!, "serve", name, ...rest], {
      detached: true,
      stdio: "ignore",
      env: { ...process.env, TRIPOT_PLAYTEST_CHILD: "1" },
    });
    child.unref();
    for (let k = 0; k < 100 && !existsSync(sessionFile(name)); k++) await new Promise((r) => setTimeout(r, 100));
    console.log(existsSync(sessionFile(name)) ? await send(name, "etat") : "La session n'a pas démarré (invitation valide ? serveur lancé ?)");
    return;
  }
  if (mode === "do") {
    console.log(await send(name, pos.join(" ")));
    return;
  }
  if (mode === "stop") {
    console.log(await send(name, "__stop__"));
    rmSync(sessionFile(name), { force: true });
    return;
  }
  if (mode === "repl") {
    const p = new PlaytestPlayer(opt.url ?? "http://127.0.0.1:8787", { invite: tokenOf(opt.invite, "invite"), salon: tokenOf(opt.salon ?? opt.invite, "salon") }, opt.pseudo ?? name);
    await p.connect();
    console.log(p.stateText());
    const rl = createInterface({ input: process.stdin, output: process.stdout, prompt: `${name}> ` });
    rl.prompt();
    rl.on("line", async (l) => {
      console.log(await p.command(l));
      rl.prompt();
    });
    rl.on("close", () => process.exit(0));
    return;
  }
  console.log(`Mode inconnu : ${mode}`);
}

main().catch((e: Error) => {
  console.error(`erreur : ${e.message}`);
  process.exit(1);
});
