/*
 * Client de playtest en ligne de commande (pour agents ou humains).
 *
 * Il se connecte au VRAI serveur par le VRAI protocole, avec son propre compte, exactement comme
 * un navigateur : il ne voit que ce qu'un joueur voit (vue publique de la partie) et ne peut
 * qu'envoyer des intentions que le serveur valide. Aucun accès au moteur ni à l'état serveur.
 *
 *   pnpm playtest serve <nom> --invite <lien d'invitation> [--salon <lien>] [--url http://127.0.0.1:8787]
 *     (l'invitation ne sert que la première fois : le compte est ensuite retrouvé)
 *   pnpm playtest do <nom> "<commande>"        (une commande, réponse texte, puis rend la main)
 *   pnpm playtest repl <nom> --invite …         (interactif, une commande par ligne)
 *   pnpm playtest stop <nom>
 *
 * Voir docs/PLAYTEST.md.
 */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { WebSocket } from "ws";
import type { Visitor } from "../lib/account.ts";
import { DIR, fileName, forget, identify, serverDir } from "./identity.ts";
import { jdpActions, jdpDay, jdpMyTurn, jdpParse, jdpState } from "./jdp.ts";
import { MONO_HELP, findTile, monoActions, monoMyTurn, monoParse, monoState, tileSheet } from "./monoflop.ts";
import {
  GAME_IDS,
  JourDePaie,
  MonoFlop,
  PROTOCOL_VERSION,
  sameMatch,
  type ActionInput,
  type GameId,
  type JEvent,
  type JView,
  type MEvent,
  type MView,
  type RoomView,
  type ServerMessage,
} from "../../packages/shared/src/index.ts";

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

// --- Session joueur ------------------------------------------------------------------------

class PlaytestPlayer {
  private ws: WebSocket | null = null;
  private nextId = 1;
  private readonly client = `texte-${randomUUID()}`;
  private pending = new Map<number, (r: string) => void>();
  private changeWaiters: (() => void)[] = [];
  me: string | null = null;
  admin = false;
  room: RoomView | null = null;
  view: MView | null = null;
  jview: JView | null = null;
  /** Journal daté depuis la connexion (événements de partie, chat, système). */
  journal: string[] = [];
  private unread = 0;
  private chatSeen = 0;

  /** Horloge du serveur moins la nôtre (ms), pour lire ses échéances. */
  private clock = 0;
  private closed = false;
  private attempt = 0;
  private everConnected = false;

  constructor(
    private readonly who: Visitor,
    /** Salle où s'asseoir, oubliée une fois qu'on y est. */
    private salon?: string,
  ) {}

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(this.who.wsUrl, { headers: this.who.headers });
      this.ws = ws;
      ws.on("open", () => ws.send(JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, client: this.client, ...(this.salon ? { salon: this.salon } : {}) })));
      ws.on("message", (d, bin) => {
        if (bin) return;
        const m = JSON.parse(d.toString()) as ServerMessage;
        if (m.t === "welcome") {
          if (this.attempt) this.log("[système] reconnecté");
          this.attempt = 0;
          this.everConnected = true;
          resolve();
        }
        this.onMessage(m);
      });
      ws.on("close", (code) => {
        if (this.ws !== ws) return;
        const final = code === 4001 || code === 4002 || code === 4004;
        if (!this.everConnected) return reject(new Error(`connexion refusée (code ${code})`));
        if (final) {
          this.closed = true;
          this.log(`[système] session terminée par le serveur (code ${code}) : relance serve`);
          return;
        }
        // Serveur coupé ou redémarré : on réessaie tant qu'il faut, avec le même compte.
        const delay = Math.min(5000, 250 * 2 ** this.attempt++);
        if (this.attempt === 1) this.log(`[système] connexion perdue (code ${code}), reconnexion en cours`);
        setTimeout(() => void this.connect(), delay);
      });
      ws.on("error", () => {});
    });
  }

  private log(line: string): void {
    // L'heure de chaque événement : sans elle, impossible d'expliquer un blocage après coup.
    this.journal.push(`${new Date().toLocaleTimeString("fr-FR")} ${line}`);
    this.unread++;
    this.changeWaiters.splice(0).forEach((w) => w());
  }

  private onMessage(m: ServerMessage): void {
    switch (m.t) {
      case "welcome":
        this.me = m.playerId;
        this.salon = undefined;
        this.admin = m.admin;
        this.clock = m.serverTime - Date.now();
        this.nextId = Math.max(this.nextId, m.lastAck + 1);
        break;
      case "room":
        if (!sameMatch(this.room, m.room)) {
          this.view = null;
          this.jview = null;
        }
        this.room = m.room;
        for (const c of m.room?.chat ?? []) {
          if (c.at > this.chatSeen) {
            this.chatSeen = c.at;
            this.log(`[chat] ${c.name} : ${c.text}`);
          }
        }
        this.changeWaiters.splice(0).forEach((w) => w());
        break;
      case "game": {
        const jdp = this.room?.game === "jour-de-paie";
        const first = jdp ? !this.jview : !this.view;
        if (jdp) this.jview = m.state as JView;
        else this.view = m.state as MView;
        const view = (jdp ? this.jview : this.view)!;
        for (const e of first ? view.log : m.events) {
          const line = jdp ? JourDePaie.describeEvent(e as JEvent, view as JView) : MonoFlop.describeEvent(e as MEvent, view as MView);
          if (line) this.log(line);
        }
        this.changeWaiters.splice(0).forEach((w) => w());
        break;
      }
      case "ack": {
        const done = this.pending.get(m.id);
        this.pending.delete(m.id);
        done?.(m.ok ? "ok" : `refusé : ${m.msg ?? m.code}`);
        break;
      }
      case "error": {
        // Action jetée avant d'être lue (trop rapide) : aucun accusé ne viendra, c'est la plus ancienne en attente.
        const [id, done] = m.code === "rate_limited" ? ([...this.pending][0] ?? []) : [];
        if (id !== undefined) {
          this.pending.delete(id);
          done!("trop rapide : attends une seconde, puis recommence");
        } else this.log(`[erreur] ${m.code}`);
        break;
      }
      case "bye":
        this.log(`[système] le serveur ferme la session (${m.reason})`);
        break;
    }
  }

  act(a: ActionInput): Promise<string> {
    if (this.closed) return Promise.resolve("session terminée : relance « pnpm playtest serve »");
    const id = this.nextId++;
    return new Promise((resolve) => {
      this.pending.set(id, resolve);
      this.ws?.send(JSON.stringify({ ...a, id }));
      setTimeout(() => this.pending.has(id) && (this.pending.delete(id), resolve("pas de réponse du serveur (10 s)")), 10_000);
    });
  }

  /** Attend que ce soit à moi d'agir, ou la fin de la partie ; hors partie, le premier changement. */
  async wait(seconds: number): Promise<string> {
    const deadline = Date.now() + seconds * 1000;
    const startLen = this.journal.length;
    while (Date.now() < deadline) {
      const game = this.view ?? this.jview;
      if (this.myTurnToAct() || game?.ended || (!game && this.journal.length > startLen)) break;
      await new Promise<void>((r) => {
        this.changeWaiters.push(r);
        setTimeout(r, Math.max(0, deadline - Date.now()));
      });
    }
    const fresh = this.journal.slice(startLen);
    return [fresh.length ? fresh.join("\n") : "(rien de nouveau)", "", this.stateText()].join("\n");
  }

  myTurnToAct(): boolean {
    if (this.room?.paused) return false;
    if (this.jview && this.me) return jdpMyTurn(this.jview, this.me);
    return !!this.view && !!this.me && monoMyTurn(this.view, this.me);
  }

  // --- Affichage --------------------------------------------------------------------

  stateText(): string {
    const r = this.room;
    if (!r) return "Tu n'es dans aucun salon. Commandes : salon creer [nom] · salon rejoindre <CODE> · observer <CODE> (admin).";
    const head = `Salon « ${r.name} » (${r.code}) · ${r.game} · ${r.phase === "playing" ? (r.paused ? "partie en pause" : (this.view ?? this.jview)?.ended ? "partie terminée" : "partie en cours") : "en attente"} · joueurs : ${r.players.map((p) => `${p.name}${p.host ? "*" : ""}${p.ready ? "✓" : ""}${p.connected ? "" : "(absent)"}`).join(", ")}${r.spectators.length ? ` · observateurs : ${r.spectators.map((s) => s.name).join(", ")}` : ""}`;
    if (this.jview && r.phase === "playing") return jdpState(this.jview, this.me, head) + this.deadlines(r);
    if (this.view && r.phase === "playing") return monoState(this.view, this.me, head) + this.deadlines(r);
    return `${head}\n(* = hôte, ✓ = prêt) · lien d'invitation du salon : ${this.who.origin}/#salon=${r.salon}`;
  }

  /** Tours automatiques à venir : absents tout de suite, inactifs dans leur dernière minute. */
  private deadlines(r: RoomView): string {
    const now = Date.now() + this.clock;
    const lines = r.players.flatMap((p) => {
      const at = r.afk[p.id];
      const left = at === undefined ? Infinity : Math.max(0, Math.ceil((at - now) / 1000));
      if (left > 60 && (p.connected || left === Infinity)) return [];
      return [`${p.id === this.me ? "TOI" : p.name} : tour automatique dans ${left} s${p.id === this.me ? ", joue pour l'éviter" : ""}`];
    });
    return lines.length ? `\n${lines.join("\n")}` : "";
  }

  actionsText(): string {
    const r = this.room;
    if (!r) return "salon creer [jeu] [nom] · salon rejoindre <CODE>" + (this.admin ? " · observer <CODE>" : "");
    if (r.spectators.some((x) => x.id === this.me)) return "Observateur : etat · journal [n] · attendre [s] · dire <texte> · salon quitter";
    const host = r.players.find((p) => p.id === this.me)?.host ?? false;
    if (r.phase === "playing" && r.paused)
      return [host ? "Partie en pause. reprendre (quand tout le monde est là)" : `Partie en pause : ${r.players.find((p) => p.host)?.name ?? "l'hôte"} peut la reprendre`, `etat · journal [n] · attendre [s] · dire <texte>${host ? " · salon retour" : ""} · salon quitter`].join("\n");
    if (r.phase === "playing" && this.me) {
      if (this.jview) return jdpActions(this.jview, this.me, host);
      if (this.view) return monoActions(this.view, this.me, host);
    }
    return [host ? "lancer-partie · regle <clé> <valeur> · regles" : "pret · non-pret", "dire <texte> · salon quitter"].join("\n");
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
      case "pause":
      case "reprendre":
        return this.act({ t: "room.pause", paused: cmd === "pause" });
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
          const named = (GAME_IDS as string[]).includes(rest[1] ?? "");
          const name = rest.slice(named ? 2 : 1).join(" ");
          const r = await this.act({ t: "room.create", game: named ? (rest[1] as GameId) : "monoflop" });
          if (r === "ok" && name) await this.act({ t: "room.rename", name });
          return `${r}\n${this.stateText()}`;
        }
        if (sub === "rejoindre") return this.act({ t: "room.join", code: rest[1] ?? "" });
        if (sub === "quitter") return this.act({ t: "room.leave" });
        if (sub === "retour") return this.act({ t: "room.end" });
        return "usage : salon creer [jeu] [nom] · salon rejoindre <CODE> · salon retour (hôte) · salon quitter";
      }
      case "jouer": {
        if (this.jview && this.room?.phase === "playing") {
          const jm = jdpParse(rest, this.jview);
          return typeof jm === "string" ? jm : this.act({ t: "game.move", move: jm });
        }
        if (!this.view) return "Aucune partie en cours.";
        const move = monoParse(rest, this.view);
        return typeof move === "string" ? move : this.act({ t: "game.move", move });
      }
      case "case": {
        if (this.jview) return jdpDay(arg, this.jview.settings.houseRules);
        const i = findTile(arg);
        return typeof i === "string" ? i : this.view ? tileSheet(this.view, i) : "Aucune partie de MonoFlop en cours.";
      }
      default:
        return `Commande inconnue : ${cmd}. Tape « aide ».`;
    }
  }
}

const HELP = `Commandes (une par appel) :
  etat                      état lisible du salon et de la partie
  actions                   ce que tu peux faire maintenant
  attendre [secondes]       bloque jusqu'à ton tour ou la fin de la partie (120 s par défaut)
  journal [n]               n dernières lignes du journal (défaut 30)
  dire <texte>              message dans le chat du salon
  salon creer [jeu] [nom]   salon rejoindre <CODE>   salon quitter
  salon retour              fin de partie : tout le monde revient au salon (hôte)
  pause / reprendre         suspendre ou relancer la partie (hôte) ; elle est en pause après un redémarrage
  pret / non-pret           lancer-partie (hôte)     regle <clé> <valeur> (hôte)   regles
  observer <CODE>           mode maître du jeu (invitation admin) : voir sans agir
  case <nom|numéro>         fiche d'une case (MonoFlop : prix, loyers, région ; calendrier : règle du jour)
  ${MONO_HELP}`;

// --- Démon et commandes ---------------------------------------------------------------------

interface SessionFile {
  port: number;
  pid: number;
}

const sessionFile = (name: string, url: string): string => join(serverDir(url), `${fileName(name)}.json`);

function readSession(file: string): SessionFile | null {
  try {
    return JSON.parse(readFileSync(file, "utf8")) as SessionFile;
  } catch {
    return null;
  }
}

/** Session à piloter : celle du serveur demandé, ou la seule qui porte ce nom. */
function locate(name: string, url: string | undefined): string {
  if (url) return sessionFile(name, url);
  const base = `${fileName(name)}.json`;
  const hits = existsSync(DIR) ? readdirSync(DIR).map((d) => join(DIR, d, base)).filter((f) => existsSync(f)) : [];
  if (hits.length > 1) throw new Error(`« ${name} » existe sur plusieurs serveurs : précise --url http://hôte:port`);
  return hits[0] ?? join(DIR, base);
}

async function serve(name: string, opt: Record<string, string>): Promise<void> {
  const url = opt.url ?? "http://127.0.0.1:8787";
  const { who, salon } = await identify(name, url, opt);
  const p = new PlaytestPlayer(who, salon);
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
  writeFileSync(sessionFile(name, url), JSON.stringify({ port: (http.address() as { port: number }).port, pid: process.pid } satisfies SessionFile), { mode: 0o600 });
  console.log(`playtest « ${name} » connecté (${p.admin ? "admin" : "joueur"}), commandes : pnpm playtest do ${name} "<commande>"`);
}

async function send(name: string, command: string, url?: string): Promise<string> {
  const session = readSession(locate(name, url));
  if (!session) return `Aucune session « ${name} ». Lance d'abord : pnpm playtest serve ${name} --invite <lien>`;
  const res = await fetch(`http://127.0.0.1:${session.port}/`, { method: "POST", body: command }).catch(() => null);
  if (!res) return `La session « ${name} » ne répond plus : relance serve (sans --invite), elle reprendra sa place.`;
  return res.text();
}

async function main(): Promise<void> {
  const [mode, name, ...rest] = process.argv.slice(2);
  const { pos, opt } = parseArgs(rest);
  if (!mode || !name) {
    console.log(`Usage :
  pnpm playtest serve <nom> --invite <lien d'invitation> [--salon <lien>] [--url http://127.0.0.1:8787] [--pseudo P] [--watch CODE]
  pnpm playtest do <nom> "<commande>" [--url …]     (--url seulement si le nom existe sur deux serveurs)
  pnpm playtest repl <nom> --invite <lien> [...]
  pnpm playtest stop <nom>

${HELP}`);
    return;
  }
  if (mode === "serve") {
    if (opt.foreground !== undefined || process.env.TRIPOT_PLAYTEST_CHILD) return serve(name, opt);
    // Détaché : la session survit à la commande ; sortie dans un fichier journal.
    const url = opt.url ?? "http://127.0.0.1:8787";
    const file = sessionFile(name, url);
    if (opt.neuf !== undefined) forget(name, url);
    // Le compte d'abord, ici : une invitation refusée se voit tout de suite.
    await identify(name, url, opt);
    rmSync(file, { force: true });
    const child = spawn(process.execPath, [...process.execArgv, process.argv[1]!, "serve", name, ...rest], {
      detached: true,
      stdio: "ignore",
      env: { ...process.env, TRIPOT_PLAYTEST_CHILD: "1" },
    });
    child.unref();
    for (let k = 0; k < 100 && !existsSync(file); k++) await new Promise((r) => setTimeout(r, 100));
    console.log(existsSync(file) ? await send(name, "etat", url) : "La session n'a pas démarré (serveur lancé ?)");
    return;
  }
  if (mode === "do") {
    console.log(await send(name, pos.join(" "), opt.url));
    return;
  }
  if (mode === "stop") {
    console.log(await send(name, "__stop__", opt.url));
    rmSync(locate(name, opt.url), { force: true });
    return;
  }
  if (mode === "repl") {
    const { who, salon } = await identify(name, opt.url ?? "http://127.0.0.1:8787", opt);
    const p = new PlaytestPlayer(who, salon);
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
