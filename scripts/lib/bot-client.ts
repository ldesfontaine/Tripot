/*
 * Joueur sans navigateur : un vrai client WebSocket qui passe par le même protocole que la page.
 * Il rejoint une salle, se dit prêt, joue à tous les jeux avec les robots, et revient à la salle.
 */
import { WebSocket } from "ws";
import { Bernards, BrClient, Btn, PROTOCOL_VERSION, TICK_MS, sameMatch, type ActionInput, type JView, type MView, type RoomView, type ServerMessage, type StickView } from "../../packages/shared/src/index.ts";
import { jourDePaieMove, monoflopMove } from "./robots.ts";

const rng = (n: number) => Math.floor(Math.random() * n);

export class BotClient {
  room: RoomView | null = null;
  /** Coups joués et parties menées à terme. */
  moves = 0;
  finished = 0;
  private id: string | null = null;
  private seq = 0;
  private ws!: WebSocket;
  private game: unknown = null;
  private stick: BrClient | null = null;
  private stickTimer: NodeJS.Timeout | null = null;
  private bernards: Bernards.BernardsClient | null = null;
  /** Réflexion en cours avant un coup (un seul à la fois). */
  private thinking: NodeJS.Timeout | null = null;
  private readonly acks = new Map<number, (refusal: string | null) => void>();
  private readonly waiters: { test: () => boolean; done: () => void }[] = [];

  private constructor(
    private readonly name: string,
    /** Réflexion avant chaque coup (ms). Infinity : ne joue que sur demande, voir once(). */
    private readonly think: number,
  ) {}

  /** `resume` : jeton de reprise, pour retrouver une place existante. `link` : lien d'invitation personnel (#invite=) ou lien de salle (#salon=). */
  static async join(link: string, name: string, think = 0, resume?: string): Promise<BotClient> {
    const bot = new BotClient(name, think);
    const url = new URL(link);
    const [kind, token] = url.hash.slice(1).split("=") as [string, string];
    bot.ws = new WebSocket(`${url.protocol === "https:" ? "wss" : "ws"}://${url.host}/ws`, { headers: { Origin: url.origin } });
    bot.ws.binaryType = "arraybuffer";
    bot.ws.on("open", () => bot.raw({ t: "hello", v: PROTOCOL_VERSION, [kind]: token, name, ...(resume ? { resume } : {}) }));
    bot.ws.on("message", (data, binary) => {
      if (binary) (bot.stick ?? bot.bernards)?.onSnapshot(new Uint8Array(data as ArrayBuffer), performance.now());
      else bot.onMessage(JSON.parse(Buffer.from(data as ArrayBuffer).toString()) as ServerMessage);
    });
    bot.ws.on("error", () => bot.close());
    bot.ws.on("close", () => bot.leaveMatch());
    await bot.until(() => bot.id !== null);
    return bot;
  }

  private raw(m: object): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  /** Envoie une action ; la promesse donne la réponse du serveur (null : acceptée, sinon le code du refus). */
  act(a: ActionInput): Promise<string | null> {
    const id = ++this.seq;
    this.raw({ ...a, id });
    return new Promise((done) => this.acks.set(id, done));
  }

  /** Attend qu'une condition devienne vraie (réévaluée à chaque message, et deux fois par seconde). */
  until(test: () => boolean, ms = 120_000): Promise<void> {
    if (test()) return Promise.resolve();
    return new Promise((done, ko) => {
      const limit = Date.now() + ms;
      const t = setInterval(() => {
        if (test()) this.settle();
        else if (Date.now() > limit) (clearInterval(t), ko(new Error(`${this.name} attend toujours`)));
      }, 500);
      this.waiters.push({ test, done: () => (clearInterval(t), done()) });
    });
  }

  private onMessage(m: ServerMessage): void {
    if (m.t === "welcome") {
      this.id = m.playerId;
      this.seq = m.lastAck;
    } else if (m.t === "ack") {
      this.acks.get(m.id)?.(m.ok ? null : m.code);
      this.acks.delete(m.id);
    } else if (m.t === "room") {
      if (!sameMatch(this.room, m.room)) this.leaveMatch();
      this.room = m.room;
      const me = m.room?.players.find((p) => p.id === this.id);
      if (me && !me.host && !me.ready && m.room!.phase === "lobby") void this.act({ t: "room.ready", ready: true });
    } else if (m.t === "game") {
      const over = (this.game as { ended?: unknown } | null)?.ended;
      this.game = m.state;
      if (!over && (m.state as { ended?: unknown }).ended) this.finished++;
      if (this.room?.game === "thestick") this.playStick(m.state as StickView);
      if (this.room?.game === "bernards") this.playBernards(m.state as Bernards.BernardsView);
    }
    this.settle();
    this.consider();
  }

  private settle(): void {
    for (let i = this.waiters.length - 1; i >= 0; i--) if (this.waiters[i]!.test()) this.waiters.splice(i, 1)[0]!.done();
  }

  get over(): boolean {
    return !!(this.game as { ended?: unknown } | null)?.ended;
  }

  private get realtime(): boolean {
    return this.room!.game === "thestick" || this.room!.game === "bernards";
  }

  /** Joue si la partie m'attend ; un seul coup en vol à la fois. */
  private consider(): void {
    if (this.think === Infinity || this.thinking || !this.game || this.room!.paused || this.realtime) return;
    this.thinking = setTimeout(() => {
      this.thinking = null;
      this.once();
    }, this.think).unref();
  }

  /** Joue un coup si la partie attend ce robot. */
  once(): void {
    if (!this.game || this.room!.paused || this.realtime) return;
    const move = this.room!.game === "monoflop" ? monoflopMove(this.game as MView, this.id!) : jourDePaieMove(this.game as JView, this.id!, rng);
    if (!move) return;
    this.moves++;
    void this.act({ t: "game.move", move });
  }

  /** TheStick : 60 paquets par seconde, un pilote simple qui bouge, saute et frappe. */
  private playStick(v: StickView): void {
    if (v.ended) return this.stopStick();
    if (this.stickTimer) return;
    const slot = v.players.find((p) => p.id === this.id)?.slot ?? 0;
    const net = (this.stick = new BrClient(slot, v.arena));
    let t = 0;
    this.stickTimer = setInterval(() => {
      const now = performance.now();
      const all = net.render(now)?.fighters ?? [];
      net.events.length = 0;
      const me = all.find((f) => f.slot === slot);
      const foe = all.find((f) => f.slot !== slot && f.lives > 0);
      t++;
      let keys = 0;
      if (me && foe) {
        const out = me.x < 280 || me.x > 1320;
        const dx = (out ? 800 : foe.x) - me.x;
        if (dx > 30) keys |= Btn.Right;
        if (dx < -30) keys |= Btn.Left;
        if (t % 40 < 3) keys |= Btn.Jump;
        if (Math.abs(dx) < 80 && t % 12 < 4) keys |= Btn.Attack;
        if (t % 90 === 0) keys |= Btn.Use;
      }
      if (this.ws.readyState === WebSocket.OPEN) this.ws.send(net.tickInput(keys, now));
    }, TICK_MS);
  }

  /** Les Bernards : le robot du jeu, qui ne lit que l'écran de ce client. */
  private playBernards(v: Bernards.BernardsView): void {
    if (v.ended) return this.stopStick();
    const slot = v.players.find((p) => p.id === this.id)?.slot ?? 0;
    this.offers = v.picks[slot] ? 0 : v.offers.length;
    if (this.stickTimer) return;
    const net = (this.bernards = new Bernards.BernardsClient(slot, v.seed));
    const robot = new Bernards.Robot(new Bernards.Rng(Math.floor(Math.random() * 1e9)));
    this.stickTimer = setInterval(() => {
      const now = performance.now();
      const s = net.scene(now, 1);
      net.takeEvents(now);
      net.mine.length = 0;
      const me = net.local;
      if (!s || !me || this.room?.paused || this.ws.readyState !== WebSocket.OPEN) return;
      const input = robot.think({ city: net.city, broken: s.broken, limit: s.limit, level: s.level, me, props: s.props, humans: s.humans, left: s.phaseEnd - s.tick, whim: s.whim, mates: s.crabs, offers: this.offers });
      this.ws.send(net.tickInput(input, now));
    }, TICK_MS);
  }
  private offers = 0;

  private stopStick(): void {
    if (this.stickTimer) clearInterval(this.stickTimer);
    this.stickTimer = null;
    this.stick = null;
    this.bernards = null;
  }

  /** La partie n'est plus celle qu'on jouait : son état, et le coup qu'on y préparait, sont périmés. */
  private leaveMatch(): void {
    this.stopStick();
    if (this.thinking) clearTimeout(this.thinking);
    this.thinking = null;
    this.game = null;
  }

  close(): void {
    this.leaveMatch();
    this.ws.close();
  }
}
