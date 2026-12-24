/*
 * Joueur sans navigateur : un vrai client WebSocket qui passe par le même protocole que la page.
 * Il a son compte, comme tout le monde ; il rejoint une salle, se dit prêt, joue à tous les jeux avec les robots, et revient à la salle.
 */
import { randomUUID } from "node:crypto";
import { WebSocket } from "ws";
import { BrClient, TheHeist, PROTOCOL_VERSION, TICK_MS, sameMatch, type ActionInput, type JView, type MView, type RoomView, type ServerMessage, type StickView } from "../../packages/shared/src/index.ts";
import { robotKeys } from "../../packages/shared/src/games/thestick/robot.ts";
import { autopilot } from "../theheist/pilote.ts";
import { Visitor, signup } from "./account.ts";
import { jourDePaieMove, monoflopMove } from "./robots.ts";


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
  private heist: TheHeist.HeistClient | null = null;
  /** Réflexion en cours avant un coup (un seul à la fois). */
  private thinking: NodeJS.Timeout | null = null;
  /** Dernier lien d'invitation reçu (robot administrateur). */
  private invitation: string | null = null;
  private readonly acks = new Map<number, (refusal: string | null) => void>();
  /** TheHeist : assis à la table, il ne touche à rien. Il faut être deux, et l'essai porte sur l'autre. */
  still = false;
  /** Il se met à jouer. */
  wake(): void {
    this.still = false;
    if (this.room?.game === "theheist" && this.game) this.playHeist(this.game as TheHeist.HeistView);
  }
  private readonly waiters: { test: () => boolean; done: () => void }[] = [];

  private constructor(
    private readonly name: string,
    /** Réflexion avant chaque coup (ms). Infinity : ne joue que sur demande, voir once(). */
    private readonly think: number,
  ) {}

  /** `door` : lien d'invitation à usage unique (le compte est créé), ou navigateur déjà connecté. `table` : lien de la salle où s'asseoir. */
  static async join(door: string | Visitor, name: string, think = 0, table?: string): Promise<BotClient> {
    const bot = new BotClient(name, think);
    const who = typeof door === "string" ? await signup(door, name) : door;
    const salon = table && /#salon=([\w-]+)/.exec(table)![1];
    bot.ws = new WebSocket(who.wsUrl, { headers: who.headers });
    bot.ws.binaryType = "arraybuffer";
    bot.ws.on("open", () => bot.raw({ t: "hello", v: PROTOCOL_VERSION, client: `robot-${randomUUID()}`, ...(salon ? { salon } : {}) }));
    bot.ws.on("message", (data, binary) => {
      if (binary) (bot.stick ?? bot.heist)?.onSnapshot(new Uint8Array(data as ArrayBuffer), performance.now());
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

  /** Invite quelqu'un, comme l'hôte depuis son panneau d'administration. */
  async invite(label: string, admin = false): Promise<string> {
    this.invitation = null;
    const refusal = await this.act({ t: "admin.invite", label, admin });
    if (refusal) throw new Error(`invitation refusée : ${refusal}`);
    await this.until(() => this.invitation !== null, 5000);
    return this.invitation!;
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
    } else if (m.t === "link") {
      this.invitation = m.url;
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
      if (this.room?.game === "theheist") this.playHeist(m.state as TheHeist.HeistView);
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
    return this.room!.game === "thestick" || this.room!.game === "theheist";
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
    const move = this.room!.game === "monoflop" ? monoflopMove(this.game as MView, this.id!) : jourDePaieMove(this.game as JView, this.id!);
    if (!move) return;
    this.moves++;
    void this.act({ t: "game.move", move });
  }

  /** TheStick : 60 paquets par seconde, joués par le robot de combat. */
  private playStick(v: StickView): void {
    if (v.ended) return this.stopStick();
    // Nouvelle manche : autre arène, nouveau client de match.
    if (this.stickTimer && this.stick?.round === v.round) return;
    this.stopStick();
    const slot = v.players.find((p) => p.id === this.id)?.slot ?? 0;
    const net = (this.stick = new BrClient(slot, v.arena, v.round));
    const team = (k: number) => v.players.find((p) => p.slot === k)?.team;
    const mind = { random: Math.random, greed: Math.random(), caution: 0.7 };
    let keys = 0;
    this.stickTimer = setInterval(() => {
      const now = performance.now();
      const rs = net.render(now);
      net.events.length = 0;
      if (rs) {
        const tick = Math.round(net.stageTick(now));
        keys = robotKeys({ arena: v.arena, tick, solids: net.env(tick).solids, cracks: net.cracks, hazard: rs.hazard, fighters: rs.fighters, items: rs.items.filter((i) => i.kind < 100), friends: (a, b) => team(a) === team(b) }, slot, keys, mind);
      }
      if (this.ws.readyState === WebSocket.OPEN) this.ws.send(net.tickInput(keys, now));
    }, TICK_MS);
  }

  /** TheHeist : il court, saute et appuie un peu partout, en ne lisant que son écran. */
  private playHeist(v: TheHeist.HeistView): void {
    if (v.ended) return this.stopStick();
    if (this.stickTimer || this.still) return;
    const net = (this.heist = new TheHeist.HeistClient(v.players.find((p) => p.id === this.id)?.slot ?? 0));
    // Le même joueur automatique que dans les parcours : il ne lit que ce que son client reçoit.
    let play: ((s: TheHeist.Scene, me: TheHeist.ActorPose, net: TheHeist.HeistClient) => TheHeist.Input) | null = null;
    const page = globalThis as unknown as { window?: unknown };
    const was = page.window;
    page.window = { __heist: { auto: (f: typeof play) => (play = f), net: () => net, local: () => net.local, nav: () => TheHeist.loadMap(net.scene(performance.now(), 1)!.map.id, net.scene(performance.now(), 1)!.map.small).nav } };
    autopilot();
    page.window = was;
    // Une main humaine : 0,4 s pour réagir, des rafales, une visée qui tremble. Sans cela il assommait tout le monde.
    let hot = 0;
    let shake = 0;
    const human = (i: TheHeist.Input): TheHeist.Input => {
      if (!(i.b & TheHeist.Key.Main)) return (hot = 0), i;
      hot++;
      shake = shake * 0.94 + (Math.random() - 0.5) * 9;
      const fire = hot > 24 && hot % 100 < 55;
      return { ...i, b: fire ? i.b : i.b & ~TheHeist.Key.Main, yaw: (i.yaw + Math.round(shake) + 4096) & 4095 };
    };
    this.stickTimer = setInterval(() => {
      const now = performance.now();
      const s = net.scene(now, 1);
      if (!s || !net.local || this.room?.paused || this.ws.readyState !== WebSocket.OPEN) return;
      net.takeEvents(now);
      net.mine.length = 0;
      const me = s.actors.find((a) => a.local);
      const bytes = net.tickInput(me && s.phase <= TheHeist.Phase.Play ? human(play!(s, me, net)) : { b: 0, dir: 0, yaw: 0, pitch: 0 }, now);
      if (bytes) this.ws.send(bytes);
    }, TICK_MS);
  }

  private stopStick(): void {
    if (this.stickTimer) clearInterval(this.stickTimer);
    this.stickTimer = null;
    this.stick = null;
    this.heist = null;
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
