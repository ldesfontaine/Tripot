import type { GameId, GamePlayer } from "@tripot/shared";
import { BoardCarrier, Carrier, Frame, MAX_COPY, framed, fresher, pack, readCopy, readTable, settleTable, squeeze, unpack, type Carriable, type Copy } from "@tripot/shared/carry";
import type { FromWorker, ToWorker } from "./talk.js";

/*
 * L'ouvrier de celui qui porte : le jeu y tourne à part de la page, à son rythme même quand l'onglet est caché. Les canaux des autres joueurs lui
 * sont confiés ; le mien passe par la page. Il ne parle au serveur que par des copies, que la page transmet.
 */

const GAMES: Partial<Record<GameId, () => Promise<Carriable>>> = {
  thestick: () => import("@tripot/shared/carry/thestick").then((m) => m.stickCarry),
  theheist: () => import("@tripot/shared/carry/theheist").then((m) => m.heistCarry),
  monoflop: () => import("@tripot/shared/carry/monoflop").then((m) => m.monoflopCarry),
  "jour-de-paie": () => import("@tripot/shared/carry/jour-de-paie").then((m) => m.jourDePaieCarry),
};
/** Un canal qui n'avance plus : inutile d'empiler, le jeu renverra l'état d'après. */
const CLOGGED = 64 * 1024;
const LOAD_MS = 2000;

const post = (m: FromWorker, give: Transferable[] = []) => (self as unknown as Worker).postMessage(m, give);

interface Run {
  term: number;
  carrier: Carrier | BoardCarrier;
  seats: GamePlayer[];
  over: boolean;
}
let run: Run | null = null;
let me = "";
let next = "";
let mineOpen = false;
/** Heure du serveur, moins celle de cet ouvrier : son compteur, lui, ne saute pas quand la machine est remise à l'heure. */
let clock = 0;
const serverNow = (): number => Math.round(performance.now() + clock);
/** Le canal de chacun, et le passage de main pour lequel il a été ouvert. */
const channels = new Map<string, { c: RTCDataChannel; term: number }>();
let timer = 0;
let [busy, sent, steps, since] = [0, 0, 0, performance.now()];

function send(to: string, frame: Uint8Array<ArrayBuffer>): void {
  if (to === me) return post({ t: "frame", bytes: frame }, [frame.buffer]);
  const c = channels.get(to)?.c;
  if (!c || c.readyState !== "open" || (frame[0] === Frame.Image && c.bufferedAmount > CLOGGED)) return;
  sent += frame.length;
  c.send(frame);
}

/** Un joueur envoie des octets à un jeu temps réel, du texte à un plateau ; le reste n'est pas à lui. */
function receive(id: string, data: unknown): void {
  const c = run?.carrier;
  if (c instanceof BoardCarrier) typeof data === "string" && c.receive(id, data);
  else if (c && typeof data !== "string") c.receive(id, data instanceof ArrayBuffer ? new Uint8Array(data) : (data as Uint8Array));
}

// --- Plateaux : tout part dans l'ordre, et une vue ne se comprime qu'une fois pour tous.

let line: Promise<void> = Promise.resolve();
const inLine = (job: () => Promise<void>): void => void (line = line.then(job).catch(() => {}));
let squeezed = { text: "", bytes: new Uint8Array(0) as Uint8Array };
const encoder = new TextEncoder();

function tellBoard(to: string, kind: number, text: string): void {
  if (to === me) return post({ t: "news", kind, text });
  if (kind === Frame.Beat) return send(to, framed(kind));
  inLine(async () => {
    if (kind !== Frame.View) return send(to, framed(kind, encoder.encode(text)));
    if (squeezed.text !== text) squeezed = { text, bytes: await squeeze(text) };
    send(to, framed(kind, squeezed.bytes));
  });
}
/** La copie qui contient un coup : le remplaçant la confirme avant qu'on l'annonce. */
function holdBoard(state: Copy, at: number): boolean {
  const to = next;
  if (channels.get(to)?.c.readyState !== "open") return false;
  const packed = pack(state);
  inLine(async () => {
    const bytes = await packed;
    const out = new Uint8Array(4 + bytes.length);
    new DataView(out.buffer).setUint32(0, at);
    out.set(bytes, 4);
    send(to, framed(Frame.Hold, out));
  });
  return true;
}

/** Une copie part comprimée ; le temps de la comprimer, on a pu cesser de porter. */
async function copy(to: "next" | "server", state: Copy, term: number, final = false, over = false): Promise<void> {
  const bytes = await pack(state);
  if (to === "server") return post({ t: "copy", term, bytes, final, over }, [bytes.buffer as ArrayBuffer]);
  if (next && (final || run?.term === term)) send(next, framed(final ? Frame.Final : Frame.Copy, bytes));
}

function attach(id: string, c: RTCDataChannel, term: number): void {
  c.binaryType = "arraybuffer";
  const old = channels.get(id);
  channels.set(id, { c, term });
  old?.c.close();
  const live = () => channels.get(id)?.c === c && run?.term === term;
  const join = () => live() && run!.carrier.join(id);
  c.onopen = join;
  c.onclose = () => channels.get(id)?.c === c && (channels.delete(id), run?.carrier.leave(id));
  c.onmessage = ({ data }) => live() && receive(id, data);
  if (c.readyState === "open") join();
}

async function start(m: Extract<ToWorker, { t: "run" }>): Promise<void> {
  const game = await GAMES[m.game]?.();
  const copies: (Copy | null)[] = [];
  for (const { term, bytes } of m.copies) {
    const c = readCopy((await unpack(bytes, MAX_COPY))?.value);
    copies.push(c && { ...c, term });
  }
  const rng = (n: number) => crypto.getRandomValues(new Uint32Array(1))[0]! % n;
  // La plus avancée d'abord ; illisible, on se rabat sur l'autre.
  let carrier: Run["carrier"] | null = null;
  next = m.next;
  for (let best; game && !carrier && (best = copies.reduce(fresher, null)); copies.splice(copies.indexOf(best), 1)) {
    const now = serverNow();
    const table = game.def.engine ? readTable(best.state, m.seats, now, m.known) : undefined;
    const state = table === null ? null : game.restore(table ? table.game : best.state, m.seats, m.settings, { rng, now });
    if (!state) continue;
    carrier = table
      ? new BoardCarrier(game, m.seats, m.settings as object, settleTable(game.def.engine!, { ...table, game: state }, m.paused, now), {
          send: tellBoard,
          copy: (to, make, at) => (to === "next" ? holdBoard(make(), at) : (void copy(to, make(), m.term), false)),
        }, m.term, serverNow, rng)
      : new Carrier(game, m.seats, state, { send, copy: (to, make) => (to === "server" || next) && void copy(to, make(), m.term) }, m.term);
  }
  if (!carrier) return post({ t: "unable", term: m.term });
  run = { term: m.term, carrier, seats: m.seats, over: false };
  if (carrier instanceof BoardCarrier) carrier.presence(m.here), carrier.heir(next);
  for (const id of m.gone) carrier.forfeit(id);
  carrier.pause(m.paused);
  if (mineOpen) carrier.join(me);
  for (const [id, { c, term }] of channels) if (term === m.term && c.readyState === "open") carrier.join(id);
  post({ t: "ready", term: m.term });
  loop();
}

function loop(): void {
  clearTimeout(timer);
  if (!run) return;
  const at = performance.now();
  const wait = run.carrier.run();
  if (run.carrier.over && !run.over) {
    run.over = true;
    void copy("server", run.carrier.stop(), run.term, true, true);
  }
  const now = performance.now();
  busy += now - at;
  steps = run.carrier.played;
  if (now - since > LOAD_MS) {
    post({ t: "load", busy: busy / (now - since), up: (sent / (now - since)) * 1000, ticks: steps });
    [busy, sent, since] = [0, 0, now];
  }
  timer = self.setTimeout(loop, wait);
}

/** Ce qui arrive pendant que la partie se prépare (pause, départ, arrêt) attend qu'elle soit là. */
let waiting: ToWorker[] | null = null;
async function prepare(m: Extract<ToWorker, { t: "run" }>): Promise<void> {
  waiting = [];
  await start(m).catch(() => post({ t: "unable", term: m.term }));
  const late = waiting;
  waiting = null;
  for (const x of late) take(x);
}
/** Les canaux se prennent tout de suite : après, le navigateur ne le permet plus. */
const take = (m: ToWorker): void => {
  // À la réception : le jeu peut mettre du temps à se charger, et les messages attendent.
  if (m.t === "run" || m.t === "here") clock = Date.now() + m.clock - performance.now();
  if (waiting && m.t !== "open" && m.t !== "me") waiting.push(m);
  else hear(m);
};

self.onmessage = ({ data }: MessageEvent<ToWorker>) => take(data);

function hear(m: ToWorker): void {
  switch (m.t) {
    case "run":
      return void prepare(m);
    case "me":
      // Le jeu se charge d'avance : le jour d'une coupure, chaque instant compte.
      GAMES[m.game]?.().then((g) => run ?? g.warm?.(m.seats, m.settings)).catch(() => {});
      return void ((me = m.id), (mineOpen = true), run?.carrier.join(me));
    case "open":
      return attach(m.id, m.channel, m.term);
    case "mine":
      return receive(me, m.data);
    case "here":
      return void (run?.carrier instanceof BoardCarrier && run.carrier.presence(m.ids));
    case "pause":
      return run?.carrier.pause(m.on);
    case "gone":
      return run?.carrier.forfeit(m.id);
    case "next":
      next = m.id;
      return void (run?.carrier instanceof BoardCarrier && run.carrier.heir(next));
    case "stop": {
      const was = run;
      run = null;
      clearTimeout(timer);
      if (was && m.to !== undefined && !was.over) {
        next = m.to;
        void copy(m.to ? "next" : "server", was.carrier.stop(), was.term, true);
      }
      // Le temps que la dernière copie parte.
      const old = [...channels];
      self.setTimeout(() => {
        for (const [id, x] of old) x.c.close(), channels.get(id) === x && channels.delete(id);
      }, 1500);
    }
  }
}
