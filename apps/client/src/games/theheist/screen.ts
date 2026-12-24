import "./theheist.css";
import { Plan, wordOf } from "./plan.js";
import {
  LEDS, LIT, Look as Case, ROOMS_OF, RYTHME, roomOf,
  CLASSES, Gate, HeistClient, Job, Key, PROPS, PULSE, Phase, Prize, St, TICK_MS, TOSS, Team, aimOf, classesOf, firedBy, handle, ladderAt, loadMap, OwnAct, ownAhead, rayThing, switchAhead, toTurn,
  type ActorPose, type GameEvent, type HeistView, type Input, type Place, type Scene, type Thing,
} from "@tripot/shared/theheist";
import type { ClientState } from "../../net/client.js";
import { GameMenu } from "../../ui/menu.js";
import { Capture } from "../../ui/pointer.js";
import { clear, dot, h, typo } from "../../ui/dom.js";
import { youTag } from "../../ui/you.js";
import { CALM, FAST, onSetting } from "../common/prefs.js";
import { ambience } from "../../sound.js";
import { brightness } from "./light/eye.js";
import type { GameScreen, GameScreenDeps } from "../registry.js";
import { Guide, LESSONS } from "./guide.js";
import { Follow, outForGood } from "./follow.js";
import { Controls, type Action } from "./keys.js";
import { BEDS, Pulse, hear, say } from "./sounds.js";
import { fineMatter } from "./matters.js";
import { heistRules } from "./rules.js";
import type { Look, Stage } from "./stage.js";
import { bright, field, flip, reach, speed, tall, view } from "./view.js";

/*
 * L'écran de TheHeist : regard à la souris, gestes à pas fixe, interface. Peu de texte : on se repère par le lieu,
 * la lumière et le son. L'objectif tient en une phrase, la sortie ouverte s'annonce par son nom.
 */

/** En dessous du seuil où l'on se fait voir, mais assez de lumière pour que le lieu paraisse clair : les bords s'assombrissent moins. */
const DIM = 0.09;
/** Juste avant d'être vu (0,25) : les bords se dégagent presque, tant qu'il est temps de reculer. */
const EDGE = 0.17;
/** Rien ne reste à l'écran sans servir : l'objectif quand il change, les commandes au départ de la manche, le reste quand il bouge (ms). */
const SHOW = { loss: 2400, goal: 7000, lives: 5000, keys: 9000, ammo: 2600, ready: 1800, health: 2600 } as const;
const MAP_NAMES = { rue: "Rue marchande", casino: "Casino", metro: "Station de métro" } as const;
const EVENT_ON = { averse: "Averse : les pas ne s'entendent plus.", jackpot: "Jackpot : le vacarme couvre les pas.", rame: "" } as const;
/** Ce qu'on vole, par lieu. */
const PRIZE = { rue: "le collier", casino: "la caisse de jetons", metro: "la mallette" } as const;
/** Le même, au pluriel, et au milieu d'une phrase : « le collier du KIOSQUE », « un collier ». */
const PRIZES = { rue: "les colliers", casino: "les caisses de jetons", metro: "les mallettes" } as const;
const ONE = { rue: "un collier", casino: "une caisse de jetons", metro: "une mallette" } as const;
const SOLO = { rue: ["Un seul suffit", "Aucun ne doit sortir"], casino: ["Une seule suffit", "Aucune ne doit sortir"], metro: ["Une seule suffit", "Aucune ne doit sortir"] } as const;
const listed = (l: readonly string[]): string => (l.length < 2 ? (l[0] ?? "") : `${l.slice(0, -1).join(", ")} ou ${l.at(-1)}`);
const norm = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Le vol vient d'avoir lieu : ce que chacun doit faire, dit une fois. Ensuite l'écran se tait. */
const soonOf = (s: Scene, thief: boolean): string => {
  const left = s.shut || RYTHME.disparaitre;
  const wait = Math.abs(left - 60) < 6 ? "une minute" : `${left} s`;
  return thief ? `Disparais : dans ${wait}, tu pourras forcer une sortie.` : `Trouve le voleur : dans ${wait}, il pourra sortir.`;
};
/** Le mot écrit sur chaque sortie : « TERRASSE, PARKING ou BALCON ». */
const waysOf = (s: Scene): string => listed(s.map.exits.map(wordOf));
const cap = (s: string): string => s[0]!.toUpperCase() + s.slice(1);
/** Texte où `[action]` devient une touche dessinée. */
function rich(el: HTMLElement, text: string, keys: Controls): void {
  clear(el);
  let last: HTMLElement | null = null;
  for (const bit of typo(text).split(/(\[\w+\])/)) {
    const a = /^\[(\w+)\]$/.exec(bit)?.[1];
    if (a) {
      last = h("span", { class: "keys" });
      if (a === "move") for (const k of keys.device === "manette" ? (["up"] as const) : (["up", "left", "down", "right"] as const)) last.append(h("kbd", {}, keys.label(k)));
      else last.append(h("kbd", {}, keys.label(a as Action)));
      el.append(last);
      continue;
    }
    // Une touche et la ponctuation qui la suit ne se coupent pas.
    const mark = last ? /^[\s\u00a0]?[.,:;!?]+/.exec(bit)?.[0] ?? "" : "";
    if (mark) last!.append(mark);
    el.append(bit.slice(mark.length));
    last = null;
  }
}

/** Un anneau, son fond et sa part faite ; rend la part, à remplir de 0 à 1. */
function ring(into: HTMLElement): (done: number) => void {
  const make = (tag: string, attrs: Record<string, string>): SVGElement => {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  const circle = (cls: string): SVGElement => make("circle", { class: cls, cx: "20", cy: "20", r: "16", pathLength: "1" });
  const part = circle("part");
  const svg = make("svg", { viewBox: "0 0 40 40", "aria-hidden": "true" });
  // Les trois crans d'une serrure : ils se remplissent avec ses voyants.
  svg.append(circle("back"), part, make("circle", { class: "cuts", cx: "20", cy: "20", r: "16", pathLength: String(LEDS) }));
  into.append(svg);
  let was = -1;
  return (done) => {
    if (done === was) return;
    was = done;
    part.style.strokeDashoffset = String(1 - Math.max(0, Math.min(1, done)));
  };
}

export class TheHeistScreen implements GameScreen {
  readonly el: HTMLElement;
  private readonly host = h("div", { class: "heist-stage" });
  private readonly veil = h("div", { class: "heist-veil" });
  /** Les bords de l'écran d'un voleur : sombres quand on est caché, dégagés dans la lumière, chauds quand un vigile regarde. Aucun mot ne le dit. */
  private readonly gloom = h("div", { class: "heist-gloom" });
  private readonly clock = h("strong");
  /** Ce qu'une chute vient de retirer à l'horloge. */
  private readonly loss = h("em");
  private endWas = 0;
  private lossUntil = 0;
  private readonly pips = h("div", { class: "heist-pips" });
  private readonly role = h("div", { class: "heist-role" });
  private readonly body = h("div", { class: "heist-body" }, h("small", {}, "Santé"), h("b", {}, h("i")), h("span"));
  private readonly wound = h("div", { class: "heist-from" }, h("i"));
  private readonly hitmark = h("div", { class: "heist-hit" });
  /** Ce qui arrive aux équipiers, quand il leur arrive quelque chose. */
  private readonly crew = h("ul", { class: "heist-crew" });
  private readonly lesson = h("p", { class: "heist-lesson", attrs: { role: "status", hidden: true } });
  private readonly guide = new Guide();
  private readonly tip = h("p", { class: "heist-tip", attrs: { role: "status", hidden: true } });
  private readonly acts = h("div", { class: "heist-acts" });
  private readonly cross = h("div", { class: "heist-cross" }, h("i"));
  /** Ce que je suis en train de faire (forcer, prendre, ouvrir) : un petit anneau qui se ferme autour du viseur. */
  private readonly ring = ring(this.cross);
  private readonly prompt = h("div", { class: "heist-prompt", attrs: { hidden: true } });
  private readonly big = h("div", { class: "heist-big", attrs: { hidden: true } });
  private readonly grab = h("button", { class: "heist-grab btn", attrs: { hidden: true } }, "Clique pour jouer");
  private readonly plan = new Plan();
  /** Le plan tenu à la touche : devant la partie qui continue, derrière l'objectif, le temps et les messages. */
  private readonly chart = h("div", { class: "heist-held", attrs: { hidden: true } });
  private readonly board = h("div", { class: "heist-board", attrs: { hidden: true } });
  private readonly marks = Array.from({ length: 10 }, () => h("div", { class: "heist-mark", attrs: { hidden: true } }, h("i"), h("span")));
  private readonly hud: HTMLElement;

  private readonly keys = new Controls();
  private readonly look: Look = { yaw: 0, pitch: -0.12 };
  /** Réglages de la souris, relus quand ils changent. */
  private hand = { x: 1, y: 1 };
  private readonly capture = new Capture(this.host, (byPlayer) => this.freed(byPlayer));
  private readonly menu: GameMenu;
  private turn = 0;
  private aim: Look = { yaw: 0, pitch: 0 };

  private view: HeistView | null = null;
  private net: HeistClient | null = null;
  private stage: Stage | null = null;
  private latest: Scene | null = null;
  private slot = -1;
  private raf = 0;
  private timer = 0;
  private acc = 0;
  private lastTick = performance.now();
  private last = performance.now();
  private painted = performance.now();
  private readonly unsub: (() => void)[] = [];
  private destroyed = false;
  private auto: ((s: Scene, me: ActorPose, net: HeistClient) => Input) | null = null;

  /** Regard tenu par le film, pas par la marche du robot. */
  private held = false;

  private tipUntil = 0;
  private hudKey = "";
  private actsKey = "";
  private round = -1;
  private downBy = "";
  private hurtAt = -1e9;
  private seenAt = -1e9;
  private litAt = -1e9;
  /** D'où vient le dernier coup, en direction du lieu. */
  private from = 0;
  private hitAt = -1e9;
  private sounds: { x: number; y: number; z: number; until: number; text: string }[] = [];
  private readonly pulse = new Pulse();
  private readonly strides: number[] = new Array(10).fill(0);
  private boardKey = "";
  private viewHeld = false;
  private mainHeld = false;
  private readonly follow = new Follow();
  /** Celui que la caméra suit : moi, ou un équipier une fois hors jeu. */
  private star: ActorPose | null = null;
  /** Classe demandée au clavier, envoyée au prochain tick. */
  private pick = 0;

  constructor(private readonly deps: GameScreenDeps) {
    this.hud = h("div", { class: "heist-hud" }, h("div", { class: "heist-top" }, this.clock, this.loss, this.pips), this.role, this.crew, this.body, ...this.marks, this.cross, this.wound, this.hitmark, this.prompt, this.tip, this.lesson, this.acts, this.big);
    this.el = h("section", { class: "heist" }, this.host, this.gloom, this.veil, this.chart, this.hud, this.grab, this.board);
    this.unsub.push(
      deps.client.onGame((v) => this.onView(v as HeistView)),
      deps.client.onBinary((data) => this.net?.onSnapshot(data, performance.now())),
    );
    this.keys.onPad = (name) => deps.toast(`Manette reconnue : ${name}.`);
    // À l'entraînement, il n'y a ni salle ni menu de page : le jeu ouvre le sien.
    this.menu = deps.menu ?? new GameMenu({ root: document.getElementById("app") ?? document.body, game: () => "theheist", screen: () => this, title: () => "TheHeist", training: true, leave: () => deps.client.act({ t: "room.leave" }) });
    this.keys.onMenu = () => (this.menu.isOpen ? this.menu.close() : this.menu.open());
    this.unsub.push(onSetting(() => this.settle()));
    this.settle();
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
    window.addEventListener("blur", this.release);
    // Le chat s'ouvre : plus aucune touche tenue.
    document.addEventListener("focusin", this.release);
    window.addEventListener("beforeunload", this.onLeave);
    window.addEventListener("mousedown", this.onMouse);
    window.addEventListener("mouseup", this.onMouse);
    window.addEventListener("mousemove", this.onMove);
    this.el.addEventListener("contextmenu", this.noMenu);
    this.host.addEventListener("wheel", this.onWheel, { passive: false });
    this.grab.addEventListener("click", () => this.lock());
    const g = deps.client.state.game;
    if (g) this.onView(g.view as HeistView);
  }

  // --- Vue JSON ------------------------------------------------------------------------------------------

  /** Passage de main auquel tient ce réseau (voir net/direct). */
  private term = 0;
  private connect(): void {
    const { client } = this.deps;
    this.term = client.term;
    this.net = new HeistClient(this.slot, undefined, client.guard?.());
  }

  private onView(v: HeistView): void {
    const first = !this.view;
    this.view = v;
    if (first) {
      this.slot = v.players.find((p) => p.id === this.deps.client.state.playerId)?.slot ?? -1;
      this.connect();
      void this.open();
      // La partie a changé de main : le même monde, à quelques instants près, sur un réseau neuf.
    } else if (this.term !== this.deps.client.term && !v.ended) this.connect();
    this.boardKey = "";
  }

  /** La 3D ne se charge qu'en entrant en partie. */
  private async open(): Promise<void> {
    const [{ Stage }] = await Promise.all([import("./stage.js"), document.fonts.load("800 40px 'Bricolage Grotesque Variable'")]);
    if (this.destroyed) return;
    this.stage = new Stage(this.host, () => (this.view?.players ?? []).map((p) => p.color));
    this.raf = requestAnimationFrame(this.frame);
    // Gestes à 60 par seconde, sur une minuterie à part : la cadence d'affichage n'y change rien.
    this.lastTick = performance.now();
    this.timer = window.setInterval(this.tick, 8);
    if (location.search.includes("debug")) this.expose();
  }

  // --- Entrées --------------------------------------------------------------------------------------------

  private get locked(): boolean {
    return this.capture.held;
  }
  private lock(): void {
    if (this.menu.isOpen || this.view?.ended || this.slot < 0) return;
    this.capture.take();
  }
  /** La souris n'est plus au jeu. Échap l'a libérée : c'est la seule trace de la touche, et elle suffit à ouvrir le menu. */
  private freed(byPlayer: boolean): void {
    this.release();
    if (byPlayer && !this.view?.ended) this.menu.open();
  }
  menuOpened(): void {
    this.release();
    this.capture.drop();
  }
  menuClosed(): void {
    if (!this.destroyed && this.keys.device !== "manette") this.lock();
  }
  /** Un réglage a changé, ou la partie s'ouvre. */
  private settle(): void {
    const v = speed.get();
    this.hand = { x: 0.0023 * v, y: 0.0021 * v * tall.get() * (flip.get() ? -1 : 1) };
    this.keys.reload();
    this.actsKey = "";
    if (brightness.get() !== bright.get()) brightness.set(bright.get());
    // Refaire le cadre coûte : seulement si la vue a changé.
    const frame = `${field.get()}|${reach.get()}`;
    if (this.framed !== frame) (this.framed = frame), this.stage?.refit();
    if (this.fine !== fineMatter.get()) (this.fine = fineMatter.get()), this.stage?.applyMatter();
  }
  private fine = fineMatter.get();
  private framed = "";
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement) return;
    const down = e.type === "keydown";
    this.stage?.wake();
    this.keys.learn(e);
    // Échap est à la page, qui ouvre le menu ; à l'entraînement, elle est à nous.
    if (e.code === "Escape") {
      if (down && !e.repeat && !this.deps.menu && !this.menu.isOpen) this.menu.open();
      return;
    }
    if (down) this.capture.gesture();
    if (down && !e.repeat && (e.code === "Digit1" || e.code === "Digit2")) this.pick = e.code === "Digit1" ? Key.One : Key.Two;
    const a = this.keys.strike(e, down);
    if (!a) return;
    // Fenêtre ouverte : le clavier est à elle. On ne retient que les touches relâchées.
    if (down && document.querySelector(".veil")) return;
    e.preventDefault();
    this.keys.press(a, down);
  };
  /** Ctrl et W, ou un clic à côté : le navigateur demande avant de fermer une partie en cours. */
  private readonly onLeave = (e: BeforeUnloadEvent): void => {
    if (this.view && !this.view.ended && this.slot >= 0) e.preventDefault();
  };
  private readonly onMouse = (e: MouseEvent): void => {
    const down = e.type === "mousedown";
    // Le premier clic donne la souris au jeu ; il ne tire pas.
    if (down && !this.locked && !this.capture.coming) {
      if (e.target instanceof Node && this.host.contains(e.target)) this.lock();
      return;
    }
    if (down) this.capture.gesture();
    const a = this.keys.actionOf(`Mouse${e.button}`);
    if (a) this.keys.press(a, down);
  };
  private readonly onMove = (e: MouseEvent): void => {
    this.stage?.wake();
    if (!this.locked && !this.capture.coming) return;
    // Un saut énorme vient du navigateur, pas de la main.
    if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
    this.turnBy(-e.movementX * this.hand.x, -e.movementY * this.hand.y);
  };
  private turnBy(yaw: number, pitch: number): void {
    this.look.yaw = norm(this.look.yaw + yaw);
    this.look.pitch = Math.max(-1.15, Math.min(0.85, this.look.pitch + pitch));
  }
  /** S'entraîner : une manche s'ouvre sans préparation, le regard part tout de suite du bon côté. */
  face(yaw: number): void {
    this.look.yaw = this.aim.yaw = norm(yaw);
  }
  private readonly noMenu = (e: Event): void => e.preventDefault();
  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.turn = Math.max(-6, Math.min(6, this.turn + Math.sign(e.deltaY) * 2));
  };
  private readonly release = (): void => this.keys.release();

  private readInput(): Input {
    const on = (a: Action): boolean => this.keys.on(a);
    const pad = this.keys.pads;
    let x = (on("right") ? 1 : 0) - (on("left") ? 1 : 0);
    let y = (on("up") ? 1 : 0) - (on("down") ? 1 : 0);
    if (pad.move && !x && !y) ({ x, y } = pad.move);
    const moving = x !== 0 || y !== 0;
    const dir = this.look.yaw + Math.atan2(-x, y);
    let b = moving ? Key.Move : 0;
    for (const [a, k] of [["walk", Key.Walk], ["duck", Key.Duck], ["jump", Key.Jump], ["use", Key.Use], ["main", Key.Main], ["alt", Key.Alt], ["drop", Key.Drop]] as const) if (on(a)) b |= k;
    if (this.turn) {
      b |= this.turn > 0 ? Key.TurnR : Key.TurnL;
      this.turn -= Math.sign(this.turn);
    }
    if (this.pick) (b |= this.pick), (this.pick = 0);
    // Le serveur doit savoir par où l'on regarde : il ne montre que ce que cette vue voit.
    if (on("view") !== this.viewHeld && (this.viewHeld = on("view"))) view.set(view.get() === "yeux" ? "epaule" : "yeux");
    if (on("main") !== this.mainHeld && (this.mainHeld = on("main"))) this.follow.next();
    if (view.get() === "yeux") b |= Key.Eyes;
    if (this.stage) this.stage.keys = b;
    this.keys.settle();
    return { b, dir: moving ? Math.round((dir / (2 * Math.PI)) * 256) & 255 : 0, yaw: toTurn(this.aim.yaw), pitch: toTurn(this.aim.pitch) };
  }

  /** Pauses finies dont l'horloge a tenu compte. */
  private resumed = 0;
  private readonly tick = (): void => {
    const now = performance.now();
    const dt = Math.min(250, now - this.lastTick);
    this.lastTick = now;
    const net = this.net;
    const paused = !!this.deps.client.state.room?.paused;
    const { resumed } = this.deps.client.state;
    if (this.resumed !== resumed) (this.resumed = resumed), net?.resume(now);
    if (!net || paused || this.view?.ended) return;
    this.acc += dt;
    while (this.acc >= TICK_MS) {
      this.acc -= TICK_MS;
      if (this.slot < 0) continue;
      const me = this.latest?.actors[this.slot];
      const input = this.auto && me && net.local && this.latest ? this.auto(this.latest, me, net) : this.readInput();
      const bytes = net.tickInput(input, now);
      if (bytes) this.deps.client.sendBinary(bytes);
    }
  };

  // --- Image ------------------------------------------------------------------------------------------------

  private readonly frame = (now: number): void => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.frame);
    if (FAST ? now - this.last < 200 : this.stage && !this.stage.cadence.due(now)) return;
    const dt = Math.min(250, now - this.last);
    this.last = now;
    const paused = !!this.deps.client.state.room?.paused;
    if (paused && this.tipUntil) this.tipUntil += dt;
    const pad = this.keys.pad();
    if (!this.menu.isOpen && (pad.look.x || pad.look.y)) this.turnBy((-pad.look.x * dt) / 1000, ((flip.get() ? -1 : 1) * pad.look.y * dt) / -1000);
    const { net, stage } = this;
    if (!net || !stage) return;
    // Tout se lit à l'heure de l'image, jamais à celle de la dernière minuterie : sinon la course tremble de quelques millisecondes à chaque image.
    if (this.acc + now - this.lastTick >= TICK_MS) this.tick();
    const s = net.scene(now, Math.max(-1, Math.min(1, (this.acc + now - this.lastTick) / TICK_MS)));
    if (!s) return;
    this.latest = s;
    const me = s.actors[this.watching(s)]!;
    if (s.round !== this.round) this.newRound(s, me);
    if (this.auto && !this.held) this.look.yaw += norm(me.face - this.look.yaw) * Math.min(1, dt / 220);
    const target = this.slot >= 0 && s.phase <= Phase.Play ? net.target(this.input()) : { job: -1, loot: false, exit: -1, thing: null, aimed: false };
    const over = s.phase >= Phase.Score && this.view?.results[s.round] ? { won: this.view.results[s.round]!.won } : null;
    const still = paused || !!this.view?.ended;
    this.star = this.follow.pick(s, me, now);
    if (!stage.idle(still, now)) {
      // Mon corps dit si je suis éclairé, avec la mesure même du serveur.
      const mine = s.actors[this.star.slot];
      stage.judged = mine?.local && mine.team === Team.Thief && mine.k < 0 && s.phase === Phase.Play ? (net.self.lit >= LIT ? 1 : 0) : -1;
      stage.frame(s, now, Math.min(250, now - this.painted), this.look, this.star.slot, null, over, net.serverTick(performance.now()));
      this.painted = now;
      if (me.local) {
        this.bodies.length = 0;
        for (const a of s.actors) if (a.seen && !a.local && a.k < 0 && a.st !== St.Down) this.bodies.push(a);
        this.aim = stage.aim(me, this.look, this.walls, this.bodies);
      }
    }
    for (const e of net.mine.splice(0)) this.onMine(e.e, e.n, s, me, now);
    for (const e of net.takeEvents(performance.now())) this.onEvent(e, s, me, now);
    this.interface(s, me, target, now, dt);
  };

  /** Observateur : on suit le premier voleur. */
  private watching(s: Scene): number {
    return this.slot >= 0 && this.slot < s.actors.length ? this.slot : Math.max(0, s.actors.findIndex((a) => a.team === Team.Thief && a.seen));
  }
  private input(): Input {
    return { b: 0, dir: 0, yaw: toTurn(this.aim.yaw), pitch: toTurn(this.aim.pitch) };
  }

  private readonly bodies: ActorPose[] = [];
  /** Ce que le viseur touche avant les gens : décor, objets, et ce qui en a l'air. */
  private readonly walls = (o: { x: number; y: number; z: number }, u: { x: number; y: number; z: number }, far: number): number => {
    const s = this.latest!;
    let d = this.net!.space!.ray(o.x, o.y, o.z, o.x + u.x * far, o.y + u.y * far, o.z + u.z * far, true);
    const see = (t: Thing): void => void (d = Math.min(d, rayThing(t, o.x, o.y, o.z, u.x, u.y, u.z, 0.02)));
    for (const t of s.things) see(t);
    for (const a of s.actors) if (a.seen && !a.local && a.k >= 0) see({ k: a.k, x: a.x, y: a.y, z: a.z, dir: a.pdir });
    return d;
  };

  private newRound(s: Scene, me: ActorPose): void {
    ambience(BEDS[s.map.id]);
    this.round = s.round;
    this.look.yaw = me.face;
    this.look.pitch = -0.12;
    this.sounds = [];
    this.hudKey = this.actsKey = this.goalKey = "";
  }

  // --- Événements ----------------------------------------------------------------------------------------------

  private pushed = { gate: -1, at: -1e9 };
  /** Mes gestes : son et image tout de suite, sans attendre le serveur. */
  private onMine(e: string, n: number, s: Scene, me: ActorPose, now: number): void {
    if (e === "push") {
      // La porte que je pousse : son bruit part tout de suite, une seule fois ; l'écran la montre déjà ouverte.
      if (this.pushed.gate === n >> 1 && now - this.pushed.at < 1500) return;
      this.pushed = { gate: n >> 1, at: now };
      const g = s.map.gates[n >> 1]!;
      const ev: GameEvent = { e: "gate", h: this.slot, n: (n >> 1) * 8 + (g.kind === "volet" || g.kind === "fenetre" ? Gate.Broken : Gate.Open) * 2 + (n & 1), x: g.x, y: g.y, z: g.z0, to: 0 };
      this.stage!.play(ev, s, now, true);
      return hear(ev, 1, true);
    }
    this.stage!.play({ e: e as GameEvent["e"], h: this.slot, n: e === "fire" ? firedBy(me.cls, n === 1) : n, x: me.x, y: me.y, z: me.z, to: 0 }, s, now, true);
    say.act(e, e === "fire" ? firedBy(me.cls, n === 1) : me.cls);
    if (e === "pulse") {
      const n = s.map.lamps.filter((l, i) => s.light.lamps[i] && Math.hypot(l.x - me.x, l.y - me.y, (l.z - me.z - 1.5) * 0.8) < PULSE.r).length;
      this.tell(n ? `${n} lampe${n > 1 ? "s" : ""} coupée${n > 1 ? "s" : ""} pour quinze secondes.` : "Aucune lampe allumée à portée.", 2200, n ? "good" : "");
    }
    if (e === "nope") this.tell(n === 1 ? "" : n === 2 ? "Impossible en portant le butin." : "Aucun objet à imiter ici.", 1400);
    if (e === "empty") this.tell("Chargeur vide.", 900);
  }

  private onEvent(e: GameEvent, s: Scene, me: ActorPose, now: number): void {
    if (e.e === "gate" && e.h === me.slot && e.n >> 3 === this.pushed.gate && now - this.pushed.at < 1500) return;
    const mine = e.h === me.slot || e.n === me.slot;
    // Un coup reçu porte la direction du tireur ; l'image et le son, eux, sont sur moi.
    const hurt = e.e === "hit" && e.h === me.slot;
    if (hurt) {
      this.from = Math.atan2(e.y - me.y, e.x - me.x);
      // Il arrive de loin et se pose : c'est le mouvement qu'on remarque.
      if (!CALM.matches) this.wound.firstElementChild!.animate([{ scale: 1.7, opacity: 0.2 }, { scale: 0.92, opacity: 1, offset: 0.6 }, { scale: 1, opacity: 1 }], { duration: 280, easing: "ease-out" });
    }
    if (hurt) e = { ...e, x: me.x, y: me.y, z: me.z };
    this.stage!.play(e, s, now, e.h === me.slot);
    hear(e, Math.max(0, 1 - Math.hypot(e.x - me.x, e.y - me.y) / 26), e.h === me.slot);
    const name = (slot: number): string => this.view?.players[slot]?.name ?? "un adversaire";
    const thief = me.team === Team.Thief;
    switch (e.e) {
      case "hit":
        if (e.h === me.slot) (this.hurtAt = now), e.n >= 0 && this.tell(`Touché ${this.side(me.face)}.`, 1700, "hot");
        else if (e.n === me.slot) (this.hitAt = now), this.hitmark.classList.remove("ko");
        break;
      case "down":
        if (e.h === me.slot) {
          this.downBy = e.n >= 0 ? `${name(e.n)}, ${this.side(me.face)}` : "";
        }
        else if (e.n === me.slot) (this.hitAt = now), this.hitmark.classList.add("ko"), this.tell(`${name(e.h)} est assommé. +1 point.`, 1800, "good");
        else if (mine || (e.h >= 0 && s.actors[e.h]?.team === me.team)) this.tell(`${name(e.h)} est assommé.`, 1600);
        break;
      case "stolen":
        // Où cela s'est passé : les vitrines, tout le monde les connaît.
        if (e.h !== me.slot) this.sounds.push({ x: e.x, y: e.y, z: e.z + 1.2, until: now + 3500, text: "Vol ici" });
        this.tell(thief && e.h === me.slot ? `Tu as ${PRIZE[s.map.id]}, +2 points. ${soonOf(s, thief)}` : `${cap(PRIZE[s.map.id])} ${s.map.id === "rue" ? "est volé" : "est volée"} ! ${soonOf(s, thief)}`, 5200, thief ? "good" : "hot", true);
        // Cette phrase dit tout. L'objectif du haut la répéterait ; il reste sur le plan.
        (this.goalMute = now + 1000), (this.goalUntil = 0);
        break;
      case "taken":
        this.tell(e.h === me.slot ? `Tu portes ${PRIZE[s.map.id]}.` : `${cap(PRIZE[s.map.id])} repart.`, 2200, thief ? "good" : "warn");
        break;
      case "dropped":
        this.sounds.push({ x: e.x, y: e.y, z: e.z + 0.6, until: now + 3500, text: "Tombé ici" });
        this.tell(`${cap(PRIZE[s.map.id])} est au sol.`, 2200, thief ? "warn" : "good");
        break;
      case "home":
        this.tell(e.n ? `${s.map.id === "rue" ? "Il" : "Elle"} revient à sa place dans deux secondes.` : `${cap(PRIZE[s.map.id])} est de retour, vitrine ouverte.`, 2400, thief ? "warn" : "good");
        break;
      case "cut":
        this.tell(e.n ? "Courant coupé." : "Le courant est revenu.", 2600, e.n === (thief ? 1 : 0) ? "good" : "warn");
        break;
      case "ready":
        this.tell(thief ? "Forcez une sortie, celle que vous voulez." : "Les sorties peuvent céder : écoute.", 4200, thief ? "good" : "hot");
        (this.goalMute = now + 1000), (this.goalUntil = 0);
        break;
      case "opened":
        this.sounds.push({ x: e.x, y: e.y, z: e.z + 1.6, until: now + 4000, text: "Sortie ouverte" });
        this.tell(`Sortie ouverte ${s.map.exits[e.n]?.name ?? ""} !`, 4200, thief ? "good" : "hot");
        (this.goalMute = now + 1000), (this.goalUntil = 0);
        break;
      case "found": {
        const at = this.spotAt(s, e);
        this.tell(e.n ? `${cap(PRIZE[s.map.id])} est ${at?.to ?? "ici"} !` : `Rien ${at?.to ?? "ici"}.`, e.n ? 3600 : 2200, e.n ? "good" : "");
        (this.goalMute = now + 1000), (this.goalUntil = 0);
        break;
      }
      case "alert":
        if (e.n === 2) {
          this.tell(`Lumière éteinte : ${s.map.zones[s.map.switches.find((l) => Math.hypot(l.x - e.x, l.y - e.y) < 0.5)?.zone ?? 0]?.name ?? ""}.`, 2600, "hot");
          this.sounds.push({ x: e.x, y: e.y, z: e.z + 1.35, until: now + 3200, text: "Éteinte ici" });
        } else if (e.n === 3) {
          // Une fois par seconde tant que ça dure : l'avertissement reste à l'écran jusqu'au bout.
          this.tell(`On force la vitrine ${this.spotAt(s, e)?.of ?? ""} !`, 1700, "hot");
          this.sounds = this.sounds.filter((q) => q.text !== "On force ici");
          this.sounds.push({ x: e.x, y: e.y, z: e.z + 1.2, until: now + 1400, text: "On force ici" });
        }
        break;
      case "noise":
        this.sounds.push({ x: e.x, y: e.y, z: e.z + 1.1, until: now + (e.n === 5 ? 1500 : 900), text: e.n === 5 ? "Tintement" : "" });
        if (this.sounds.length > 5) this.sounds.shift();
        break;
      case "fade":
        this.tell(e.n ? `Noir autour ${this.spotAt(s, e)?.of ?? "du butin"}, douze secondes.` : `Les lampes faiblissent autour ${this.spotAt(s, e)?.of ?? "du butin"}.`, 3200, e.n ? (thief ? "good" : "hot") : "");
        break;
      case "own":
        if (e.n === OwnAct.Out) this.tell(e.h === me.slot ? "Enseigne éteinte, vingt-cinq secondes." : "L'enseigne s'est éteinte.", 2600, thief ? "good" : "hot"), this.sounds.push({ x: e.x, y: e.y, z: e.z, until: now + 3200, text: "Éteinte ici" });
        else if (e.n === OwnAct.Loose) this.tell("Le grand lustre lâche !", 2600, "hot");
        else if (e.n === OwnAct.Crash) this.sounds.push({ x: e.x, y: e.y, z: 0.8, until: now + 3200, text: "Lustre tombé" });
        break;
      case "event":
        if (e.n) this.tell(EVENT_ON[s.map.event], 3600);
        break;
      case "train":
        if (e.n === 1) this.tell(me.y > 13.4 && me.y < 17.6 ? "Une rame arrive. Quitte la voie !" : "Une rame arrive.", 2400, me.y > 13.4 && me.y < 17.6 ? "hot" : "");
        else if (e.n === 4) this.tell("Les portes se ferment.", 1500);
        break;
      case "slip":
        if (e.h === me.slot) this.tell(e.n ? "Le lustre t'est tombé dessus." : "La rame t'a projeté sur le quai.", 2200, "hot");
        break;
      case "pick":
        if (s.phase === Phase.Play && me.st !== St.Down) this.tell(`${CLASSES[e.n]!.name} au prochain retour.`, 1800);
        break;
    }
  }

  // --- Interface ----------------------------------------------------------------------------------------------

  /** `first` : une nouvelle qui compte pour tous ; rien de moindre ne la remplace avant qu'on ait pu la lire. */
  private firstUntil = 0;
  private tell(text: string, ms: number, cls = "", first = false): void {
    if (!text || (!first && performance.now() < this.firstUntil)) return;
    if (first) this.firstUntil = performance.now() + 2200;
    this.tipUntil = performance.now() + ms;
    this.tip.className = `heist-tip ${cls}`;
    rich(this.tip, text, this.keys);
    this.tip.hidden = false;
  }

  private lose(sec: number, thief: boolean, now: number): void {
    this.loss.textContent = `−${sec} s`;
    this.loss.className = `on ${thief ? "bad" : "good"}`;
    this.clock.classList.add("cut");
    this.lossUntil = now + SHOW.loss;
    say.loss(thief);
  }

  private interface(s: Scene, me: ActorPose, target: { job: number; loot: boolean; exit: number; thing: Thing | null; aimed: boolean }, now: number, dt: number): void {
    const net = this.net!;
    const clock = this.deps.client.state.room?.paused ? net.lastTick : net.serverTick(performance.now());
    const left = Math.max(0, Math.ceil((s.phaseEnd - clock) / 60));
    const thief = me.team === Team.Thief;
    const play = s.phase === Phase.Play;
    const loot = s.prizes.map((p) => `${p.at},${p.st},${p.by},${p.look}`).join(";");
    const key = `${s.round}|${s.phase}|${left}|${s.phaseEnd}|${s.lives}|${loot}|${me.bag}|${s.exit}${s.fled}${s.shut > 0}|${thief}|${me.cls}`;
    if (key !== this.hudKey) {
      if (play && left <= 10 && left > 0 && !this.hudKey.includes(`|${left}|`)) say.tick();
      if (play && this.hudKey.startsWith(`${s.round}|${Phase.Brief}`)) say.go();
      if (s.phase === Phase.Score && !this.hudKey.startsWith(`${s.round}|${Phase.Score}`) && this.hudKey) (this.view?.results[s.round]?.won === me.team ? say.win : say.lose)();
      // Une chute retire du temps à toute l'équipe : l'horloge saute, et dit de combien.
      const lost = this.playing && play ? Math.round((this.endWas - s.phaseEnd) / 60) : 0;
      if (lost > 0) this.lose(lost, thief, now);
      this.endWas = s.phaseEnd;
      if (this.hudKey && s.lives !== this.livesWas) this.livesUntil = now + SHOW.lives;
      this.livesWas = s.lives;
      this.hudKey = key;
      this.clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
      this.clock.hidden = s.phase >= Phase.Score;
      this.clock.classList.toggle("late", play && left <= 20);
      // Les retours des voleurs, quand ils sont comptés : tant qu'il en reste, on revient.
      this.pips.hidden = !s.livesMax;
      this.pips.replaceChildren(h("span", {}, thief ? "Vies" : "Vies des voleurs"), ...Array.from({ length: s.livesMax }, (_, i) => h("i", { class: i < s.lives ? "on" : "" })));
      const what = PRIZE[s.map.id];
      const held = s.prizes.find((p) => p.st === Prize.Carried);
      const fallen = s.prizes.some((p) => p.st === Prize.Ground);
      const open = s.map.exits[s.exit]?.name;
      const mate = held && !me.bag ? (this.view?.players[held.by]?.name ?? "le porteur") : "";
      // Trois temps après le vol : disparaître, forcer une sortie, passer par là. Une phrase chacun.
      const goal = me.bag
        ? open ? `Sors ${open}.` : s.shut ? `Disparais avec ${what}.` : `Force une sortie : ${waysOf(s)}.`
        : held
          ? thief
            ? open ? `Couvre ${mate}. Sortie ouverte ${open}.` : s.shut ? `Couvre ${mate}, qui porte ${what}.` : `Force une sortie pour ${mate} : ${waysOf(s)}.`
            : open ? `Arrête le porteur. Sortie ouverte ${open}.` : s.shut ? `Trouve ${what} avant qu'une sortie cède.` : `Empêche-les de forcer une sortie : ${waysOf(s)}.`
          : fallen
            ? thief ? `Ramasse ${what}.` : `Touche ${what} pour ${s.map.id === "rue" ? "le" : "la"} renvoyer.`
            : this.brief(s, thief);
      // L'objectif se dit quand il change. Ensuite, il est sur le plan.
      if (goal !== this.goalKey || (play && !this.playing)) {
        this.goalKey = goal;
        this.role.textContent = typo(goal);
        this.goalUntil = now < this.goalMute ? 0 : now + SHOW.goal;
      }
      if (play && !this.playing) this.playSince = now;
      this.playing = play;
    }
    if (this.lossUntil && now > this.lossUntil) (this.lossUntil = 0), this.loss.classList.remove("on"), this.clock.classList.remove("cut");
    const held = !this.chart.hidden;
    this.role.classList.toggle("off", !play || held || now > this.goalUntil);
    this.pips.classList.toggle("off", play && !held && now > this.livesUntil && now - this.playSince > SHOW.goal);
    if (!this.tip.hidden && performance.now() > this.tipUntil) this.tip.hidden = true;
    this.renderBody(s, me, now);
    if (play && thief && !document.hidden && !this.deps.client.state.room?.paused) this.pulse.tick(now, this.danger(s, me));
    this.cross.hidden = !me.local || s.phase !== Phase.Play || me.st === St.Down;
    const busy = me.local && play && me.st === St.Search;
    // De près, le même clic frappe au lieu de tirer : le viseur grossit et rougit, le mot change.
    this.close = me.local && play && me.st === St.Free && net.close();
    this.cross.className = `heist-cross${busy ? (this.picking(s, me) ? " busy lock" : " busy") : this.close ? " hot" : target.job >= 0 ? " on" : target.thing && target.aimed ? " aim" : ""}`;
    if (busy) this.ring(net.self.done);
    this.hitmark.style.opacity = String(Math.max(0, 1 - (now - this.hitAt) / 420));
    this.host.classList.toggle("aiming", this.capture.coming);
    this.grab.hidden = this.locked || this.capture.coming || this.slot < 0 || this.menu.isOpen || !!this.auto || s.phase > Phase.Play || this.keys.device === "manette" || !!this.deps.client.state.room?.paused;
    this.renderPrompt(s, me, target);
    this.renderBig(s, me);
    if (play && !thief) this.clues(s, me, now);
    this.renderMarks(s, me, now);
    this.renderActs(s, me, now);
    this.renderCrew(s, me);
    this.renderLeds(s, me);
    this.renderLesson(s, me, now);
    this.renderPlan(s, me);
    this.renderBoard(s, me);
    this.steps(s, me, dt);
  }

  /** La vitrine où cela vient de se passer. */
  private spotAt(s: Scene, e: { x: number; y: number }, r = 0.6): Place | undefined {
    return s.map.pool.find((l) => Math.hypot(l.x - e.x, l.y - e.y) < r);
  }
  /** Quoi, et où : une pièce tant qu'on cherche, l'enseigne de la vitrine quand on sait. */
  private brief(s: Scene, thief: boolean): string {
    const [id, home] = [s.map.id, s.prizes.filter((p) => p.st === Prize.Home)];
    const full = home.filter((p) => p.look === Case.Full).map((p) => s.map.pool[p.at]!);
    const what = PRIZE[id];
    if (full.length === 1) return `${thief ? "Vole" : "Protège"} ${what}, ${full[0]!.to}, ${full[0]!.room}.`;
    if (full.length) return thief ? `Vole ${ONE[id]} : ${listed(full.map((l) => l.to))}. ${SOLO[id][0]}.` : `Protège ${PRIZES[id]} : ${listed(full.map((l) => l.to)).replace(" ou ", " et ")}.`;
    const rooms = home.filter((p) => p.look === Case.Unknown).map((p) => s.map.pool[p.at]!).map((l) => ROOMS_OF[id][roomOf(id, l.x, l.y)]?.name ?? l.sign);
    return `Cherche ${what} : ${listed(rooms)}.`;
  }

  private goalKey = "";
  private goalUntil = 0;
  /** Jusque-là, un nouvel objectif ne s'affiche pas : une annonce vient de le dire. */
  private goalMute = 0;
  private livesWas = 0;
  private livesUntil = 0;
  private playing = false;
  private playSince = 0;

  /** Un voyant qui change sous mes yeux s'entend, d'autant plus qu'il est près. */
  private ledsWas: number[] = [];
  private ledsRound = -1;
  private ledAt = -1e9;
  private renderLeds(s: Scene, me: ActorPose): void {
    const now = [...s.prizes.map((p) => p.leds), ...s.leds];
    const was = this.ledsWas;
    this.ledsWas = now;
    if (this.ledsRound !== s.round) return void (this.ledsRound = s.round);
    now.forEach((n, i) => {
      if (n === was[i] || was.length !== now.length) return;
      const at = i < s.prizes.length ? s.map.pool[s.prizes[i]!.at]! : s.map.exits[i - s.prizes.length]!;
      if (i < s.prizes.length && s.prizes[i]!.st !== Prize.Home) return;
      const d = Math.hypot(at.x - me.x, at.y - me.y);
      say.led(n, n > was[i]!, Math.max(0, 1 - d / 20));
      if (n > was[i]!) this.ledAt = performance.now();
    });
  }

  /** Un conseil, au moment où il sert. Il se tait dès que l'écran dit autre chose. */
  private wasDown = false;
  private backAt = -1e9;
  private clueAt = -1e9;
  private renderLesson(s: Scene, me: ActorPose, now: number): void {
    const m = this.net!.self;
    const b = this.net!.local;
    if (this.wasDown && me.st !== St.Down) this.backAt = now;
    this.wasDown = me.st === St.Down;
    const quiet = !this.tip.hidden || !this.big.hidden || !this.chart.hidden || this.menu.isOpen || !!this.auto || !!this.deps.client.state.room?.paused;
    const l = this.guide.update({ s, me, lit: m.lit, age: (now - this.playSince) / 1000, coin: b?.cdToss === 0, power: b?.cdAlt === 0, back: now - this.backAt < 6000, led: now - this.ledAt < 2500, clue: now - this.clueAt < 6000 }, quiet, now);
    const key = l ? l + this.keys.device : "";
    if (this.lesson.dataset.key === key) return;
    this.lesson.dataset.key = key;
    this.lesson.hidden = !l;
    if (l) rich(this.lesson, LESSONS[l], this.keys);
  }

  /** Santé, quand elle a baissé ; et pour un voleur, les bords de l'écran : suis-je caché ? */
  private bodyKey = "";
  private renderBody(s: Scene, me: ActorPose, now: number): void {
    const m = this.net!.self;
    const on = me.local && s.phase === Phase.Play && me.st !== St.Down;
    if (!on) (this.body.hidden = true), (this.gloom.dataset.state = "");
    this.veil.style.opacity = String(Math.max(0, 0.75 - (now - this.hurtAt) / 700) + (on && m.hp < 35 ? 0.25 : 0));
    const since = now - this.hurtAt;
    const struck = me.local && s.phase === Phase.Play && since < 1800;
    this.wound.style.opacity = struck ? String(Math.min(1, 2 - since / 900)) : "0";
    if (struck) this.wound.style.rotate = `${norm(this.look.yaw - this.from).toFixed(3)}rad`;
    if (!on) return;
    const max = CLASSES[me.cls]!.hp;
    // L'éclair d'un tir ou un coup de lampe ne dure qu'un instant : l'alerte, elle, reste le temps d'être lue.
    if (now - this.hurtAt < 1600 || (this.watched(s, me) && (me.bag || m.lit >= 0.25))) this.seenAt = now;
    if (m.lit >= 0.25) this.litAt = now;
    const hidden = me.team !== Team.Thief || me.k >= 0 ? "" : now - this.seenAt < 900 ? "vu" : now - this.litAt < 700 ? "clair" : m.lit >= EDGE ? "juste" : m.lit >= DIM ? "penombre" : "ombre";
    if (this.gloom.dataset.state !== hidden) this.gloom.dataset.state = hidden;
    const text = me.k >= 0 ? `Déguisé : ${PROPS[me.k]!.name.toLowerCase()}${me.speed > 0.6 ? ", tu bouges" : ""}` : "";
    if (m.hp !== this.hpWas) (this.hpWas = m.hp), (this.hpAt = now);
    const bar = m.hp < max || now - this.hpAt < SHOW.health;
    this.body.hidden = !bar && !text;
    const key = `${m.hp}|${max}|${text}|${bar}`;
    if (key === this.bodyKey) return;
    this.bodyKey = key;
    this.body.classList.toggle("bare", !bar);
    this.body.querySelector<HTMLElement>("b i")!.style.transform = `scaleX(${Math.max(0, m.hp / max).toFixed(3)})`;
    this.body.classList.toggle("low", m.hp < max * 0.35);
    this.body.querySelector("span")!.textContent = text;
  }
  private hpWas = -1;
  private hpAt = -1e9;

  /** Un vigile que je vois est tourné vers moi, sans rien entre nous. */
  private watched(s: Scene, me: ActorPose): boolean {
    const space = this.net!.space;
    return !!space && s.actors.some((g) => g.team === Team.Guard && g.seen && g.vis > 0.5 && g.st !== St.Down && g.st !== St.Stun && Math.abs(norm(Math.atan2(me.y - g.y, me.x - g.x) - g.face)) < 0.7 && space.sees(g.x, g.y, g.z + 1.55, me.x, me.y, me.z + (me.duck ? 0.6 : 1.2)));
  }

  /** De 0 à 1 : un vigile vu, proche, et tourné vers moi. */
  private danger(s: Scene, me: ActorPose): number {
    let out = 0;
    for (const g of s.actors) {
      if (g.team !== Team.Guard || !g.seen || g.st === St.Down || Math.abs(g.z - me.z) > 3) continue;
      const d = Math.hypot(g.x - me.x, g.y - me.y);
      const facing = Math.abs(norm(Math.atan2(me.y - g.y, me.x - g.x) - g.face)) < 0.7;
      out = Math.max(out, Math.max(0, Math.min(1, (13 - d) / 10)) * (facing ? 1 : 0.4));
    }
    return out;
  }

  /** Un rideau à demi baissé, droit devant : il se passe accroupi. */
  private shutter(s: Scene, me: ActorPose): boolean {
    const [x, y] = [me.x + Math.cos(this.look.yaw) * 0.9, me.y + Math.sin(this.look.yaw) * 0.9];
    return s.map.solids.some((o) => o.look === "rideau" && o.z0 - me.z > 0.9 && o.z0 - me.z < 1.4 && Math.abs(x - o.x) < o.hw + 0.5 && Math.abs(y - o.y) < o.hd + 0.5);
  }

  /** Une échelle à portée : ce qu'il faut faire, dit en peu de mots. */
  /** Un voleur force une serrure : une vitrine, ou une sortie après le vol. */
  private picking(s: Scene, me: ActorPose): boolean {
    const close = (p: { x: number; y: number; z: number }): boolean => Math.hypot(p.x - me.x, p.y - me.y) < 1.9 && Math.abs(p.z - me.z) < 1.5;
    return me.team === Team.Thief && me.st === St.Search && (s.prizes.some((p) => p.st === Prize.Home && close(p)) || (s.fled && s.map.exits.some(close)));
  }
  private climbs(s: Scene, me: ActorPose): string {
    if (me.air && ladderAt(s.map.ladders, me)) return "Avance ou recule sur l'échelle, [jump] pour lâcher";
    // Fermée, c'est la trappe qui parle : on l'ouvre d'abord.
    const shut = (l: { x: number; y: number }): boolean => s.map.gates.some((g, i) => g.kind === "trappe" && s.gates[i] === Gate.Shut && Math.hypot(g.x - l.x, g.y - l.y) < 1);
    const l = s.map.ladders.find((q) => Math.hypot(q.x - me.x, q.y - me.y) < 1.5 && (Math.abs(q.z0 - me.z) < 0.3 || (Math.abs(q.z1 - me.z) < 0.3 && !shut(q))));
    return !l || me.k >= 0 ? "" : Math.abs(l.z0 - me.z) < 0.3 ? "Avance vers l'échelle pour monter" : "Avance dans le trou pour descendre l'échelle";
  }

  private renderPrompt(s: Scene, me: ActorPose, target: { job: number; loot: boolean; exit: number; thing: Thing | null; aimed: boolean }): void {
    let text = "";
    if (me.local && s.phase === Phase.Play && me.st === St.Free) {
      const thief = me.team === Team.Thief;
      if (target.job >= 0 && target.loot) text = `Maintiens [use] : prendre ${PRIZE[s.map.id]}`;
      else if (target.exit >= 0) text = `Maintiens [use] : forcer la sortie ${wordOf(s.map.exits[target.exit]!)}`;
      else if (target.job === Job.Breaker) text = thief ? "Maintiens [use] : couper le courant" : "Maintiens [use] : remettre le courant";
      else if (target.job >= Job.Switch) {
        const gate = target.job - Job.Switch - s.map.switches.length;
        if (gate >= 0) {
          const act = handle(s.map.gates[gate]!, s.gates[gate]!, thief);
          text = act ? (act.ticks > 20 ? `Maintiens [use] : ${act.name}` : `[use] ${act.name}`) : "";
        } else {
          const zone = s.map.switches[target.job - Job.Switch]!.zone;
          const on = s.map.lamps.some((l, i) => l.zone === zone && l.mains && s.light.lamps[i]);
          text = on ? "[use] éteindre" : "[use] allumer";
        }
      } else if (thief && !me.duck && s.map.gates.some((g, i) => g.kind === "grille" && s.gates[i] === Gate.Open && Math.abs(g.z0 - me.z) < 0.6 && Math.hypot(g.x - me.x, g.y - me.y) < 1.3 && Math.cos(Math.atan2(g.y - me.y, g.x - me.x) - this.look.yaw) > 0.4) || (!me.duck && this.shutter(s, me))) text = "Maintiens [duck] pour te baisser, et passe";
      else if (!text && this.climbs(s, me)) text = this.climbs(s, me);
      else if (target.thing && target.aimed) text = `[alt] ${PROPS[target.thing.k]!.the}`;
    }
    if (me.local && s.phase === Phase.Play && this.picking(s, me)) text = "[walk] sans bruit, plus lent";
    if (this.prompt.dataset.key !== text + this.keys.device) {
      this.prompt.dataset.key = text + this.keys.device;
      rich(this.prompt, text, this.keys);
      this.prompt.hidden = !text;
    }
  }

  /** Tant qu'on tient la touche : le plan, l'objectif, ce que sait faire ma classe, l'équipe. Tout ce que l'écran ne répète pas. */
  private readonly sheet = h("div", { class: "heist-sheet" });
  private sheetKey = "";
  private renderPlan(s: Scene, me: ActorPose): void {
    const brief = me.local && s.phase === Phase.Brief;
    const open = me.local && s.phase === Phase.Play && this.keys.on("plan");
    if (this.chart.hidden === open) {
      this.chart.hidden = !open;
      this.hud.classList.toggle("reading", open);
      if (open) this.chart.replaceChildren(this.plan.el, this.sheet);
    }
    if (brief || open) this.plan.draw(s, me, this.look.yaw);
    if (open) this.renderSheet(s, me);
  }
  private renderSheet(s: Scene, me: ActorPose): void {
    const players = [...this.view!.players].sort((a, b) => Number(b.team === me.team) - Number(a.team === me.team) || b.points - a.points);
    // De l'autre camp, un nom et des points, jamais ce qu'il fait.
    const rows = players.map((p) => ({ p, what: this.cut(p.slot) ? "absent" : p.slot === me.slot ? "" : p.team === me.team && s.actors[p.slot] ? this.stateOf(s, s.actors[p.slot]!) : "" }));
    const key = `${this.goalKey}|${me.cls}|${this.keys.device}|${this.keys.label("main")}${this.keys.label("alt")}${this.keys.label("drop")}|${s.round}|${rows.map((r) => `${r.p.name}${r.p.points}${r.p.team}${r.what}`)}`;
    if (key === this.sheetKey) return;
    this.sheetKey = key;
    const def = CLASSES[me.cls]!;
    const thief = me.team === Team.Thief;
    const act = (a: Action, text: string): HTMLElement => h("li", {}, h("kbd", {}, this.keys.label(a)), h("span", {}, text));
    this.sheet.replaceChildren(
      h("h2", { class: thief ? "thief" : "guard" }, def.name),
      h("p", { class: "line" }, def.line),
      h("p", {}, typo(this.goalKey)),
      h("ul", { class: "heist-can" }, act("main", def.club ? "Tirer ; de près, frapper." : "Tirer."), act("alt", `${def.power}.`), act("drop", def.torch ? "Lampe." : "Jeton : le bruit attire, ou presse un interrupteur de loin."), act("jump", "Sauter, grimper."), act("duck", "S'accroupir."), act("walk", "Marcher sans bruit."), act("view", "Changer de vue.")),
      h("ul", { class: "heist-team" }, ...rows.map(({ p, what }) => h("li", { class: `${p.team === Team.Guard ? "guard" : "thief"}${what === "absent" ? " away" : ""}` }, dot(p.color), h("span", {}, what ? `${p.name}, ${what}` : p.name, p.slot === me.slot ? youTag() : null), h("b", {}, String(p.points))))),
      h("p", { class: "muted" }, `${MAP_NAMES[s.map.id]}, manche ${s.round + 1} sur ${s.rounds}`),
    );
  }

  /** Grand message : choix de classe, retour. */
  private renderBig(s: Scene, me: ActorPose): void {
    const m = this.net!.self;
    let key = "";
    let nodes: (Node | string)[] = [];
    const pickOf = m.pick[me.team as 0 | 1];
    const cards = (): Node => h("div", { class: "heist-classes" }, ...classesOf(me.team).map((c, i) => h("div", { class: c.id === pickOf ? "on" : "" }, h("strong", {}, h("kbd", {}, String(i + 1)), c.name), h("span", {}, c.line), h("span", { class: "muted" }, `${this.keys.label("alt")} : ${c.power.toLowerCase()}`))));
    if (me.local && s.phase === Phase.Brief) {
      key = `brief${pickOf}${s.prizes.map((p) => p.at)}`;
      const thief = me.team === Team.Thief;
      const full = s.prizes.filter((p) => p.look === Case.Full).map((p) => s.map.pool[p.at]!);
      const what = PRIZE[s.map.id];
      const where = thief ? `${s.map.id === "rue" ? "Il" : "Elle"} est dans une des pièces hachurées.` : `${cap(listed(full.map((l) => l.to)))}, ${full[0]?.room ?? ""}.`;
      nodes = [
        h("h2", {}, `${thief ? "Trouvez" : "Protégez"} ${what}`), this.plan.el,
        h("p", {}, `${where} ${thief ? "Dans le noir, on ne te voit pas." : "Tu ne vois un voleur que dans la lumière."}`), cards(),
        h("p", { class: "muted" }, "Garde ", h("kbd", {}, this.keys.label("plan")), " pour revoir le plan."),
      ];
    } else if (me.local && me.st === St.Down && s.phase === Phase.Play) {
      const t = Math.max(1, Math.ceil(m.back / 60));
      const last = outForGood(s, me);
      const mate = last && this.star && this.star.slot !== me.slot ? this.view?.players[this.star.slot]?.name ?? "" : "";
      const others = s.actors.filter((a) => a.team === me.team && a.slot !== me.slot && a.seen && !a.gone && a.st !== St.Down).length;
      key = mate ? `suit${mate}|${others > 1}` : `bas${last ? "x" : t}|${pickOf}|${this.downBy}`;
      nodes = mate
        ? [h("p", {}, `Plus de retour cette manche. Tu suis ${mate}.${others > 1 ? ` ${this.keys.label("main")} : le suivant.` : ""}`)]
        : [h("h2", {}, this.downBy ? `Assommé par ${this.downBy}` : "Assommé"), h("p", {}, last ? "Plus de retour cette manche." : `${me.team === Team.Thief && !s.livesMax ? "Ton équipe perd du temps. " : ""}Retour dans ${t} s.`), ...(last ? [] : [cards()])];
    }
    if (this.big.dataset.key !== key) {
      this.big.dataset.key = key;
      this.big.replaceChildren(...nodes);
      this.big.hidden = !key;
      this.big.classList.toggle("low", key.startsWith("suit"));
      this.big.classList.toggle("brief", key.startsWith("brief"));
      // À la préparation, « Clique pour jouer » se range sous les classes au lieu de les couvrir.
      (key.startsWith("brief") ? this.big : this.el).append(this.grab);
    }
  }

  /** Ce que je savais de chaque passage. Un vigile remarque ce qui a changé sous ses yeux : quelqu'un est passé. */
  private readonly known: number[] = [];
  private knownRound = -1;
  private clues(s: Scene, me: ActorPose, now: number): void {
    const fresh = this.knownRound !== s.round;
    this.knownRound = s.round;
    s.map.gates.forEach((g, i) => {
      const [was, st] = [this.known[i], s.gates[i]!];
      this.known[i] = st;
      if (fresh || was === st || (st !== Gate.Open && st !== Gate.Broken)) return;
      // Celles qu'ouvre mon camp ne disent rien.
      if (s.actors.some((a) => a.team === me.team && a.seen && Math.hypot(a.x - g.x, a.y - g.y) < 2.2)) return;
      const text = { porte: "Porte ouverte", grille: "Grille déplacée", volet: st === Gate.Broken ? "Volet cassé" : "Volet ouvert", fenetre: "Vitrine cassée", trappe: "Trappe ouverte", treuil: "", entree: "Quelqu'un entre" }[g.kind];
      if (!text) return;
      this.sounds.push({ x: g.x, y: g.y, z: g.z0 + 1.2, until: now + 2600, text });
      this.clueAt = now;
    });
  }

  /** De quel côté est venu le dernier coup, vu par celui qui le reçoit. */
  private side(face: number): string {
    const a = norm(this.from - face);
    return Math.abs(a) < 0.8 ? "de face" : Math.abs(a) > 2.3 ? "dans le dos" : a > 0 ? "par la gauche" : "par la droite";
  }

  /** Le nom des équipiers, et les bruits entendus. Rien d'autre : on se repère par le lieu. */
  private renderMarks(s: Scene, me: ActorPose, now: number): void {
    this.sounds = this.sounds.filter((a) => a.until > now);
    let n = 0;
    const put = (x: number, y: number, z: number, text: string, cls: string, color?: number): void => {
      const el = this.marks[n];
      if (!el) return;
      const p = this.stage!.project(x, y, z, 78);
      if (p.off && cls === "mate") return;
      n++;
      el.hidden = false;
      const c = `heist-mark ${cls}`;
      if (el.className !== c) el.className = c;
      const tint = color === undefined ? "" : `#${color.toString(16).padStart(6, "0")}`;
      if (el.dataset.tint !== tint) (el.dataset.tint = tint), ((el.firstElementChild as HTMLElement).style.background = tint);
      if (el.lastElementChild!.textContent !== text) el.lastElementChild!.textContent = text;
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    };
    if (s.phase === Phase.Play) {
      for (const a of this.sounds) put(a.x, a.y, a.z, a.text, "noise");
      for (const a of s.actors) if (a.slot !== me.slot && a.team === me.team && a.seen && a.st !== St.Down) put(a.x, a.y, a.z + (a.k >= 0 ? PROPS[a.k]!.h : 1.8) + 0.3, (this.view?.players[a.slot]?.name ?? "") + (a.bag ? " porte le butin" : ""), "mate", this.view?.players[a.slot]?.color);
    }
    for (let i = n; i < this.marks.length; i++) this.marks[i]!.hidden = true;
  }

  /** Chaque commande se montre au départ de la manche, puis quand elle a quelque chose à dire. */
  private readonly actUntil = { main: 0, alt: 0, drop: 0 };
  private ammoWas = -1;
  /** Un adversaire à portée de matraque. */
  private close = false;
  private renderActs(s: Scene, me: ActorPose, now: number): void {
    const b = this.net!.local;
    const on = !!b && s.phase === Phase.Play && me.st !== St.Down;
    this.acts.hidden = !on;
    if (!on || !b) return;
    const def = CLASSES[b.cls]!;
    const g = def.weapon;
    // Le viseur sur un interrupteur : le jeton l'actionne de loin.
    const flick = !def.torch && !me.bag && !s.cut && !!switchAhead(s.map, this.net!.space!, b, aimOf(this.input()));
    const board = !flick && !def.torch && !me.bag && !!s.map.own?.lamps.some((i) => s.light.lamps[i]) && ownAhead(s.map, this.net!.space!, b, aimOf(this.input()));
    const { close } = this;
    const key = `${flick}|${board}|${close}|${b.cls}|${this.keys.device}|${this.keys.label("main")}|${this.keys.label("alt")}|${me.bag}|${b.lamp}|${b.k >= 0}`;
    if (key !== this.actsKey) {
      this.actsKey = key;
      const act = (a: Action, text: string, extra: Node | null = null): HTMLElement => h("span", { class: `heist-act a-${a}` }, h("kbd", {}, this.keys.label(a)), text, extra);
      this.acts.replaceChildren(
        act("main", close ? "matraque" : "tirer", close ? null : h("span", { class: "heist-shots" }, ...Array.from({ length: g.mag }, () => h("i")))),
        act("alt", b.k >= 0 ? "redevenir humain" : def.power.toLowerCase(), h("span", { class: "cool" }, h("i"))),
        ...(def.torch ? [act("drop", b.lamp ? "éteindre la lampe" : "allumer la lampe")] : [act("drop", me.bag ? "lancer le butin" : flick ? "jeton sur l'interrupteur" : board ? "éteindre l'enseigne" : "lancer un jeton", me.bag ? null : h("span", { class: "cool" }, h("i")))]),
      );
    }
    // Déguisé, la barre se vide avec le temps qui reste ; sinon elle se remplit avec la recharge.
    const bar = this.acts.querySelector<HTMLElement>(".a-alt .cool i");
    if (bar) {
      const k = b.k >= 0 ? b.dis / 600 : 1 - b.cdAlt / def.cd;
      bar.style.transform = `scaleX(${k.toFixed(3)})`;
      bar.parentElement!.parentElement!.classList.toggle("ready", b.k >= 0 || b.cdAlt === 0);
    }
    const coin = this.acts.querySelector<HTMLElement>(".a-drop .cool i");
    if (coin) (coin.style.transform = `scaleX(${(1 - b.cdToss / TOSS.cd).toFixed(3)})`), coin.parentElement!.parentElement!.classList.toggle("ready", b.cdToss === 0);
    this.acts.querySelectorAll<HTMLElement>(".heist-shots i").forEach((el, i) => el.style.setProperty("--k", b.reload > 0 ? String(Math.max(0, Math.min(1, (1 - b.reload / g.reload) * g.mag - i))) : i < b.ammo ? "1" : "0"));
    this.acts.classList.toggle("reload", b.reload > 0);
    const until = this.actUntil;
    if (close) until.main = now + SHOW.ready;
    if (b.ammo !== this.ammoWas || b.reload > 0) (this.ammoWas = b.ammo), (until.main = now + SHOW.ammo);
    if (b.cdAlt > 0 || b.k >= 0) until.alt = now + SHOW.ready;
    if (b.cdToss > 0 || flick || me.bag) until.drop = now + SHOW.ready;
    const start = now - this.playSince < SHOW.keys;
    let any = false;
    for (const a of ["main", "alt", "drop"] as const) {
      const show = this.chart.hidden && (start || now < until[a]);
      any ||= show;
      this.acts.querySelector(`.a-${a}`)?.classList.toggle("off", !show);
    }
    this.acts.classList.toggle("off", !any);
  }

  /** Un équipier assommé, qui porte le butin ou qui force une vitrine ; et tout joueur coupé. Le reste du temps, rien ; la liste entière est avec le plan. */
  private crewKey = "";
  /** Coupé du réseau : tout le monde doit pouvoir le voir, dans les deux camps. */
  private cut(slot: number): boolean {
    const p = this.view?.players[slot];
    return !!p && (p.away || this.deps.client.state.room?.players?.find((x) => x.id === p.id)?.connected === false);
  }
  private stateOf(s: Scene, a: ActorPose): string {
    if (a.away || a.gone) return "";
    if (a.st === St.Down) return "assommé";
    if (a.bag) return "porte le butin";
    if (a.team !== Team.Thief || a.st !== St.Search) return "";
    return this.spotAt(s, a, 1.6) ? "force une vitrine" : s.fled && s.map.exits.some((e) => Math.hypot(e.x - a.x, e.y - a.y) < 1.7) ? "force une sortie" : "";
  }
  private renderCrew(s: Scene, me: ActorPose): void {
    const rows = s.phase === Phase.Play && this.chart.hidden ? s.actors.filter((a) => a.slot !== me.slot && !a.gone).flatMap((a) => { const what = this.cut(a.slot) ? "absent" : a.team === me.team ? this.stateOf(s, a) : ""; return what ? [{ a, what }] : []; }) : [];
    const key = rows.map((r) => `${r.a.slot}${r.what}`).join("|");
    if (key === this.crewKey) return;
    this.crewKey = key;
    this.crew.replaceChildren(...rows.map(({ a, what }) => h("li", {}, dot(this.view!.players[a.slot]!.color), h("span", {}, `${this.view!.players[a.slot]!.name} ${what}`))));
  }

  /** Entre deux manches, et à la fin. */
  private renderBoard(s: Scene, me: ActorPose): void {
    const v = this.view!;
    const open = s.phase >= Phase.Score;
    this.board.hidden = !open;
    this.hud.classList.toggle("quiet", open);
    if (!open) return;
    const key = `${s.round}|${s.phase}|${v.results.length}|${!!v.ended}`;
    if (key === this.boardKey) return;
    this.boardKey = key;
    if (v.ended) this.capture.drop();
    const r = v.results[s.round];
    const list = [...v.players].sort((a, b) => b.points - a.points);
    const title = v.ended ? (list[1]?.points === list[0]!.points ? "Égalité aux points" : `${list[0]!.name} gagne`) : !r ? "" : r.won === 0 ? "Les voleurs gagnent" : "Les vigiles gagnent";
    const why = r ? [`${cap(PRIZE[r.map])} est ${r.map === "rue" ? "sorti" : "sortie"}.`, `${cap(PRIZE[r.map])} n'est pas ${r.map === "rue" ? "sorti" : "sortie"} à temps.`, "Plus un voleur debout.", "L'autre camp est parti."][r.how]! : "";
    const won = (team: number): number => v.results.filter((x) => x.won === team).length;
    this.board.replaceChildren(
      h(
        "div",
        { class: `heist-card${v.ended ? " end" : ""}` },
        h("h1", {}, title),
        h("p", {}, v.ended ? `${won(0)} manche${won(0) > 1 ? "s" : ""} aux voleurs, ${won(1)} aux vigiles.` : why),
        h("ol", { class: "heist-rank" }, ...list.map((p) => h("li", {}, dot(p.color), h("strong", {}, p.name, p.slot === me.slot ? youTag() : null, this.cut(p.slot) ? h("small", {}, "absent") : null), h("b", {}, `${p.points} point${p.points > 1 ? "s" : ""}`), v.ended ? h("span", {}, v.ended.titles[p.slot] ?? "") : null))),
        v.ended
          ? this.deps.isHost()
            ? h("div", { class: "row" },
                h("button", { class: "btn primary", attrs: { "data-back": true }, on: { click: () => this.deps.client.act({ t: "room.end" }) } }, "Retour à la salle"))
            : h("p", { class: "muted" }, "L'hôte peut relancer une partie depuis la salle.")
          : h("p", { class: "muted" }, s.round + 1 < s.rounds ? "Les rôles tournent, la suite arrive." : "Résultats de la partie…"),
      ),
    );
    this.board.classList.toggle("podium", !!v.ended);
  }

  /** Les pas : les miens, et ceux qu'on a le droit d'entendre. */
  private steps(s: Scene, me: ActorPose, dt: number): void {
    for (const a of s.actors) {
      if (!a.seen || a.air || a.speed < 1.2 || a.st === St.Slide || a.st === St.Down) continue;
      const d = a.slot === me.slot ? 0 : Math.hypot(a.x - me.x, a.y - me.y);
      if (d > 14) continue;
      this.strides[a.slot]! += (a.speed * dt) / 1000;
      if (this.strides[a.slot]! < (a.speed > 4.5 ? 1.62 : a.speed > 3 ? 1.22 : 0.77)) continue;
      this.strides[a.slot] = 0;
      say.step(a.speed > 3, (1 - d / 14) ** 2 * (a.slot === me.slot ? 0.8 : 1.3));
    }
  }

  // --- Menu -------------------------------------------------------------------------------------------------------

  rules(): Node[] {
    return [h("dl", { class: "rules" }, ...heistRules((a) => this.keys.label(a)).flatMap(([k, d]) => [h("dt", {}, k), h("dd", {}, d)]))];
  }

  leaving(): string {
    if (this.view?.ended || this.slot < 0) return "";
    // Une connexion perdue n'est pas un départ : seuls comptent ceux qui ont quitté.
    return (this.latest?.actors.filter((p) => !p.gone).length ?? 0) <= 2 ? "À deux, la partie s'arrête là." : "Les autres continuent sans toi.";
  }

  // --- Divers ---------------------------------------------------------------------------------------------------------

  /** Prise pour les parcours de test et le showcase (?debug). */
  private expose(): void {
    Object.assign(window, {
      __heist: {
        slot: () => this.slot,
        scene: () => this.latest,
        local: () => this.net?.local ?? null,
        net: () => this.net,
        rows: (slot: number) => this.net?.received(slot) ?? [],
        nav: () => loadMap(this.latest!.map.id, this.latest!.map.small).nav,
        corrections: () => this.net?.corrections.slice() ?? [],
        view: () => this.view,
        stage: () => this.stage,
        look: this.look,
        aim: () => this.aim,
        auto: (f: ((s: Scene, me: ActorPose, net: HeistClient) => Input) | null) => (this.auto = f),
        hold: (v: boolean) => (this.held = v),
        press: (a: Action, down: boolean) => this.keys.press(a, down),
        turn: (yaw: number, pitch: number) => this.turnBy(yaw, pitch),
      },
    });
  }

  update(_s: ClientState): void {}

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    clearInterval(this.timer);
    // Le menu de la page sert encore ; le nôtre, non.
    if (!this.deps.menu) this.menu.close();
    this.capture.destroy();
    ambience(null);
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
    window.removeEventListener("blur", this.release);
    document.removeEventListener("focusin", this.release);
    window.removeEventListener("beforeunload", this.onLeave);
    window.removeEventListener("mousedown", this.onMouse);
    window.removeEventListener("mouseup", this.onMouse);
    window.removeEventListener("mousemove", this.onMove);
    for (const u of this.unsub) u();
    this.stage?.destroy();
    this.stage = null;
    this.net = null;
    if (location.search.includes("debug")) delete (window as unknown as { __heist?: unknown }).__heist;
  }
}
