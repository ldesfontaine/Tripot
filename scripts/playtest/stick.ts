/*
 * Playtest TheStick : bots scriptés et observateur, sur le vrai serveur et le vrai protocole.
 *
 * Un agent ne peut pas jouer à 60 Hz tour par tour : on lance donc des bots (comportements
 * simples et lisibles) et l'agent maître du jeu observe le match et son journal.
 *
 *   pnpm playtest:stick bot <nom> --invite <lien|jeton> [--style agressif|prudent|aleatoire] [--url …]
 *       [--creer --demarrer <n> --mode ffa|duel|teams --vies <n> --duree <s> --arene toits|usine|volcan]
 *       (--creer : le bot crée le salon, affiche son lien et lance le match dès <n> joueurs prêts)
 *   pnpm playtest:stick observe <nom> --invite <invitation admin> --watch <CODE> [--url …]
 *
 * Le bot ne voit que ce qu'un joueur voit (snapshots publics) et n'envoie que des inputs
 * clavier (gauche, droite, saut, bas, frapper, haut, utiliser) : aucune triche possible.
 */
import { WebSocket } from "ws";
import {
  Act,
  BOW_MAX,
  Btn,
  BrClient,
  ITEM_NAMES,
  Item,
  PROTOCOL_VERSION,
  TICK_MS,
  type BrEvent,
  type RenderFighter,
  type ServerMessage,
  type StickView,
} from "../../packages/shared/src/index.ts";

type Style = "agressif" | "prudent" | "aleatoire";

function parseArgs(argv: string[]): { pos: string[]; opt: Record<string, string> } {
  const pos: string[] = [];
  const opt: Record<string, string> = {};
  for (let k = 0; k < argv.length; k++) {
    const a = argv[k]!;
    if (a.startsWith("--")) opt[a.slice(2)] = argv[k + 1] && !argv[k + 1]!.startsWith("--") ? argv[++k]! : "";
    else pos.push(a);
  }
  return { pos, opt };
}

const tokenOf = (s: string | undefined, key: string) => {
  if (!s) return undefined;
  const m = new RegExp(`${key}=([A-Za-z0-9_-]+)`).exec(s);
  return m ? m[1] : /^[A-Za-z0-9_-]{16,128}$/.test(s) ? s : undefined;
};

const stamp = () => new Date().toISOString().slice(11, 19);

async function main(): Promise<void> {
  const [mode, name, ...rest] = process.argv.slice(2);
  const { opt } = parseArgs(rest);
  if ((mode !== "bot" && mode !== "observe") || !name) {
    console.log(`Usage :
  pnpm playtest:stick bot <nom> --invite <lien> [--style agressif|prudent|aleatoire] [--url http://127.0.0.1:8787]
  pnpm playtest:stick observe <nom> --invite <invitation admin> --watch <CODE> [--url …]`);
    return;
  }
  const url = new URL(opt.url ?? "http://127.0.0.1:8787");
  const invite = tokenOf(opt.invite, "invite");
  const salon = tokenOf(opt.invite, "salon") ?? tokenOf(opt.salon, "salon");
  const style = (opt.style as Style) ?? "agressif";
  const ws = new WebSocket(`${url.protocol === "https:" ? "wss" : "ws"}://${url.host}/ws`, { headers: { Origin: url.origin } });
  let id = 1;
  const act = (a: object) => ws.send(JSON.stringify({ ...a, id: id++ }));
  let me: string | null = null;
  let view: StickView | null = null;
  let net: BrClient | null = null;
  let roomCode: string | null = null;
  const stats = { snaps: 0, bytes: 0, hits: 0, kos: 0 };
  let started = false;
  let ending = false;
  const log = (s: string) => console.log(`${stamp()} ${s}`);
  const pname = (slot: number) => view?.players.find((p) => p.slot === slot)?.name ?? `#${slot}`;

  ws.on("open", () => ws.send(JSON.stringify({ t: "hello", v: PROTOCOL_VERSION, ...(invite ? { invite } : {}), ...(salon ? { salon } : {}), name: opt.pseudo ?? name })));
  ws.on("close", (c) => {
    log(`[système] connexion fermée (${c})`);
    process.exit(0);
  });
  ws.on("message", (d, bin) => {
    if (bin) {
      const bytes = new Uint8Array(d as Buffer);
      stats.snaps++;
      stats.bytes += bytes.length;
      net?.onSnapshot(bytes, performance.now());
      for (const e of net?.events.splice(0) ?? []) logEvent(e);
      return;
    }
    const m = JSON.parse(d.toString()) as ServerMessage;
    if (m.t === "welcome") {
      me = m.playerId;
      log(`connecté (${m.admin ? "admin" : "joueur"})`);
      if (mode === "observe" && opt.watch) act({ t: "room.watch", code: opt.watch });
      if (mode === "bot" && opt.creer !== undefined) {
        act({ t: "room.create", game: "thestick" });
        const settings: Record<string, string | number> = {};
        if (opt.mode) settings.mode = opt.mode;
        if (opt.vies) settings.lives = Number(opt.vies);
        if (opt.duree) settings.roundSec = Number(opt.duree);
        if (opt.arene) settings.arena = opt.arene;
        if (Object.keys(settings).length) act({ t: "room.settings", settings });
      }
    } else if (m.t === "room") {
      if (m.room && m.room.code !== roomCode) {
        roomCode = m.room.code;
        log(`salon ${m.room.code} « ${m.room.name} » · ${m.room.players.map((p) => p.name).join(", ")}`);
        if (opt.creer !== undefined) log(`lien d'invitation du salon : ${url.origin}/#salon=${m.room.salon}`);
        if (mode === "bot" && m.room.phase === "lobby") act({ t: "room.ready", ready: true });
      }
      // Hôte bot : lance le match dès que le nombre de joueurs voulu est prêt.
      const want = Number(opt.demarrer ?? 0);
      const r = m.room;
      if (r && opt.creer !== undefined && want && r.phase === "lobby" && r.players.length >= want && r.players.every((p) => p.host || p.ready) && !started) {
        started = true;
        act({ t: "room.start" });
      }
      if (!m.room) roomCode = null;
    } else if (m.t === "game") {
      view = m.state as StickView;
      const slot = view.players.find((p) => p.id === me)?.slot;
      if (!net) {
        net = new BrClient(slot ?? 99, view.arena);
        log(`match : arène ${view.arena}, mode ${view.mode}, joueurs ${view.players.map((p) => `${p.name}${view!.mode === "teams" ? `(équipe ${p.team + 1})` : ""}`).join(", ")}`);
      }
      if (view.ended && !ending) {
        ending = true;
        log(`FIN : ${view.mode === "teams" ? `équipe ${view.ended.team + 1}` : pname(view.ended.winner)} gagne · classement ${view.ended.ranking.map((s) => `${pname(s)} (${view!.ended!.lives[s]} vie(s), ${view!.ended!.kos[s]} KO)`).join(", ")}`);
        report();
        setTimeout(() => process.exit(0), 300);
      }
    } else if (m.t === "ack" && !m.ok) log(`[refusé] ${m.code}${m.msg ? ` : ${m.msg}` : ""}`);
  });

  function logEvent(e: BrEvent): void {
    switch (e.e) {
      case "hit":
        stats.hits++;
        log(`${pname(e.a)} touche ${pname(e.v)} (éjection ${e.kb})`);
        break;
      case "ko":
        stats.kos++;
        log(`KO : ${pname(e.v)}${e.by >= 0 ? ` (par ${pname(e.by)})` : " (chute)"}`);
        break;
      case "pick":
        log(`${pname(e.p)} ramasse ${ITEM_NAMES[e.kind] ?? "?"}`);
        break;
      case "fire":
        log(`${pname(e.p)} tire une flèche (charge ${e.power} %)`);
        break;
      case "boom":
        log(`BOUM en (${e.x}, ${e.y})`);
        break;
      case "slip":
        log(`${pname(e.p)} glisse sur une pelure`);
        break;
      case "respawn":
        log(`${pname(e.p)} réapparaît`);
        break;
      default:
        break;
    }
  }

  function report(): void {
    const corr = [...(net?.corrections ?? [])].sort((a, b) => a - b);
    log(
      `[stats] ${stats.snaps} snapshots, ${(stats.bytes / Math.max(1, stats.snaps)).toFixed(0)} o en moyenne · ${stats.hits} coups, ${stats.kos} KO` +
        (mode === "bot" ? ` · correction de prédiction médiane ${corr[Math.floor(corr.length / 2)]?.toFixed(1) ?? "?"} px, max ${corr.at(-1)?.toFixed(0) ?? "?"} px` : ""),
    );
  }
  if (mode === "observe") setInterval(report, 15_000);

  if (mode !== "bot") return;

  // --- Cerveau du bot : une décision par tick, à partir de ce qu'il voit. ---
  let held = 0;
  let acc = 0;
  let last = performance.now();
  let wander = 1;
  setInterval(() => {
    const now = performance.now();
    acc += Math.min(250, now - last);
    last = now;
    while (acc >= TICK_MS) {
      acc -= TICK_MS;
      if (!net || !view || view.ended) continue;
      const rs = net.render(now);
      const self = net.local;
      if (!rs || !self || self.act === Act.Dead) continue;
      held = decide(self, rs.fighters, rs.items, style, held, () => (wander = Math.random() < 0.01 ? -wander : wander), wander, view);
      ws.send(net.tickInput(held, now));
    }
  }, 4);
}

function decide(
  self: RenderFighter | { x: number; y: number; ground: boolean; item: number; charge: number; act: number; team?: number; slot: number },
  fighters: RenderFighter[],
  items: { kind: number; x: number; y: number }[],
  style: Style,
  prev: number,
  flip: () => void,
  wander: number,
  view: StickView,
): number {
  let b = 0;
  const myTeam = view.players.find((p) => p.slot === self.slot)?.team ?? self.slot;
  const foes = fighters.filter((f) => f.slot !== self.slot && f.act !== Act.Dead && f.lives > 0 && (view.mode !== "teams" || (view.players.find((p) => p.slot === f.slot)?.team ?? f.slot) !== myTeam));
  const foe = foes.sort((a, c) => Math.abs(a.x - self.x) - Math.abs(c.x - self.x))[0];
  // Rester sur l'arène : revenir vers le centre si l'on s'approche du vide.
  if (self.x < 300 || self.x > 1300) {
    b |= self.x < 800 ? Btn.Right : Btn.Left;
    if (!self.ground && !(prev & Btn.Jump)) b |= Btn.Jump;
    return b;
  }
  if (style === "aleatoire") {
    flip();
    b |= wander > 0 ? Btn.Right : Btn.Left;
    if (Math.random() < 0.03) b |= Btn.Jump;
    if (Math.random() < 0.05) b |= Btn.Attack;
    if (Math.random() < 0.02) b |= Btn.Use;
    return b;
  }
  // Ramasser un objet proche si l'on a les mains vides.
  const ground = items.filter((i) => i.kind < 100);
  const near = ground.find((i) => Math.abs(i.x - self.x) < 24 && Math.abs(i.y - self.y) < 40);
  if (!self.item && near && !(prev & Btn.Use)) return Btn.Use;
  if (!self.item && style === "prudent" && ground.length) {
    const it = ground.sort((a, c) => Math.abs(a.x - self.x) - Math.abs(c.x - self.x))[0]!;
    b |= it.x > self.x ? Btn.Right : Btn.Left;
    if (it.y < self.y - 40 && self.ground && !(prev & Btn.Jump)) b |= Btn.Jump;
    return b;
  }
  if (!foe) return 0;
  const dx = foe.x - self.x;
  const dy = foe.y - self.y;
  const range = self.item === Item.Epee ? 80 : self.item === Item.Gant ? 130 : 55;
  if (self.item === Item.Arc) {
    // Arc : charger à fond puis tirer, de loin.
    if (self.act === Act.Charge) return self.charge >= BOW_MAX ? (dx > 0 ? Btn.Right : Btn.Left) : Btn.Attack | (Math.abs(dy) > 120 && dy < 0 ? Btn.Up : 0);
    if (Math.abs(dx) > 260) return Btn.Attack;
  }
  if (self.item === Item.Banane || self.item === Item.Petard) {
    if (Math.abs(dx) < 400 && !(prev & Btn.Use)) return (dx > 0 ? Btn.Right : Btn.Left) | Btn.Use;
  }
  const away = style === "prudent" && Math.abs(dx) < 140 && self.item !== Item.Epee;
  if (Math.abs(dx) > range * 0.8) b |= (dx > 0) !== away ? Btn.Right : Btn.Left;
  else b |= dx > 0 ? Btn.Right : Btn.Left; // se tourner vers la cible
  if ((dy < -60 || Math.abs(self.x - foe.x) > 40) && self.ground && Math.random() < 0.06 && !(prev & Btn.Jump)) b |= Btn.Jump;
  if (dy > 60 && self.ground) b |= Btn.Down;
  if (Math.abs(dx) < range && Math.abs(dy) < 70 && !(prev & Btn.Attack)) b |= Btn.Attack;
  if (Math.abs(dx) < 50 && dy < -60 && !(prev & Btn.Attack)) b |= Btn.Attack | Btn.Up;
  return b;
}

main().catch((e: Error) => {
  console.error(`erreur : ${e.message}`);
  process.exit(1);
});
