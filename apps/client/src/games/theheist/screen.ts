import "./theheist.css";
import {
  CLASSES, Gate, HeistClient, Job, Key, PROPS, PULSE, Phase, Prize, St, TICK_MS, TOSS, Team, classesOf, handle, loadMap, rayThing, toTurn,
  type ActorPose, type GameEvent, type HeistView, type Input, type Scene, type Thing,
} from "@tripot/shared/theheist";
import type { ClientState } from "../../net/client.js";
import { segmented, modal } from "../../ui/kit.js";
import { clear, dot, h, typo } from "../../ui/dom.js";
import { FAST, qualityPref } from "../common/prefs.js";
import { BRIGHT, brightness } from "./light/eye.js";
import type { GameScreen, GameScreenDeps } from "../registry.js";
import { Controls, type Action } from "./keys.js";
import { Pulse, hear, say } from "./sounds.js";
import { fineMatter } from "./matters.js";
import type { Look, Stage } from "./stage.js";

/*
 * L'écran de TheHeist : regard à la souris, gestes à pas fixe, interface. Peu de texte : on se repère par le lieu,
 * la lumière et le son. L'objectif tient en une phrase, la sortie ouverte s'annonce par son nom.
 */

const SPEED = "tripot.theheist.souris";
/** En dessous du seuil où l'on se fait voir, mais assez de lumière pour que le lieu paraisse clair : l'écran le dit autrement que « l'ombre ». */
const DIM = 0.09;
/** Juste avant d'être vu (0,25) : on prévient tant qu'il est temps de reculer. */
const EDGE = 0.17;
const MAP_NAMES = { rue: "Rue marchande", casino: "Casino", metro: "Station de métro" } as const;
const EVENT_ON = { averse: "Averse : les pas ne s'entendent plus.", jackpot: "Jackpot : le vacarme couvre les pas.", rame: "" } as const;
/** Ce qu'on vole, par lieu. */
const PRIZE = { rue: "le collier", casino: "la caisse de jetons", metro: "la mallette" } as const;
const norm = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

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

export class TheHeistScreen implements GameScreen {
  readonly el: HTMLElement;
  private readonly host = h("div", { class: "heist-stage" });
  private readonly veil = h("div", { class: "heist-veil" });
  private readonly clock = h("strong");
  private readonly pips = h("div", { class: "heist-pips" });
  private readonly role = h("div", { class: "heist-role" });
  private readonly body = h("div", { class: "heist-body" }, h("small", {}, "Santé"), h("b", {}, h("i")), h("span"));
  private readonly wound = h("div", { class: "heist-from" }, h("i"));
  private readonly hitmark = h("div", { class: "heist-hit" });
  private readonly crew = h("ul", { class: "heist-crew" });
  private readonly tip = h("p", { class: "heist-tip", attrs: { role: "status", hidden: true } });
  private readonly acts = h("div", { class: "heist-acts" });
  private readonly cross = h("div", { class: "heist-cross" }, h("i"));
  private readonly prompt = h("div", { class: "heist-prompt", attrs: { hidden: true } });
  private readonly big = h("div", { class: "heist-big", attrs: { hidden: true } });
  private readonly grab = h("button", { class: "heist-grab btn", attrs: { hidden: true } }, "Clique pour jouer");
  private readonly board = h("div", { class: "heist-board", attrs: { hidden: true } });
  private readonly marks = Array.from({ length: 10 }, () => h("div", { class: "heist-mark", attrs: { hidden: true } }, h("i"), h("span")));
  private readonly hud: HTMLElement;

  private readonly keys = new Controls();
  private readonly look: Look = { yaw: 0, pitch: -0.12 };
  private sens = Math.max(0.2, Math.min(3, Number(localStorage.getItem(SPEED) ?? 1) || 1));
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
  private closeMenu: (() => void) | null = null;
  private quitting = false;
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
  /** Classe demandée au clavier, envoyée au prochain tick. */
  private pick = 0;

  readonly tools: HTMLElement[] = [
    h("button", { class: "bar-btn", attrs: { title: "Échap" }, on: { click: () => this.openMenu() } }, "Commandes"),
    h("button", { class: "bar-btn", on: { click: () => this.confirmQuit() } }, "Quitter"),
  ];

  constructor(private readonly deps: GameScreenDeps) {
    this.hud = h("div", { class: "heist-hud" }, h("div", { class: "heist-top" }, this.clock, this.pips), this.role, this.crew, this.body, ...this.marks, this.cross, this.wound, this.hitmark, this.prompt, this.tip, this.acts, this.big);
    this.el = h("section", { class: "heist" }, this.host, this.veil, this.hud, this.grab, this.board);
    this.unsub.push(
      deps.client.onGame((v) => this.onView(v as HeistView)),
      deps.client.onBinary((data) => this.net?.onSnapshot(data, performance.now())),
    );
    this.keys.onPad = (name) => deps.toast(`Manette reconnue : ${name}.`);
    this.keys.onMenu = () => (this.closeMenu ? this.closeMenu() : this.openMenu());
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
    window.addEventListener("blur", this.release);
    window.addEventListener("mousedown", this.onMouse);
    window.addEventListener("mouseup", this.onMouse);
    window.addEventListener("mousemove", this.onMove);
    document.addEventListener("pointerlockchange", this.onLock);
    this.el.addEventListener("contextmenu", this.noMenu);
    this.host.addEventListener("wheel", this.onWheel, { passive: false });
    this.grab.addEventListener("click", () => this.lock());
    const g = deps.client.state.game;
    if (g) this.onView(g.view as HeistView);
  }

  // --- Vue JSON ------------------------------------------------------------------------------------------

  private onView(v: HeistView): void {
    const first = !this.view;
    this.view = v;
    if (first) {
      this.slot = v.players.find((p) => p.id === this.deps.client.state.playerId)?.slot ?? -1;
      this.net = new HeistClient(this.slot);
      void this.open();
    }
    this.renderCrew();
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
    this.timer = window.setInterval(this.tick, 4);
    if (location.search.includes("debug")) this.expose();
  }

  // --- Entrées --------------------------------------------------------------------------------------------

  private get locked(): boolean {
    return document.pointerLockElement === this.host;
  }
  private lock(): void {
    if (this.closeMenu || this.view?.ended || this.slot < 0) return;
    void Promise.resolve(this.host.requestPointerLock()).catch(() => {});
  }
  private readonly onLock = (): void => {
    if (!this.locked) this.release();
  };
  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement) return;
    const down = e.type === "keydown";
    this.stage?.wake();
    this.keys.learn(e);
    if (e.code === "Escape") {
      if (down && !e.repeat) this.closeMenu ? this.closeMenu() : this.openMenu();
      return;
    }
    if (down && !e.repeat && (e.code === "Digit1" || e.code === "Digit2")) this.pick = e.code === "Digit1" ? Key.One : Key.Two;
    const a = this.keys.actionOf(e.code);
    if (!a || e.ctrlKey || e.metaKey) return;
    // Fenêtre ouverte : le clavier est à elle. On ne retient que les touches relâchées.
    if (down && document.querySelector(".veil")) return;
    e.preventDefault();
    this.keys.press(a, down);
  };
  private readonly onMouse = (e: MouseEvent): void => {
    const down = e.type === "mousedown";
    // Le premier clic donne la souris au jeu ; il ne tire pas.
    if (down && !this.locked) {
      if (e.target instanceof Node && this.host.contains(e.target)) this.lock();
      return;
    }
    const a = this.keys.actionOf(`Mouse${e.button}`);
    if (a) this.keys.press(a, down);
  };
  private readonly onMove = (e: MouseEvent): void => {
    this.stage?.wake();
    if (!this.locked) return;
    // Un saut énorme vient du navigateur, pas de la main.
    if (Math.abs(e.movementX) > 400 || Math.abs(e.movementY) > 400) return;
    this.turnBy(-e.movementX * 0.0023 * this.sens, -e.movementY * 0.0021 * this.sens);
  };
  private turnBy(yaw: number, pitch: number): void {
    this.look.yaw = norm(this.look.yaw + yaw);
    this.look.pitch = Math.max(-1.15, Math.min(0.85, this.look.pitch + pitch));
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
    this.keys.settle();
    return { b, dir: moving ? Math.round((dir / (2 * Math.PI)) * 256) & 255 : 0, yaw: toTurn(this.aim.yaw), pitch: toTurn(this.aim.pitch) };
  }

  private readonly tick = (): void => {
    const now = performance.now();
    const dt = Math.min(250, now - this.lastTick);
    this.lastTick = now;
    const net = this.net;
    if (!net || this.deps.client.state.room?.paused || this.view?.ended) return;
    this.acc += dt;
    while (this.acc >= TICK_MS) {
      this.acc -= TICK_MS;
      if (this.slot < 0) continue;
      const me = this.latest?.actors[this.slot];
      const input = this.auto && me && this.latest ? this.auto(this.latest, me, net) : this.readInput();
      this.deps.client.sendBinary(net.tickInput(input, now));
    }
  };

  // --- Image ------------------------------------------------------------------------------------------------

  private readonly frame = (now: number): void => {
    if (this.destroyed) return;
    this.raf = requestAnimationFrame(this.frame);
    if (FAST && now - this.last < 200) return;
    const dt = Math.min(250, now - this.last);
    this.last = now;
    const paused = !!this.deps.client.state.room?.paused;
    if (paused && this.tipUntil) this.tipUntil += dt;
    const pad = this.keys.pad();
    if (!this.closeMenu && (pad.look.x || pad.look.y)) this.turnBy((-pad.look.x * dt) / 1000, (pad.look.y * dt) / -1000);
    const { net, stage } = this;
    if (!net || !stage) return;
    const s = net.scene(performance.now(), Math.min(1, this.acc / TICK_MS));
    if (!s) return;
    this.latest = s;
    const me = s.actors[this.watching(s)]!;
    if (s.round !== this.round) this.newRound(s, me);
    if (this.auto && !this.held) this.look.yaw += norm(me.face - this.look.yaw) * Math.min(1, dt / 220);
    const target = this.slot >= 0 && s.phase <= Phase.Play ? net.target(this.input()) : { job: -1, thing: null, aimed: false };
    const over = s.phase >= Phase.Score && this.view?.results[s.round] ? { won: this.view.results[s.round]!.won } : null;
    const still = paused || !!this.view?.ended;
    if (!stage.idle(still, now)) {
      stage.frame(s, now, Math.min(250, now - this.painted), this.look, me.slot, target.thing, over, net.serverTick(performance.now()));
      this.painted = now;
      if (me.local) this.aim = stage.aim(me, this.look, this.hit);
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

  /** Premier obstacle sous le viseur : décor, objets, gens. */
  private readonly hit = (ox: number, oy: number, oz: number, ux: number, uy: number, uz: number, far: number): number => {
    const s = this.latest!;
    let d = this.net!.space!.ray(ox, oy, oz, ox + ux * far, oy + uy * far, oz + uz * far, false);
    const see = (t: Thing): void => void (d = Math.min(d, rayThing(t, ox, oy, oz, ux, uy, uz, 0.02)));
    for (const t of s.things) see(t);
    for (const a of s.actors) {
      if (!a.seen || a.local) continue;
      if (a.k >= 0) see({ k: a.k, x: a.x, y: a.y, z: a.z, dir: a.pdir });
      else {
        const along = (a.x - ox) * ux + (a.y - oy) * uy;
        if (along > 0 && Math.hypot(ox + ux * along - a.x, oy + uy * along - a.y) < 0.4 && oz + uz * along > a.z && oz + uz * along < a.z + 1.85) d = Math.min(d, along);
      }
    }
    return d;
  };

  private newRound(s: Scene, me: ActorPose): void {
    this.round = s.round;
    this.look.yaw = me.face;
    this.look.pitch = -0.12;
    this.sounds = [];
    this.hudKey = this.actsKey = "";
    this.renderCrew();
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
    this.stage!.play({ e: e as GameEvent["e"], h: this.slot, n: e === "fire" ? me.cls : n, x: me.x, y: me.y, z: me.z, to: 0 }, s, now, true);
    say.act(e, me.cls);
    if (e === "pulse") {
      const n = s.map.lamps.filter((l, i) => s.light.lamps[i] && Math.hypot(l.x - me.x, l.y - me.y, (l.z - me.z - 1.5) * 0.8) < PULSE.r).length;
      this.tell(n ? `${n} lampe${n > 1 ? "s" : ""} coupée${n > 1 ? "s" : ""} pour quinze secondes.` : "Aucune lampe allumée à portée.", 2200, n ? "good" : "");
    }
    if (e === "nope") this.tell(n === 1 ? "" : n === 2 ? "Impossible en portant la cible." : "Aucun objet à imiter ici.", 1400);
    if (e === "empty") this.tell("Chargeur vide.", 900);
  }

  private onEvent(e: GameEvent, s: Scene, me: ActorPose, now: number): void {
    if (e.e === "gate" && e.h === me.slot && e.n >> 3 === this.pushed.gate && now - this.pushed.at < 1500) return;
    const mine = e.h === me.slot || e.n === me.slot;
    // Un coup reçu porte la direction du tireur ; l'image et le son, eux, sont sur moi.
    const hurt = e.e === "hit" && e.h === me.slot;
    if (hurt) this.from = Math.atan2(e.y - me.y, e.x - me.x);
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
        else if (e.n === me.slot) (this.hitAt = now), this.hitmark.classList.add("ko"), this.tell(`${name(e.h)} est assommé.${this.view?.players[e.h]?.patrol ? "" : " +1 point."}`, 1800, "good");
        else if (mine || (e.h >= 0 && s.actors[e.h]?.team === me.team)) this.tell(`${name(e.h)} est assommé.`, 1600);
        break;
      case "stolen":
        // Où cela s'est passé : la place de la cible, tout le monde la connaît.
        if (e.h !== me.slot) this.sounds.push({ x: s.map.target.x, y: s.map.target.y, z: s.map.target.z + 1.2, until: now + 3500, text: "Vol ici" });
        this.tell(thief && e.h === me.slot ? `Tu as ${PRIZE[s.map.id]}, +2 points. Sortie ouverte ${s.map.exits[e.n]?.name ?? ""}.` : `${cap(PRIZE[s.map.id])} ${s.map.id === "rue" ? "est volé" : "est volée"} ! Sortie ouverte ${s.map.exits[e.n]?.name ?? ""}.`, 5200, thief ? "good" : "hot");
        break;
      case "taken":
        this.tell(e.h === me.slot ? `Tu portes ${PRIZE[s.map.id]}.` : `${cap(PRIZE[s.map.id])} repart.`, 2200, thief ? "good" : "warn");
        break;
      case "dropped":
        this.sounds.push({ x: s.prize.x, y: s.prize.y, z: s.prize.z + 0.6, until: now + 3500, text: "Tombé ici" });
        this.tell(`${cap(PRIZE[s.map.id])} est au sol.`, 2200, thief ? "warn" : "good");
        break;
      case "home":
        this.tell(e.n ? `${s.map.id === "rue" ? "Il" : "Elle"} revient à sa place dans deux secondes.` : `${cap(PRIZE[s.map.id])} est de retour à sa place.`, 2400, thief ? "warn" : "good");
        break;
      case "cut":
        this.tell(e.n ? "Courant coupé." : "Le courant est revenu.", 2600, e.n === (thief ? 1 : 0) ? "good" : "warn");
        break;
      case "wide":
        this.tell(`L'autre sortie s'ouvre aussi, ${s.map.exits[e.n]?.name ?? ""}.`, 4200, thief ? "good" : "hot");
        break;
      case "alert":
        if (!thief) this.tell("Un garde a vu quelqu'un.", 2200, "good"), this.sounds.push({ x: e.x, y: e.y, z: e.z + 1.1, until: now + 3200, text: "Vu ici" });
        break;
      case "noise":
        this.sounds.push({ x: e.x, y: e.y, z: e.z + 1.1, until: now + (e.n === 5 ? 1500 : 900), text: e.n === 5 ? "Tintement" : "" });
        if (this.sounds.length > 5) this.sounds.shift();
        break;
      case "fade":
        this.tell(e.n ? "Noir autour de la cible, douze secondes." : "Les lampes faiblissent autour de la cible.", 3200, e.n ? (thief ? "good" : "hot") : "");
        break;
      case "event":
        if (e.n) this.tell(EVENT_ON[s.map.event], 3600);
        break;
      case "train":
        if (e.n === 1) this.tell(me.y > 13.4 && me.y < 17.6 ? "Une rame arrive. Quitte la voie !" : "Une rame arrive.", 2400, me.y > 13.4 && me.y < 17.6 ? "hot" : "");
        else if (e.n === 4) this.tell("Les portes se ferment.", 1500);
        break;
      case "slip":
        if (e.h === me.slot) this.tell("La rame t'a projeté sur le quai.", 2200, "hot");
        break;
      case "pick":
        if (s.phase === Phase.Play && me.st !== St.Down) this.tell(`${CLASSES[e.n]!.name} au prochain retour.`, 1800);
        break;
    }
  }

  // --- Interface ----------------------------------------------------------------------------------------------

  private tell(text: string, ms: number, cls = ""): void {
    if (!text) return;
    this.tipUntil = performance.now() + ms;
    this.tip.className = `heist-tip ${cls}`;
    rich(this.tip, text, this.keys);
    this.tip.hidden = false;
  }

  private interface(s: Scene, me: ActorPose, target: { job: number; thing: Thing | null; aimed: boolean }, now: number, dt: number): void {
    const net = this.net!;
    const clock = this.deps.client.state.room?.paused ? net.lastTick : net.serverTick(performance.now());
    const left = Math.max(0, Math.ceil((s.phaseEnd - clock) / 60));
    const thief = me.team === Team.Thief;
    const play = s.phase === Phase.Play;
    const p = s.prize;
    const key = `${s.round}|${s.phase}|${left}|${s.lives}|${p.st}|${p.by}|${s.exit}${s.wide}|${thief}|${me.cls}`;
    if (key !== this.hudKey) {
      if (play && left <= 10 && left > 0 && !this.hudKey.includes(`|${left}|`)) say.tick();
      if (play && this.hudKey.startsWith(`${s.round}|${Phase.Brief}`)) say.go();
      if (s.phase === Phase.Score && !this.hudKey.startsWith(`${s.round}|${Phase.Score}`) && this.hudKey) (this.view?.results[s.round]?.won === me.team ? say.win : say.lose)();
      this.hudKey = key;
      this.clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
      this.clock.hidden = s.phase >= Phase.Score;
      this.clock.classList.toggle("late", play && left <= 20);
      // Les retours des voleurs : tant qu'il en reste, on revient.
      this.pips.replaceChildren(h("span", {}, thief ? "Vies" : "Vies des voleurs"), ...Array.from({ length: s.livesMax }, (_, i) => h("i", { class: i < s.lives ? "on" : "" })));
      const what = PRIZE[s.map.id];
      const [one, two] = s.map.exits.map((e) => e.name) as [string, string];
      const lead = one.slice(0, one.lastIndexOf(", ") + 2);
      const exit = s.exit < 0 ? "" : s.wide ? `${one} ou ${lead.length > 2 && two.startsWith(lead) ? two.slice(lead.length) : two}` : s.map.exits[s.exit]!.name;
      const goal =
        p.st === Prize.Home
          ? `${thief ? "Vole" : "Protège"} ${what}, ${s.map.where}.`
          : p.st === Prize.Ground
            ? thief ? `Ramasse ${what}, puis sors ${exit}.` : `Touche ${what} pour ${s.map.id === "rue" ? "le" : "la"} renvoyer.`
            : thief ? (me.bag ? `Sors ${exit}.` : `Couvre ${this.view?.players[p.by]?.name ?? "le porteur"}, qui porte ${what}. Sortie ${exit}.`) : `Arrête le porteur. Sortie ${exit}.`;
      this.role.replaceChildren(h("strong", { class: thief ? "thief" : "guard" }, CLASSES[me.cls]?.name ?? ""), h("span", {}, goal), h("span", { class: "muted" }, `${MAP_NAMES[s.map.id]}, manche ${s.round + 1} sur ${s.rounds}`));
    }
    if (!this.tip.hidden && performance.now() > this.tipUntil) this.tip.hidden = true;
    this.renderBody(s, me, now);
    if (play && thief && !document.hidden && !this.deps.client.state.room?.paused) this.pulse.tick(now, this.danger(s, me));
    this.cross.hidden = !me.local || s.phase !== Phase.Play || me.st === St.Down;
    this.cross.className = `heist-cross${target.job >= 0 ? " on" : ""}`;
    this.hitmark.style.opacity = String(Math.max(0, 1 - (now - this.hitAt) / 420));
    this.grab.hidden = this.locked || this.slot < 0 || !!this.closeMenu || !!this.auto || s.phase > Phase.Play || this.keys.device === "manette" || !!this.deps.client.state.room?.paused;
    this.renderPrompt(s, me, target);
    this.renderBig(s, me);
    if (play && !thief) this.clues(s, me, now);
    this.renderMarks(s, me, now);
    this.renderActs(s, me);
    this.renderBoard(s, me);
    this.steps(s, me, dt);
  }

  /** Santé, et pour un voleur : suis-je dans la lumière ? */
  private bodyKey = "";
  private renderBody(s: Scene, me: ActorPose, now: number): void {
    const m = this.net!.self;
    const on = me.local && s.phase <= Phase.Play && me.st !== St.Down;
    this.body.hidden = !on;
    this.veil.style.opacity = String(Math.max(0, 0.75 - (now - this.hurtAt) / 700) + (on && m.hp < 35 ? 0.25 : 0));
    const since = now - this.hurtAt;
    this.wound.style.opacity = on && since < 2400 ? String(Math.min(1, 3 - since / 800)) : "0";
    if (on && since < 2400) this.wound.style.rotate = `${norm(this.look.yaw - this.from).toFixed(3)}rad`;
    if (!on) return;
    const max = CLASSES[me.cls]!.hp;
    // L'éclair d'un tir ou un coup de lampe ne dure qu'un instant : l'alerte, elle, reste le temps d'être lue.
    if (now - this.hurtAt < 1600 || (this.watched(s, me) && (me.bag || m.lit >= 0.25))) this.seenAt = now;
    if (m.lit >= 0.25) this.litAt = now;
    const lit = me.team === Team.Thief && me.k < 0 ? (now - this.seenAt < 900 ? "On te voit" : me.bag ? (now - this.litAt < 700 ? "En pleine lumière, et la cible luit" : "Dans l'ombre, mais la cible luit") : now - this.litAt < 700 ? "Dans la lumière" : m.lit >= EDGE ? "Caché de justesse" : m.lit >= DIM ? "Pénombre, encore caché" : "Dans l'ombre") : me.k >= 0 ? `Déguisé : ${PROPS[me.k]!.name.toLowerCase()}${me.speed > 0.6 ? ", tu bouges" : ""}` : "";
    const key = `${m.hp}|${max}|${lit}`;
    if (key === this.bodyKey) return;
    this.bodyKey = key;
    const [bar, text] = [this.body.querySelector<HTMLElement>("b i")!, this.body.querySelector("span")!];
    bar.style.transform = `scaleX(${Math.max(0, m.hp / max).toFixed(3)})`;
    this.body.classList.toggle("low", m.hp < max * 0.35);
    text.textContent = lit;
    text.className = lit === "Dans l'ombre" || lit === "Pénombre, encore caché" || (me.k >= 0 && me.speed <= 0.6) ? "dark" : lit === "On te voit" ? "hot" : "lit";
  }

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

  private renderPrompt(s: Scene, me: ActorPose, target: { job: number; thing: Thing | null; aimed: boolean }): void {
    let text = "";
    if (me.local && s.phase === Phase.Play && me.st === St.Free) {
      const thief = me.team === Team.Thief;
      if (target.job === Job.Target) text = `Maintiens [use] : prendre ${PRIZE[s.map.id]}`;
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
      else if (target.thing && target.aimed) text = `[alt] ${PROPS[target.thing.k]!.the}`;
    }
    if (this.prompt.dataset.key !== text + this.keys.device) {
      this.prompt.dataset.key = text + this.keys.device;
      rich(this.prompt, text, this.keys);
      this.prompt.hidden = !text;
    }
  }

  /** Grand message : choix de classe, tâche en cours, retour. */
  private renderBig(s: Scene, me: ActorPose): void {
    const m = this.net!.self;
    let key = "";
    let nodes: (Node | string)[] = [];
    const pickOf = m.pick[me.team as 0 | 1];
    const cards = (): Node => h("div", { class: "heist-classes" }, ...classesOf(me.team).map((c, i) => h("div", { class: c.id === pickOf ? "on" : "" }, h("strong", {}, h("kbd", {}, String(i + 1)), c.name), h("span", {}, c.line), h("span", { class: "muted" }, c.power))));
    if (me.local && s.phase === Phase.Brief) {
      key = `brief${pickOf}`;
      nodes = [h("h2", {}, me.team === Team.Thief ? `Volez ${PRIZE[s.map.id]}` : `Protégez ${PRIZE[s.map.id]}`), h("p", {}, `${cap(s.map.where)}. ${me.team === Team.Thief ? "Prends-la, puis sors. Dans le noir, on ne te voit pas." : "Tu ne vois un voleur que dans la lumière."}`.replace("Prends-la", s.map.id === "rue" ? "Prends-le" : "Prends-la")), cards()];
    } else if (me.local && me.st === St.Down && s.phase === Phase.Play) {
      const t = Math.max(1, Math.ceil(m.back / 60));
      const last = me.team === Team.Thief && s.lives <= 0;
      key = `bas${last ? "x" : t}|${pickOf}|${this.downBy}`;
      nodes = [h("h2", {}, this.downBy ? `Assommé par ${this.downBy}` : "Assommé"), h("p", {}, last ? "Plus de retour cette manche." : `Retour dans ${t} s.`), ...(last ? [] : [cards()])];
    } else if (me.local && me.st === St.Search) {
      key = "tache";
      nodes = [h("div", { class: "heist-work" }, h("i"))];
    }
    if (this.big.dataset.key !== key) {
      this.big.dataset.key = key;
      this.big.replaceChildren(...nodes);
      this.big.hidden = !key;
      this.big.classList.toggle("low", key === "tache");
    }
    if (key === "tache") this.big.querySelector<HTMLElement>("i")!.style.transform = `scaleX(${m.done.toFixed(3)})`;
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
      const text = { porte: "Porte ouverte", grille: "Grille déplacée", volet: st === Gate.Broken ? "Volet cassé" : "Volet ouvert", fenetre: "Vitrine cassée" }[g.kind];
      this.sounds.push({ x: g.x, y: g.y, z: g.z0 + 1.2, until: now + 2600, text });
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
      for (const a of s.actors) if (a.slot !== me.slot && a.team === me.team && a.seen && a.st !== St.Down) put(a.x, a.y, a.z + (a.k >= 0 ? PROPS[a.k]!.h : 1.8) + 0.3, (this.view?.players[a.slot]?.name ?? "") + (a.bag ? " porte la cible" : ""), "mate", this.view?.players[a.slot]?.color);
    }
    for (let i = n; i < this.marks.length; i++) this.marks[i]!.hidden = true;
  }

  private renderActs(s: Scene, me: ActorPose): void {
    const b = this.net!.local;
    const on = !!b && s.phase === Phase.Play && me.st !== St.Down;
    this.acts.hidden = !on;
    if (!on || !b) return;
    const def = CLASSES[b.cls]!;
    const g = def.weapon;
    const key = `${b.cls}|${this.keys.device}|${this.keys.label("main")}|${this.keys.label("alt")}|${me.bag}|${b.lamp}|${b.k >= 0}`;
    if (key !== this.actsKey) {
      this.actsKey = key;
      const act = (a: Action, text: string, extra: Node | null = null): HTMLElement => h("span", { class: `heist-act a-${a}` }, h("kbd", {}, this.keys.label(a)), text, extra);
      this.acts.replaceChildren(
        act("main", g.melee ? "matraque" : "tirer", g.melee ? null : h("span", { class: "heist-shots" }, ...Array.from({ length: g.mag }, () => h("i")))),
        act("alt", b.k >= 0 ? "redevenir humain" : def.power.toLowerCase(), h("span", { class: "cool" }, h("i"))),
        ...(def.torch ? [act("drop", b.lamp ? "éteindre la lampe" : "allumer la lampe")] : [act("drop", me.bag ? "lancer la cible" : "lancer un jeton", me.bag ? null : h("span", { class: "cool" }, h("i")))]),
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
  }

  private renderCrew(): void {
    const v = this.view;
    if (!v) return;
    const row = (p: HeistView["players"][number]): HTMLElement => h("li", { class: `${p.team === Team.Guard ? "guard" : ""}${p.away ? " away" : ""}` }, dot(p.color), h("span", {}, p.away ? `${p.name}, absent` : p.name), h("b", {}, String(p.points)));
    this.crew.replaceChildren(...v.players.filter((p) => !p.patrol).sort((a, b) => a.team - b.team || b.points - a.points).map(row));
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
    if (this.locked && v.ended) document.exitPointerLock();
    const r = v.results[s.round];
    const list = v.players.filter((p) => !p.patrol).sort((a, b) => b.points - a.points);
    const solo = v.players.filter((p) => !p.bot).length === 1;
    const title = v.ended ? (solo ? "Partie finie" : list[1]?.points === list[0]!.points ? "Égalité" : `${list[0]!.name} gagne`) : !r ? "" : r.won === 0 ? "Les voleurs gagnent" : "Les vigiles gagnent";
    const why = r ? [`${cap(PRIZE[r.map])} est ${r.map === "rue" ? "sorti" : "sortie"}.`, `${cap(PRIZE[r.map])} n'est pas ${r.map === "rue" ? "sorti" : "sortie"} à temps.`, "Plus un voleur debout."][r.how]! : "";
    const won = (team: number): number => v.results.filter((x) => x.won === team).length;
    this.board.replaceChildren(
      h(
        "div",
        { class: `heist-card${v.ended ? " end" : ""}` },
        h("h1", {}, title),
        h("p", {}, v.ended ? `${won(0)} manche${won(0) > 1 ? "s" : ""} aux voleurs, ${won(1)} aux vigiles.` : why),
        h("ol", { class: "heist-rank" }, ...list.map((p) => h("li", { class: p.slot === me.slot ? "me" : "" }, dot(p.color), h("strong", {}, p.name), h("b", {}, String(p.points)), v.ended ? h("span", {}, v.ended.titles[p.slot] ?? "") : null))),
        v.ended
          ? this.deps.isHost()
            ? h("div", { class: "row" },
                h("button", { class: "btn primary", attrs: { "data-again": true }, on: { click: () => (this.deps.client.act({ t: "room.end" }), this.deps.client.act({ t: "room.start" })) } }, "Rejouer"),
                h("button", { class: "btn", attrs: { "data-back": true }, on: { click: () => this.deps.client.act({ t: "room.end" }) } }, "Retour à la salle"))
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

  private openMenu(): void {
    if (this.closeMenu || this.view?.ended) return;
    this.release();
    if (this.locked) document.exitPointerLock();
    const solo = (this.view?.players.filter((p) => !p.bot).length ?? 0) === 1;
    // Seul, ouvrir le menu met la partie en pause. À plusieurs, elle continue.
    if (solo && !this.deps.client.state.room?.paused) this.deps.client.act({ t: "room.pause", paused: true });
    const speed = h("input", { attrs: { type: "range", min: 0.2, max: 3, step: 0.1, "aria-label": "Vitesse de la souris" } });
    speed.value = String(this.sens);
    speed.addEventListener("input", () => {
      this.sens = Number(speed.value);
      localStorage.setItem(SPEED, speed.value);
    });
    const bright = h("input", { attrs: { type: "range", min: BRIGHT.min, max: BRIGHT.max, step: BRIGHT.step, "aria-label": "Luminosité" } });
    bright.value = String(brightness.get());
    bright.addEventListener("input", () => brightness.set(Number(bright.value)));
    const info = h("p", { class: "muted small" });
    const quality = (): void => void (info.textContent = `Qualité 3D${qualityPref.get() === "auto" ? " : s'adapte à la machine" : ""}. En ce moment : ${this.stage?.qualityName ?? "haute"}.`);
    quality();
    const close = modal(this.el, "wide", [
      h("h2", {}, "Commandes"),
      h("ul", { class: "heist-how" },
        h("li", {}, "Voleurs : prenez la cible, puis sortez-la par la seule issue ouverte. L'ombre vous cache."),
        h("li", {}, "Vigiles : tenez jusqu'au bout. Vous ne voyez un voleur que s'il est éclairé, ou tout près."),
        h("li", {}, "Lampes, interrupteurs et disjoncteur servent aux deux camps. Une balle casse une lampe."),
        h("li", {}, "En courant, on enjambe tables et comptoirs ; [jump] grimpe un rebord de deux mètres. Une porte s'ouvre en la poussant : sans bruit en marchant.".replace(/[[\]]/g, "").replace("jump", "Espace")),
        h("li", {}, "Voleurs : les grilles basses mènent ailleurs. Un jeton lancé attire l'oreille. Vigiles : une porte ouverte, une grille déplacée, quelqu'un est passé."),
        h("li", {}, "Ombre : un coup dans le dos assomme. Costaud : un coup à moins de trois mètres aussi."),
        h("li", {}, "Points : 1 par adversaire assommé ou cible renvoyée, 2 pour la voler, 3 pour la sortir, 2 à tout le camp qui gagne la manche."),
        h("li", {}, "[1] et [2] : changer de classe, tout de suite pendant la préparation, sinon au prochain retour.".replace(/[[\]]/g, "")),
        h("li", {}, "N règle le son sans arrêter la partie, M le coupe."),
      ),
      this.keys.editor(() => (this.actsKey = ""), (why) => this.deps.toast(why)),
      h("label", { class: "heist-speed" }, "Vitesse de la souris", speed),
      h("label", { class: "heist-speed" }, "Luminosité", bright),
      h("p", { class: "muted small" }, "Elle éclaircit le lieu. Un joueur caché reste caché."),
      h("div", { class: "row wrap" }, segmented(["auto", "haute", "moyenne", "basse"] as const, qualityPref.get(), (q) => (qualityPref.set(q), this.stage?.applyQuality(), quality()))),
      info,
      h("div", { class: "row wrap" }, h("span", { class: "muted small" }, "Matières"), segmented(["nouvelles", "avant"] as const, fineMatter.get() ? "nouvelles" : "avant", (q) => (fineMatter.set(q === "nouvelles"), this.stage?.applyMatter()))),
      h("div", { class: "row end" }, h("button", { class: "btn primary", on: { click: () => (close(), this.lock()) } }, "Reprendre")),
    ], () => {
      this.closeMenu = null;
      if (solo && this.deps.client.state.room?.paused) this.deps.client.act({ t: "room.pause", paused: false });
    });
    this.closeMenu = close;
    // Le bouton principal prend le focus en bas : on rouvre la fenêtre par le haut.
    this.el.querySelector(".modal-card")?.scrollTo(0, 0);
  }

  private confirmQuit(): void {
    if (this.quitting) return;
    this.quitting = true;
    const alone = (this.view?.players.filter((p) => !p.bot).length ?? 0) === 1;
    const close = modal(this.el, "", [
      h("h2", {}, "Quitter la partie ?"),
      h("p", {}, this.view?.ended || this.slot < 0 ? "Tu retournes à l'accueil." : alone ? "La partie s'arrête là." : "Un robot prend ta place, les autres continuent."),
      h("div", { class: "row end" }, h("button", { class: "btn", on: { click: () => close() } }, "Rester"), h("button", { class: "btn danger", on: { click: () => this.deps.client.act({ t: "room.leave" }) } }, "Quitter")),
    ], () => (this.quitting = false));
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
    this.closeMenu?.();
    if (this.locked) document.exitPointerLock();
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
    window.removeEventListener("blur", this.release);
    window.removeEventListener("mousedown", this.onMouse);
    window.removeEventListener("mouseup", this.onMouse);
    window.removeEventListener("mousemove", this.onMove);
    document.removeEventListener("pointerlockchange", this.onLock);
    for (const u of this.unsub) u();
    this.stage?.destroy();
    this.stage = null;
    this.net = null;
    if (location.search.includes("debug")) delete (window as unknown as { __heist?: unknown }).__heist;
  }
}
