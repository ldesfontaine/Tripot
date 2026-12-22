import "./theheist.css";
import {
  CAUGHT_TICKS, DECOY_CD, HeistClient, Key, PROPS, Phase, SCAN_CD, SEARCH_TICKS, SHOTS, SHOT_TICKS, SMOKE_CD, St, TICK_MS, Team, loadMap, before, rayThing, toTurn, worth,
  type ActorPose, type GameEvent, type HeistView, type Input, type Scene, type Spot, type Thing,
} from "@tripot/shared/theheist";
import type { ClientState } from "../../net/client.js";
import { segmented, modal } from "../../ui/kit.js";
import { clear, dot, h, typo } from "../../ui/dom.js";
import { FAST, qualityPref } from "../common/prefs.js";
import type { GameScreen, GameScreenDeps } from "../registry.js";
import { Controls, type Action } from "./keys.js";
import { Pulse, hear, say } from "./sounds.js";
import type { Look, Stage } from "./stage.js";

/*
 * L'écran de TheHeist : regard à la souris, gestes à pas fixe, interface. Les règles se découvrent en
 * jouant : une phrase à la fois, au moment où elle sert, et plus jamais ensuite.
 */

const SEEN = "tripot.theheist.appris";
const SPEED = "tripot.theheist.souris";
const MAP_NAMES = { rue: "Rue marchande", casino: "Casino", metro: "Station de métro" } as const;
const EVENT_ON = { averse: "Averse : on voit moins loin, et les pas ne s'entendent plus.", jackpot: "Jackpot : tout vibre, on ne distingue plus ce qui bouge.", rame: "" } as const;
/** Un point sur deux est un comptoir-caisse : même ordre que les modèles. */
const lootName = (i: number): string => (i % 2 ? "caisse" : "vitrine");
/** Au Casse, tout se livre au même endroit : le fourgon dans la rue, une porte de service ailleurs. */
const place = (s: Scene): string => (s.map.id === "rue" ? "fourgon" : "sortie");
const toPlace = (s: Scene): string => (s.map.id === "rue" ? "au fourgon" : "à la sortie");
const norm = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

const read = <T>(key: string, fallback: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
};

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
  private readonly crew = h("ul", { class: "heist-crew" });
  private readonly tip = h("p", { class: "heist-tip", attrs: { role: "status", hidden: true } });
  private readonly acts = h("div", { class: "heist-acts" });
  private readonly cross = h("div", { class: "heist-cross" }, h("i"));
  private readonly prompt = h("div", { class: "heist-prompt", attrs: { hidden: true } });
  private readonly big = h("div", { class: "heist-big", attrs: { hidden: true } });
  private readonly grab = h("button", { class: "heist-grab btn", attrs: { hidden: true } }, "Clique pour jouer");
  private readonly board = h("div", { class: "heist-board", attrs: { hidden: true } });
  private readonly marks = Array.from({ length: 14 }, () => h("div", { class: "heist-mark", attrs: { hidden: true } }, h("i"), h("span")));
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

  private readonly learned = new Set(read<string[]>(SEEN, []));
  private readonly shown: Record<string, { at: number; n: number }> = {};
  private tipKey = "";
  private tipUntil = 0;
  /** Temps de jeu hors pauses : les conseils ne s'usent pas pendant qu'on attend. */
  private played = 0;
  private lastAdvice = { key: "", at: -1e9 };
  private hudKey = "";
  private actsKey = "";
  private round = -1;
  private caughtBy = "";
  private backAt = 0;
  private alarms: { x: number; y: number; z: number; until: number; text: string; cls: string }[] = [];
  private readonly pulse = new Pulse();
  private readonly strides: number[] = new Array(10).fill(0);
  private boardKey = "";
  private endsAt = { round: -1, phase: -1, tick: 0 };

  readonly tools: HTMLElement[] = [
    h("button", { class: "bar-btn", attrs: { title: "Échap" }, on: { click: () => this.openMenu() } }, "Commandes"),
    h("button", { class: "bar-btn", on: { click: () => this.confirmQuit() } }, "Quitter"),
  ];

  constructor(private readonly deps: GameScreenDeps) {
    this.hud = h("div", { class: "heist-hud" }, h("div", { class: "heist-top" }, this.clock, this.pips), this.role, this.crew, ...this.marks, this.cross, this.prompt, this.tip, this.acts, this.big);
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
    if (!paused) this.played += dt;
    else if (this.tipUntil) this.tipUntil += dt;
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
    const target = this.slot >= 0 && s.phase <= Phase.Play ? net.target(this.input()) : { loot: -1, thing: null };
    const over = s.phase >= Phase.Score && this.view?.results[s.round] ? { won: this.view.results[s.round]!.won } : null;
    const still = paused || !!this.view?.ended;
    stage.guide = s.phase === Phase.Play && me.team === Team.Thief && me.st !== St.Caught && (me.bag || (s.casse && me.k >= 0)) ? (s.casse ? s.map.exits.slice(0, 1) : s.map.exits) : this.firstLoot(s, me);
    if (!stage.idle(still, now)) {
      stage.frame(s, now, Math.min(250, now - this.painted), this.look, me.slot, target.thing, over, net.serverTick(performance.now()));
      this.painted = now;
      if (me.local) this.aim = stage.aim(me, this.look, this.hit);
    }
    for (const e of net.mine.splice(0)) this.onMine(e.e, e.n, s, me, now);
    for (const e of net.takeEvents(performance.now())) this.onEvent(e, s, me, now);
    this.interface(s, me, target, now, dt);
  };

  /** Tant qu'on n'a jamais sorti de sac, le chemin au sol mène aussi à une vitrine. */
  private firstLoot(s: Scene, me: ActorPose): Spot[] | null {
    if (s.phase > Phase.Play || me.team !== Team.Thief || me.st !== St.Free || this.learned.has("issue")) return null;
    const near = s.map.loots.filter((_, i) => s.loots[i]).sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y));
    return near.length && Math.hypot(near[0]!.x - me.x, near[0]!.y - me.y) > 2 ? near.slice(0, 3).map(before) : null;
  }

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
    this.alarms = [];
    this.backAt = 0;
    this.hudKey = this.actsKey = "";
    this.renderCrew();
  }

  // --- Événements ----------------------------------------------------------------------------------------------

  /** Mes gestes : son et image tout de suite, sans attendre le serveur. */
  private onMine(e: string, n: number, s: Scene, me: ActorPose, now: number): void {
    this.stage!.play({ e: e as GameEvent["e"], h: this.slot, n, x: me.x, y: me.y, z: me.z, to: 0 }, s, now, true);
    const f = (say as unknown as Record<string, ((n: number) => void) | undefined>)[e];
    f?.(n);
    const taught: Record<string, string> = { swap: "objet", slide: "glisse", smoke: "fumee", decoy: "leurre", scan: "scanner", shot: "tir", search: "vitrine", reveal: "humain" };
    if (taught[e]) this.learn(taught[e]!);
    if (e === "empty") this.tell("vide", "Scanner vide : il se recharge.", 1600);
  }

  private onEvent(e: GameEvent, s: Scene, me: ActorPose, now: number): void {
    const mine = e.h === me.slot || (e.e === "unmask" && e.n === me.slot);
    this.stage!.play(e, s, now, mine);
    hear(e, Math.max(0, 1 - Math.hypot(e.x - me.x, e.y - me.y) / 24), mine);
    const name = (slot: number): string => this.view?.players[slot]?.name ?? "Quelqu'un";
    const thief = me.team === Team.Thief;
    const mark = (text: string, ms: number, cls = ""): void => {
      this.alarms.push({ x: e.x, y: e.y, z: e.z + 1.2, until: now + ms, text, cls });
      if (this.alarms.length > 5) this.alarms.shift();
    };
    switch (e.e) {
      case "beam":
        // Chaque tir répond, là où il est tombé.
        if (e.h === me.slot && e.n !== 1) {
          const far = Math.hypot(e.x - me.x, e.y - me.y) > 9.6;
          this.alarms.push({ x: e.x, y: e.y, z: e.z, until: now + (e.n ? 3000 : 1300), text: e.n ? "un vrai" : far ? "trop loin" : "raté", cls: e.n ? "warn plain" : "plain" });
        }
        break;
      case "unmask":
        if (e.h === me.slot) this.tell("demasque", "Démasqué ! Cours : dans quatre secondes, tu pourras te cacher de nouveau.", 3600, "hot");
        else if (e.n === me.slot) this.tell("trouve", "C'était un voleur. Rattrape-le et attrape-le avec [use].", 3000, "good");
        else mark("démasqué", 2600, "hot");
        break;
      case "wrong":
        if (e.h === me.slot) this.tell("tort", e.n ? "C'était un leurre. Six secondes offertes aux voleurs, un point perdu." : "Un vrai objet. Six secondes offertes aux voleurs, un point perdu.", 3400, "warn");
        break;
      case "caught":
        if (e.h === me.slot) (this.caughtBy = name(e.n)), (this.backAt = now + (CAUGHT_TICKS / 60) * 1000);
        else if (e.n === me.slot) this.tell("prise", `${name(e.h)} est pris. Neuf secondes de moins pour les voleurs.`, 2600, "good");
        break;
      case "loot":
        if (!thief) mark(`${lootName(e.n)} vidée`, 9000, "hot");
        else if (e.h === me.slot) this.learn("vitrine"), s.casse && this.tell("sac", `Sac plein : dix de butin à porter ${toPlace(s)}.`, 3200, "good");
        break;
      case "refill":
        if (thief) mark("butin repris", 3000, "warn");
        break;
      case "deliver":
        if (e.h === me.slot) this.learn("issue");
        if (!thief) mark("butin sorti", 3600, "hot");
        break;
      case "scanned":
        this.tell("scanne", "Un vigile a scanné tout près de toi.", 2200, "warn");
        break;
      case "ping":
        if (e.h === me.slot) {
          const n = e.n & 15;
          const way = ((e.n >> 4) - 1) * (Math.PI / 4);
          const side = Math.round(norm(way - this.look.yaw) / (Math.PI / 2));
          this.tell("scan", n ? `${n} voleur${n > 1 ? "s" : ""} à moins de neuf mètres, ${side === 0 ? "devant toi" : side === 1 ? "à gauche" : side === -1 ? "à droite" : "derrière toi"}.` : "Personne à moins de neuf mètres.", 3200, n ? "good" : "");
          if (n) this.alarms.push({ x: e.x + Math.cos(way) * 5, y: e.y + Math.sin(way) * 5, z: e.z + 0.9, until: now + 3200, text: "par là", cls: "scan" });
        }
        break;
      case "noise":
        mark(e.n === 2 ? "vitrine forcée" : "", e.n === 2 ? 1300 : 900, "noise");
        if (!thief && !this.learned.has("bruit")) this.tell("bruit", "Un cercle : tu entends des pas, ou une vitrine qu'on force.", 3600), this.learn("bruit");
        break;
      case "event":
        if (e.n) this.tell("evenement", EVENT_ON[s.map.event], 4200);
        break;
      case "train":
        if (e.n === 1) this.tell("rame", me.y > 13.4 && me.y < 17.6 ? "Une rame arrive. Quitte la voie !" : "Une rame arrive.", 2600, me.y > 13.4 && me.y < 17.6 ? "hot" : "");
        else if (e.n === 3) this.tell("rame2", "À quai : on peut la traverser.", 2600);
        else if (e.n === 4) this.tell("rame3", "Les portes se ferment.", 1500, "warn");
        break;
      case "slip":
        if (e.h === me.slot) this.tell("choc", "La rame t'a projeté sur le quai.", 2200, "hot");
        break;
      case "goal":
        if (s.casse) this.tell("objectif", "Objectif atteint ! Vingt secondes pour un dernier voyage.", 4200, "good");
        break;
    }
  }

  // --- Interface ----------------------------------------------------------------------------------------------

  private learn(what: string): void {
    if (this.learned.has(what)) return;
    this.learned.add(what);
    localStorage.setItem(SEEN, JSON.stringify([...this.learned]));
  }

  private tell(key: string, text: string, ms: number, cls = ""): void {
    this.tipUntil = ms ? performance.now() + ms : 0;
    if (this.tipKey === key && ms === 0) return;
    this.tipKey = key;
    this.tip.className = `heist-tip ${cls}`;
    rich(this.tip, text, this.keys);
    this.tip.hidden = !text;
  }

  private interface(s: Scene, me: ActorPose, target: { loot: number; thing: Thing | null }, now: number, dt: number): void {
    const net = this.net!;
    const clock = this.deps.client.state.room?.paused ? net.lastTick : net.serverTick(performance.now());
    const left = Math.max(0, Math.ceil((s.phaseEnd - clock) / 60));
    const thief = me.team === Team.Thief;
    const play = s.phase === Phase.Play;
    const key = `${s.round}|${s.phase}|${left}|${s.taken}|${s.goal}|${thief}`;
    if (key !== this.hudKey) {
      if (play && left <= 10 && left > 0 && !this.hudKey.includes(`|${left}|`)) say.tick();
      if (s.phase === Phase.Play && this.hudKey.startsWith(`${s.round}|${Phase.Brief}`)) say.go();
      if (s.phase === Phase.Score && !this.hudKey.startsWith(`${s.round}|${Phase.Score}`) && this.hudKey) (this.view?.results[s.round]?.won === me.team ? say.win : say.lose)();
      this.hudKey = key;
      this.clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
      this.clock.classList.toggle("late", play && left <= 20);
      if (s.casse) this.pips.replaceChildren(h("span", {}, `${s.taken} sur ${s.goal}`), h("b", {}, h("i", {})));
      else this.pips.replaceChildren(...Array.from({ length: s.goal }, (_, i) => h("i", { class: i < s.taken ? "on" : "" })));
      const bar = this.pips.querySelector<HTMLElement>("b i");
      if (bar) bar.style.transform = `scaleX(${Math.min(1, s.taken / s.goal)})`;
      this.role.replaceChildren(
        h("strong", { class: thief ? "thief" : "guard" }, thief ? "Voleur" : "Vigile"),
        h("span", {}, s.casse ? `Rapportez du butin ${toPlace(s)}.` : thief ? `Sortez ${s.goal} sacs avant la fin.` : `Empêchez-les de sortir ${s.goal} sacs.`),
        h("span", { class: "muted" }, `${MAP_NAMES[s.map.id]}, manche ${s.round + 1} sur ${s.rounds}`),
      );
    }
    // Une prise ou une erreur déplace la fin de la manche : on montre de combien.
    const shift = Math.round((s.phaseEnd - this.endsAt.tick) / 60);
    if (play && this.endsAt.round === s.round && this.endsAt.phase === s.phase && Math.abs(shift) >= 2) {
      const bonus = h("em", { class: `heist-shift ${(shift > 0) === thief ? "good" : "bad"}` }, `${shift > 0 ? "+" : "−"}${Math.abs(shift)} s`);
      this.clock.parentElement!.append(bonus);
      setTimeout(() => bonus.remove(), 1900);
    }
    this.endsAt = { round: s.round, phase: s.phase, tick: s.phaseEnd };
    const threat = this.threat(s, me);
    this.veil.style.opacity = String(threat.chased ? 0.5 + Math.sin(now * 0.012) * 0.14 : threat.near * 0.3);
    if (play && !document.hidden && !this.deps.client.state.room?.paused) this.pulse.tick(now, threat.chased ? 1 : threat.near);
    this.cross.hidden = !me.local || s.phase > Phase.Play || (s.phase === Phase.Brief && !thief) || me.st === St.Caught;
    this.cross.className = `heist-cross${target.thing || target.loot >= 0 ? " on" : net.prey ? " hot" : ""}`;
    this.grab.hidden = this.locked || this.slot < 0 || !!this.closeMenu || !!this.auto || s.phase > Phase.Play || this.keys.device === "manette" || !!this.deps.client.state.room?.paused;
    this.renderPrompt(s, me, target);
    this.renderBig(s, me, left, now);
    this.renderMarks(s, me, threat, now);
    this.renderActs(s, me);
    this.renderBoard(s, me);
    this.steps(s, me, dt);
    if (!this.deps.client.state.room?.paused) this.advise(s, me, target, threat);
  }

  /** Vigile proche ou lancé à ma poursuite. */
  private threat(s: Scene, me: ActorPose): { near: number; chased: boolean; guard: ActorPose | null; d: number } {
    if (me.team !== Team.Thief || s.phase !== Phase.Play || me.st === St.Caught) return { near: 0, chased: false, guard: null, d: 99 };
    let d = 99;
    let guard: ActorPose | null = null;
    for (const a of s.actors) {
      if (a.team !== Team.Guard || !a.seen || Math.abs(a.z - me.z) > 3) continue;
      const k = Math.hypot(a.x - me.x, a.y - me.y);
      if (k < d) (d = k), (guard = a);
    }
    const facing = guard && Math.abs(norm(Math.atan2(me.y - guard.y, me.x - guard.x) - guard.face)) < 0.9;
    return { near: Math.max(0, Math.min(1, (11 - d) / 9)) * (facing ? 1 : 0.55), chased: me.k < 0 && !!facing && d < 9 && guard!.speed > 2, guard, d };
  }

  private renderPrompt(s: Scene, me: ActorPose, target: { loot: number; thing: Thing | null }): void {
    let text = "";
    if (me.local && s.phase <= Phase.Play && me.st !== St.Caught) {
      if (me.st === St.Search) text = "";
      else if (target.loot >= 0) text = s.phase === Phase.Brief ? `La ${lootName(target.loot)} s'ouvre à l'entrée des vigiles` : `[use] garder : vider la ${lootName(target.loot)}`;
      else if (target.thing && !s.casse && target.thing.k === me.k) text = "";
      else if (target.thing) text = s.casse ? `[use] prendre ${PROPS[target.thing.k]!.the} : +${worth(target.thing.k)}` : `[use] devenir ${PROPS[target.thing.k]!.the}`;
      else if (me.team === Team.Thief && me.k < 0 && s.map.loots.some((l, i) => !s.loots[i] && Math.hypot(l.x - me.x, l.y - me.y) < 1.4 && Math.abs(l.z - me.z) < 1)) text = "Déjà vidée";
      else if (this.net!.prey) text = "[use] attraper";
    }
    if (this.prompt.dataset.key !== text + this.keys.device) {
      this.prompt.dataset.key = text + this.keys.device;
      rich(this.prompt, text, this.keys);
      this.prompt.hidden = !text;
    }
  }

  /** Grand message : briefing, fouille, prise. */
  private renderBig(s: Scene, me: ActorPose, left: number, now: number): void {
    let key = "";
    let nodes: (Node | string)[] = [];
    if (this.slot >= 0 && s.phase === Phase.Brief) {
      key = `brief${left}${me.team}`;
      nodes = me.team === Team.Guard ? [h("h2", {}, "Retiens le décor"), h("p", {}, `Ce qui aura bougé est peut-être un voleur. Entrée dans ${left} s.`)] : [h("p", {}, `Les vigiles entrent dans ${left} s.`)];
    } else if (me.st === St.Caught && me.local) {
      const t = Math.max(1, Math.ceil((this.backAt - now) / 1000));
      key = `pris${t}${this.caughtBy}`;
      nodes = [h("h2", {}, `Pris par ${this.caughtBy || "un vigile"}`), h("p", {}, `Tu reviens par une autre entrée dans ${t} s.`)];
    } else if (me.st === St.Search && me.local) {
      key = "fouille";
      nodes = [h("div", { class: "heist-work" }, h("i"))];
    }
    if (this.big.dataset.key !== key) {
      this.big.dataset.key = key;
      this.big.replaceChildren(...nodes);
      this.big.hidden = !key;
      this.big.classList.toggle("low", key === "fouille" || (key.startsWith("brief") && me.team === Team.Thief));
    }
    if (key === "fouille") this.big.querySelector<HTMLElement>("i")!.style.transform = `scaleX(${Math.min(1, this.net!.work / SEARCH_TICKS).toFixed(3)})`;
  }

  /** Repères : vitrines et issues pour un voleur, alarmes pour un vigile. */
  private renderMarks(s: Scene, me: ActorPose, threat: { guard: ActorPose | null; d: number }, now: number): void {
    const list: { x: number; y: number; z: number; text: string; cls: string; color?: number }[] = [];
    this.alarms = this.alarms.filter((a) => a.until > now);
    if (s.phase === Phase.Play || (s.phase === Phase.Brief && me.team === Team.Thief)) {
      for (const a of this.alarms) list.push(a);
      if (me.team === Team.Thief && me.st !== St.Caught) {
        const exits = s.casse ? s.map.exits.slice(0, 1) : s.map.exits;
        if (me.bag || (s.casse && me.k >= 0)) for (const e of exits) list.push({ ...e, z: e.z + 1.3, text: s.casse ? place(s) : "issue", cls: "exit" });
        else {
          const full = s.map.loots.map((l, i) => ({ l, i, d: Math.hypot(l.x - me.x, l.y - me.y) + Math.abs(l.z - me.z) * 3 })).filter((x) => s.loots[x.i]).sort((a, b) => a.d - b.d);
          for (const f of full) if (f.d > 2.4) list.push({ x: f.l.x, y: f.l.y, z: f.l.z + 1.4, text: lootName(f.i), cls: "loot" });
        }
      }
      // Un vigile proche, hors du champ de vision : on le sent venir.
      if (threat.guard && threat.d < 9 && me.st !== St.Caught) {
        const g = threat.guard;
        if (this.stage!.project(g.x, g.y, g.z + 1.2).off) list.push({ x: g.x, y: g.y, z: g.z + 1.2, text: "vigile", cls: "hot" });
      }
      for (const a of s.actors) if (a.slot !== me.slot && a.team === me.team && a.seen && a.st !== St.Caught) list.push({ x: a.x, y: a.y, z: a.z + (a.k >= 0 ? PROPS[a.k]!.h : 1.8) + 0.3, text: this.view?.players[a.slot]?.name ?? "", cls: "mate", color: this.view?.players[a.slot]?.color });
    }
    // La vitrine la plus proche, et deux autres au plus si on les a sous les yeux, sans se recouvrir.
    let loots = 0;
    const taken: { x: number; y: number }[] = [];
    const kept = list.filter((x) => {
      const p = this.stage!.project(x.x, x.y, x.z, 78);
      // Deux équipiers l'un sur l'autre : le plus proche garde son nom.
      if (x.cls === "mate" && taken.some((o) => Math.abs(o.x - p.x) < 62 && Math.abs(o.y - p.y) < 24)) return false;
      if (x.cls === "loot") {
        if (loots && (loots > 2 || p.off || taken.some((o) => Math.abs(o.x - p.x) < 124 && Math.abs(o.y - p.y) < 34))) return false;
        loots++;
      }
      taken.push(p);
      return true;
    });
    this.marks.forEach((el, i) => {
      const x = kept[i];
      if (!x) return void (el.hidden = true);
      const p = this.stage!.project(x.x, x.y, x.z, 78);
      // Les coins du haut sont au rôle et aux scores.
      if (p.y < 176 && (p.x < 270 || p.x > this.host.clientWidth - 230)) p.y = 176;
      // Les équipiers hors champ ne chargent pas les bords de l'écran.
      el.hidden = x.cls === "mate" && p.off;
      const text = x.cls === "mate" || x.cls === "noise" || x.cls === "scan" || x.cls.includes("plain") ? x.text : `${x.text} ${Math.round(Math.hypot(x.x - me.x, x.y - me.y))} m${x.z - me.z > 3.2 ? ", à l'étage" : x.z - me.z < -1.6 ? ", en bas" : ""}`;
      const cls = `heist-mark ${x.cls}`;
      if (el.className !== cls) el.className = cls;
      const tint = x.color === undefined ? "" : `#${x.color.toString(16).padStart(6, "0")}`;
      if (el.dataset.tint !== tint) (el.dataset.tint = tint), ((el.firstElementChild as HTMLElement).style.background = tint);
      if (el.lastElementChild!.textContent !== text) el.lastElementChild!.textContent = text;
      el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px)`;
    });
  }

  private renderActs(s: Scene, me: ActorPose): void {
    const b = this.net!.local;
    const on = !!b && s.phase <= Phase.Play && !(s.phase === Phase.Brief && me.team === Team.Guard) && me.st !== St.Caught;
    this.acts.hidden = !on;
    if (!on || !b) return;
    const thief = me.team === Team.Thief;
    const key = `${thief}|${me.k}|${this.keys.device}|${this.keys.label("main")}|${this.learned.size}|${s.casse}`;
    if (key !== this.actsKey) {
      this.actsKey = key;
      const act = (a: Action, text: string, cool = false): HTMLElement => h("span", { class: `heist-act a-${a}` }, h("kbd", {}, this.keys.label(a)), text, cool ? h("span", { class: "cool" }, h("i")) : null);
      this.acts.replaceChildren(
        ...(thief
          ? [me.k >= 0 ? act(s.casse ? "use" : "drop", s.casse ? "poser l'objet" : "redevenir humain") : act("duck", "glisser"), act("main", "fumigène", true), act("alt", "leurre", true)]
          : [act("main", "tirer"), h("span", { class: "heist-shots" }, ...Array.from({ length: SHOTS }, () => h("i"))), act("alt", "scanner", true)]),
      );
    }
    const cool = (a: Action, left: number, full: number): void => {
      const bar = this.acts.querySelector<HTMLElement>(`.a-${a} .cool i`);
      if (!bar) return;
      bar.style.transform = `scaleX(${(1 - left / full).toFixed(3)})`;
      bar.parentElement!.parentElement!.classList.toggle("ready", left === 0);
    };
    if (thief) cool("main", b.cdMain, SMOKE_CD), cool("alt", b.cdAlt, DECOY_CD);
    else {
      cool("alt", b.cdAlt, SCAN_CD);
      this.acts.querySelectorAll<HTMLElement>(".heist-shots i").forEach((el, i) => el.style.setProperty("--k", String(Math.max(0, Math.min(1, b.charge / SHOT_TICKS - i)))));
    }
  }

  private renderCrew(): void {
    const v = this.view;
    if (!v) return;
    const row = (p: HeistView["players"][number]): HTMLElement => h("li", { class: p.team === Team.Guard ? "guard" : "" }, dot(p.color), h("span", {}, p.name), h("b", {}, String(p.points)), p.away ? h("em", {}, "absent") : null);
    this.crew.replaceChildren(...[...v.players].filter((p) => !p.bot || v.mode === "chasse").sort((a, b) => a.team - b.team || b.points - a.points).map(row));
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
    const people = [...v.players].filter((p) => !p.bot).sort((a, b) => b.points - a.points);
    const solo = people.length === 1;
    // Seul, on se mesure aux robots.
    const list = solo && v.mode === "chasse" ? [...v.players].sort((a, b) => b.points - a.points) : people;
    const casse = v.mode === "casse";
    const title = v.ended
      ? casse
        ? v.results.every((x) => x.taken >= x.goal) ? "Casse réussi" : v.results.some((x) => x.taken >= x.goal) ? "Casse partiel" : "Casse raté"
        : solo ? "Partie finie" : list[1]!.points === list[0]!.points ? "Égalité" : `${list[0]!.name} gagne`
      : !r ? "" : casse ? (r.taken >= r.goal ? "Objectif atteint" : "Objectif manqué") : r.won === 0 ? "Les voleurs gagnent" : "Les vigiles gagnent";
    this.board.replaceChildren(
      h(
        "div",
        { class: `heist-card${v.ended ? " end" : ""}` },
        h("h1", {}, title),
        r && !v.ended ? h("p", {}, casse ? `${r.taken} de butin pour un objectif de ${r.goal}.` : `${r.taken} sac${r.taken > 1 ? "s" : ""} sorti${r.taken > 1 ? "s" : ""} sur ${r.goal}.`) : h("p", {}, casse ? `${v.results.reduce((n, x) => n + x.taken, 0)} de butin en ${v.results.length} manche${v.results.length > 1 ? "s" : ""}.` : `${v.results.filter((x) => x.won === 0).length} manche${v.results.filter((x) => x.won === 0).length > 1 ? "s" : ""} aux voleurs, ${v.results.filter((x) => x.won === 1).length} aux vigiles.`),
        h("ol", { class: "heist-rank" }, ...list.map((p) => h("li", { class: p.slot === me.slot ? "me" : "" }, dot(p.color), h("strong", {}, p.name), h("b", {}, String(p.points)), v.ended ? h("span", {}, v.ended.titles[p.slot] ?? "") : null))),
        v.ended
          ? this.deps.isHost()
            ? h("div", { class: "row" },
                h("button", { class: "btn primary", attrs: { "data-again": true }, on: { click: () => (this.deps.client.act({ t: "room.end" }), this.deps.client.act({ t: "room.start" })) } }, "Rejouer"),
                h("button", { class: "btn", attrs: { "data-back": true }, on: { click: () => this.deps.client.act({ t: "room.end" }) } }, "Retour à la salle"))
            : h("p", { class: "muted" }, "L'hôte peut relancer une partie depuis la salle.")
          : h("p", { class: "muted" }, casse ? "On change de lieu." : "Les rôles tournent, on change de lieu."),
      ),
    );
    this.board.classList.toggle("podium", !!v.ended);
  }

  /** Les pas : les miens, et ceux qu'on a le droit d'entendre. */
  private steps(s: Scene, me: ActorPose, dt: number): void {
    for (const a of s.actors) {
      if (!a.seen || a.air || a.speed < 1.2 || a.st === St.Slide || a.st === St.Caught) continue;
      const d = a.slot === me.slot ? 0 : Math.hypot(a.x - me.x, a.y - me.y);
      if (d > 14) continue;
      this.strides[a.slot]! += (a.speed * dt) / 1000;
      if (this.strides[a.slot]! < (a.speed > 3 ? 1.35 : 0.8)) continue;
      this.strides[a.slot] = 0;
      say.step(a.speed > 3, (1 - d / 14) ** 2 * (a.slot === me.slot ? 0.8 : 1.3));
    }
  }

  /** La bonne phrase au bon moment : une seule, puis un silence. */
  private advise(s: Scene, me: ActorPose, target: { loot: number; thing: Thing | null }, threat: { near: number; chased: boolean; d: number }): void {
    if (this.tipUntil && performance.now() < this.tipUntil) return;
    const now = this.played;
    if (this.slot < 0 || s.phase > Phase.Play || me.st === St.Caught) return this.tell("", "", 0);
    const L = this.learned;
    const once = (key: string, text: string, cls = ""): void => {
      const seen = (this.shown[key] ??= { at: now, n: 0 });
      if (key !== this.lastAdvice.key && now < this.lastAdvice.at + 3500 && !cls) return this.tell("", "", 0);
      if (this.tipKey !== key) (seen.at = now), seen.n++;
      this.lastAdvice = { key, at: now };
      if (seen.n > 3) this.learn(key);
      if (now - seen.at > 8000 && !cls) return this.tell("", "", 0);
      this.tell(key, text, 0, cls);
    };
    // Devant un rideau à demi baissé, on dit comment passer, chaque fois : rien d'autre ne l'explique.
    const shut = s.map.solids.find((o) => o.look === "rideau" && Math.abs(me.x - o.x) < o.hw + 1.1 && Math.abs(me.y - o.y) < o.hd + 1.1 && Math.abs(me.z + 1.02 - o.z0) < 0.6);
    if (shut && !me.duck && me.st === St.Free && !threat.chased) {
      const low = me.k < 0 || PROPS[me.k]!.h < 1;
      return this.tell("rideau", low ? (me.k < 0 ? "[duck] pour passer sous le rideau." : "") : "Trop haut pour passer sous le rideau.", 0);
    }
    if (me.team === Team.Guard) {
      if (s.phase === Phase.Brief) return this.tell("", "", 0);
      if (!L.has("tir")) return once("tir", "Un objet te semble louche ? Vise-le et tire avec [main]. À tort, tu offres du temps aux voleurs.");
      if (!L.has("scanner")) return once("scanner", "[alt] : compte les voleurs à moins de neuf mètres.");
      return this.tell("", "", 0);
    }
    if (threat.chased) return once("fuis", L.has("fumee") ? "On te poursuit. Casse la vue, puis redeviens un objet." : "On te poursuit. [main] lâche un fumigène, [duck] en courant pour glisser.", "hot");
    if (me.k >= 0 && threat.near > 0.35) {
      if (me.speed > 0.4) return once("fige", "Un vigile approche. Ne bouge plus.", "warn");
      return this.tell("", "", 0);
    }
    if (!L.has("objet") && me.k < 0) return once("objet", target.thing ? "[use] pour prendre son apparence." : "Approche-toi d'un objet et vise-le.");
    if (me.k >= 0 && !L.has("immobile")) {
      if (now - (this.shown.immobile?.at ?? now) > 5000) this.learn("immobile");
      return once("immobile", `Tu es ${PROPS[me.k]!.the.replace(/^le /, "un ").replace(/^la /, "une ").replace(/^l'(?=ext)/, "un ").replace(/^l'/, "une ")}. Immobile, personne ne te distingue d'un vrai.`);
    }
    if (s.casse) {
      if (me.k >= 0 && !L.has("issue")) return once("issue", `Suis les flèches et rapporte-le ${toPlace(s)}.`);
    } else {
      if (me.bag && !L.has("issue")) return once("issue", "Sac plein. Sors-le par une issue.");
      if (L.has("objet") && !L.has("vitrine") && !me.bag) return once("vitrine", me.k >= 0 ? "Va vers une vitrine, puis redeviens humain avec [drop] pour la vider." : "Vide une vitrine : reste devant et garde [use].");
    }
    if (me.k >= 0 && !L.has("tourne")) {
      if (now - (this.shown.tourne?.at ?? now) > 6000) this.learn("tourne");
      return once("tourne", "Molette : tourner l'objet.");
    }
    if (!L.has("leurre") && L.has("vitrine")) return once("leurre", "[alt] : pose un leurre. Un vigile qui l'accuse perd du temps.");
    this.tell("", "", 0);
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
    const info = h("p", { class: "muted small" });
    const quality = (): void => void (info.textContent = `Qualité 3D${qualityPref.get() === "auto" ? " : s'adapte à la machine" : ""}. En ce moment : ${this.stage?.qualityName ?? "haute"}.`);
    quality();
    const close = modal(this.el, "wide", [
      h("h2", {}, "Commandes"),
      h("ul", { class: "heist-how" },
        h("li", {}, "Voleur : prends l'apparence d'un objet, vide une vitrine en humain, sors le sac par une issue."),
        h("li", {}, "Vigile : tire sur les objets louches, puis attrape le voleur démasqué. Accuser à tort donne du temps aux voleurs."),
        h("li", {}, "Points : 1 pour une vitrine vidée, 3 pour un sac sorti ; 1 pour un voleur démasqué, 3 pour une prise ; 2 pour l'équipe qui gagne la manche."),
        h("li", {}, "Pris, tu reviens trois secondes plus tard par une autre entrée."),
      ),
      this.keys.editor(() => (this.actsKey = ""), (why) => this.deps.toast(why)),
      h("label", { class: "heist-speed" }, "Vitesse de la souris", speed),
      h("div", { class: "row wrap" }, segmented(["auto", "haute", "moyenne", "basse"] as const, qualityPref.get(), (q) => (qualityPref.set(q), this.stage?.applyQuality(), quality()))),
      info,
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
        nav: () => loadMap(this.latest!.map.id).nav,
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
