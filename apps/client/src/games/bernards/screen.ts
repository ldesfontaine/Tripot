import "./bernards.css";
import {
  BernardsClient,
  CrabSt,
  DAWN_TICKS,
  FAMILIES,
  Hk,
  Hs,
  Key,
  MUES,
  NEST,
  POWERS,
  PROPS,
  Phase,
  PropSt,
  Robot,
  Rng,
  TICK_MS,
  SHADE,
  ZONE_NAMES,
  HELP_RANGE,
  capacity,
  carrySpeed,
  GUEST_FAMILIES,
  familiesFor,
  cooldownOf,
  crowdFactor,
  hasMue,
  levelAt,
  toTurn,
  type BernardsView,
  type GameEvent,
  type Input,
  type Scene,
} from "@tripot/shared/bernards";
import type { ClientState } from "../../net/client.js";
import { segmented } from "../../ui/kit.js";
import { modal } from "../../ui/kit.js";
import { clear, dot, h, typo } from "../../ui/dom.js";
import { FAST, qualityPref } from "../common/prefs.js";
import type { GameScreen, GameScreenDeps } from "../registry.js";
import { Controls, type Action } from "./keys.js";
import { Sneak, hear, say } from "./sounds.js";
import type { Stage } from "./stage.js";

/*
 * L'écran du casse : touches, boucle de gestes à pas fixe, interface. Les règles se découvrent en
 * jouant : une phrase à la fois, au moment où elle sert, et plus jamais ensuite.
 */

const SEEN = "tripot.bernards.appris";
const ALBUM = "tripot.bernards.album";
const BEST = "tripot.bernards.record";
const WHO = ["Un passant", "Une personne chic", "L'agent d'entretien", "Un fêtard", "Un livreur", "Un vigile", "Le chien", "Un passant"] as const;
const EVENT_TEXT: Record<Scene["event"], string> = {
  calme: "",
  orage: "Orage : pendant un éclair, on te voit de loin.",
  panne: "Coupure de courant : plus d'ombre, moins de lampes.",
  braderie: "Jour de livraison : plus d'objets à voler.",
  fete: "Concert : pendant la musique, personne ne surveille.",
};

/** Une étoile à l'objectif, puis deux paliers à viser quand on maîtrise. */
const STARS = [1, 1.8, 2.8] as const;
const starsOf = (r: { gained: number; goal: number }): number => STARS.filter((k) => r.gained >= Math.round(r.goal * k)).length;
const stars = (n: number): string => `${n} étoile${n > 1 ? "s" : ""}`;
/** Alerte générale : trois crans. Au troisième, un vigile de plus arrive. */
const ALERT = [12, 34, 55] as const;
/** Silence entre deux conseils. */
const QUIET_MS = 5000;
/** Les consignes sans lesquelles on ne joue pas : elles n'attendent jamais. */
const CORE = new Set(["objet", "retour", "emporte"]);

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
      // Un groupe de touches et la ponctuation qui le suit ne se coupent pas.
      last = h("span", { class: "keys" });
      if (a === "move") for (const k of keys.device === "manette" ? (["up"] as const) : (["up", "left", "down", "right"] as const)) last.append(h("kbd", {}, keys.label(k)));
      else last.append(h("kbd", {}, keys.label(a as Action)));
      el.append(last);
      continue;
    }
    const mark = last ? /^[\s\u00a0]?[.,:;!?]+/.exec(bit)?.[0] ?? "" : "";
    if (mark) last!.append(mark);
    el.append(bit.slice(mark.length));
    last = null;
  }
}

export class BernardsScreen implements GameScreen {
  readonly el: HTMLElement;
  private readonly host = h("div", { class: "bern-stage" });
  private readonly alarm = h("div", { class: "bern-alarm" });
  private readonly total = h("strong", {}, "0");
  private readonly growBar = h("i");
  private readonly growText = h("p");
  private readonly growLine: HTMLElement;
  private readonly ofGoal = h("span", { class: "goal" });
  private readonly nightText = h("p");
  private readonly clock = h("strong");
  private readonly clockText = h("p");
  /** Suis-je dans l'ombre, et la ville est-elle en alerte : les deux jauges du métier. */
  private readonly shade = h("span", { class: "shade" });
  private readonly alert = h("span", { class: "alert" }, "Alerte", h("i"), h("i"), h("i"));
  private readonly whim = h("div", { class: "bern-whim" });
  private readonly whimWay = h("span", { class: "bern-whim-way" }, h("i"), h("span"));
  private readonly crew = h("ul", { class: "bern-crew" });
  private readonly tip = h("p", { class: "bern-tip", attrs: { role: "status", hidden: true } });
  private readonly acts = h("div", { class: "bern-acts" });
  private readonly way = h("div", { class: "bern-way", attrs: { hidden: true } }, h("i"), h("span"));
  private readonly moult = h("div", { class: "bern-moult", attrs: { hidden: true } });
  private readonly endBox = h("div", { class: "podium", attrs: { hidden: true } });
  private readonly gains = Array.from({ length: 5 }, () => h("div", { class: "bern-gain" }));
  /** Ceux qui me regardent sans que je les voie : signalés au bord de l'écran. */
  private readonly eyes = Array.from({ length: 4 }, () => h("div", { class: "bern-eye", attrs: { hidden: true } }));
  /** Le repérage : les meilleures prises du moment, quelques secondes. */
  private readonly sniffs = Array.from({ length: 3 }, () => h("div", { class: "bern-way sniff", attrs: { hidden: true } }, h("i"), h("span")));
  private sniffUntil = 0;
  private sniffed = false;
  private readonly tags = new Map<number, HTMLElement>();
  private readonly hud: HTMLElement;

  private readonly keys = new Controls();
  private readonly mouse = { x: 0, y: 0, walk: false, seen: false };
  private aim = 64;
  private choice = 0;

  private view: BernardsView | null = null;
  private net: BernardsClient | null = null;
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
  private readonly sneak = new Sneak();
  private closeMenu: (() => void) | null = null;
  private robot: Robot | null = null;

  private readonly learned = new Set(read<string[]>(SEEN, []));
  private tipKey = "";
  private tipUntil = 0;
  private hidFor = 0;
  private readonly shown: Record<string, { at: number; n: number; until: number }> = {};
  private advice = { key: "", at: -1e9 };
  private stepAt = 0;
  private wasDuck = 0;
  private lastDoubt = 0;
  private dark = false;
  private hudKey = "";
  private shownTotal = -1;
  private album: Set<string> | null = null;

  readonly tools: HTMLElement[] = [
    h("button", { class: "bar-btn", attrs: { title: "Échap" }, on: { click: () => this.openMenu() } }, "Commandes"),
    h("button", { class: "bar-btn", on: { click: () => this.confirmQuit() } }, "Quitter"),
  ];

  constructor(private readonly deps: GameScreenDeps) {
    this.hud = h(
      "div",
      {},
      h("div", { class: "bern-score" }, h("div", { class: "now" }, this.total, this.ofGoal), this.nightText, (this.growLine = h("div", { class: "bern-grow" }, h("div", { class: "grow" }, this.growBar), this.growText))),
      h("div", { class: "bern-clock" }, this.clock, this.clockText, h("p", { class: "watch" }, this.shade, this.alert)),
      this.whim,
      this.crew,
      this.tip,
      this.acts,
      this.way,
      ...this.eyes,
      ...this.sniffs,
      ...this.gains,
    );
    this.el = h("section", { class: "bern" }, this.host, h("div", { class: "bern-shade" }), this.alarm, this.hud, this.moult, this.endBox);
    this.unsub.push(
      deps.client.onGame((v) => this.onView(v as BernardsView)),
      deps.client.onBinary((data) => this.net?.onSnapshot(data, performance.now())),
    );
    this.keys.onPad = (name) => deps.toast(`Manette reconnue : ${name}. Bouton du bas pour voler, celui de droite pour se cacher.`);
    this.keys.onMenu = () => (this.closeMenu ? this.closeMenu() : this.openMenu());
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
    window.addEventListener("blur", this.release);
    this.host.addEventListener("mousedown", this.onMouse);
    window.addEventListener("mouseup", this.onMouse);
    window.addEventListener("mousemove", this.onMove);
    this.el.addEventListener("contextmenu", this.noMenu);
    this.host.addEventListener("wheel", this.onWheel, { passive: false });
    const g = deps.client.state.game;
    if (g) this.onView(g.view as BernardsView);
  }

  // --- Vue JSON : phases, butin, choix ------------------------------------------------------------------

  private onView(v: BernardsView): void {
    const first = !this.view;
    const nightChanged = !first && v.night !== this.view!.night;
    const before = this.view;
    this.view = v;
    if (first) {
      this.slot = v.players.find((p) => p.id === this.deps.client.state.playerId)?.slot ?? -1;
      this.net = new BernardsClient(this.slot >= 0 ? this.slot : 99, v.seed);
      void this.open();
    }
    if (nightChanged) {
      this.choice = 0;
      this.tellNight();
    }
    this.stage?.setLoot(v.loot, performance.now());
    if (before && v.loot.length > before.loot.length) {
      const l = v.loot.at(-1)!;
      if (l.by !== this.slot) this.gain(l.k, l.gain, l.guest);
    }
    this.renderMoult();
    this.renderEnd();
    this.renderCrew();
  }

  /** La 3D ne se charge qu'en entrant en partie. */
  private async open(): Promise<void> {
    const [{ Stage }] = await Promise.all([import("./stage.js"), document.fonts.load("800 40px 'Bricolage Grotesque Variable'")]);
    if (this.destroyed) return;
    const v = this.view!;
    this.stage = new Stage(this.host, this.net!.city, v.players.map((p) => p.color), this.slot);
    this.stage.setLoot(v.loot, performance.now());
    this.stage.crabs.onPlouf = (slot, x, z) => {
      this.stage!.plouf(x, z);
      const me = this.latest?.crabs[this.slot];
      hear({ e: "splash", h: slot, n: 0 }, slot === this.slot || !me ? 1 : Math.max(0, 1 - Math.hypot(x - me.x, z + me.y) / 22));
    };
    this.raf = requestAnimationFrame(this.frame);
    // Gestes à 60 par seconde, sur une minuterie à part : la cadence d'affichage n'y change rien.
    this.lastTick = performance.now();
    this.timer = window.setInterval(this.tick, 4);
    if (location.search.includes("debug")) this.expose();
  }

  // --- Entrées --------------------------------------------------------------------------------------------

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement) return;
    const down = e.type === "keydown";
    this.stage?.wake();
    this.keys.learn(e);
    if (e.code === "Escape") {
      if (down && !e.repeat) this.closeMenu ? this.closeMenu() : this.openMenu();
      return;
    }
    if (down && !this.moult.hidden && /^(Digit|Numpad)[123]$/.test(e.code)) return this.pick(Number(e.code.slice(-1)));
    const a = this.keys.actionOf(e.code);
    if (!a || e.ctrlKey || e.metaKey) return;
    // Fenêtre ouverte : le clavier est à elle. On ne retient que les touches relâchées.
    if (down && document.querySelector(".veil")) return;
    e.preventDefault();
    this.keys.press(a, down);
  };

  private readonly onMouse = (e: MouseEvent): void => {
    const down = e.type === "mousedown";
    const code = `Mouse${e.button}`;
    const a = this.keys.actionOf(code);
    if (a) this.keys.press(a, down);
    else if (e.button === 2) this.mouse.walk = down;
  };

  private readonly onMove = (e: MouseEvent): void => {
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;
    this.mouse.seen = true;
    this.stage?.wake();
  };
  private readonly noMenu = (e: Event): void => e.preventDefault();
  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (!this.stage) return;
    this.stage.zoom = Math.max(0.72, Math.min(1.35, this.stage.zoom * (e.deltaY > 0 ? 1.07 : 0.935)));
    localStorage.setItem("tripot.bernards.zoom", this.stage.zoom.toFixed(2));
  };
  private readonly release = (): void => {
    this.keys.release();
    this.mouse.walk = false;
  };

  private readInput(): Input {
    const on = (a: Action) => this.keys.on(a);
    const pad = this.keys.pads;
    let dx = (on("right") ? 1 : 0) - (on("left") ? 1 : 0);
    let dy = (on("up") ? 1 : 0) - (on("down") ? 1 : 0);
    const me = this.net?.local;
    if (me && this.mouse.seen) {
      const g = this.stage?.ground(this.mouse.x, this.mouse.y);
      if (g) {
        this.aim = toTurn(Math.atan2(g.y - me.y, g.x - me.x));
        if (this.mouse.walk && !dx && !dy && Math.hypot(g.x - me.x, g.y - me.y) > 0.4) {
          dx = g.x - me.x;
          dy = g.y - me.y;
        }
      }
    }
    if (pad.move && !dx && !dy) {
      dx = Math.cos(pad.move.angle);
      dy = Math.sin(pad.move.angle);
    }
    const moving = dx !== 0 || dy !== 0;
    const byPad = this.keys.device === "manette";
    const dir = moving ? toTurn(Math.atan2(dy, dx)) : 0;
    const input: Input = {
      b: (moving ? Key.Move : 0) | (on("soft") ? Key.Soft : 0) | (on("duck") ? Key.Duck : 0) | (on("use") ? Key.Use : 0) | (on("power") ? Key.Power : 0) | (on("signal") ? Key.Signal : 0),
      dir,
      aim: byPad && pad.aim !== null ? toTurn(pad.aim) : this.mouse.seen && !byPad ? this.aim : moving ? dir : toTurn(me?.face ?? 0),
      choice: this.choice,
    };
    this.keys.settle();
    return input;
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
      const input = this.robot && this.latest && net.local ? this.robot.think(this.robotView(this.latest)) : this.readInput();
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
    // En pause, les messages ne vieillissent pas : on les retrouve en reprenant.
    if (this.deps.client.state.room?.paused) {
      if (this.tipUntil) this.tipUntil += dt;
      this.lostUntil += dt;
      this.sniffUntil += dt;
    }
    const pad = this.keys.pad();
    // Manette, entre deux nuits : les trois boutons du bas choisissent les trois cartes.
    if (!this.moult.hidden && !this.choice) for (const [a, n] of [["power", 1], ["use", 2], ["duck", 3]] as const) if (pad.held.has(a)) this.pick(n);
    const net = this.net;
    const stage = this.stage;
    if (!net || !stage) return;
    const s = net.scene(performance.now(), Math.min(1, this.acc / TICK_MS));
    if (!s) return;
    this.latest = s;
    const reach = net.reachable();
    // Pause, fin de partie, entre deux nuits sans personne qui marche : la carte graphique se repose.
    const still = !!this.deps.client.state.room?.paused || !!this.view?.ended || (s.phase !== Phase.Night && s.crabs.every((c) => Math.hypot(c.vx, c.vy) < 0.1));
    if (!stage.idle(still, now)) {
      stage.frame(s, now, Math.min(250, now - this.painted), reach, net.serverTick(performance.now()));
      this.painted = now;
    }
    for (const e of net.mine.splice(0)) this.onMine({ e: e.e, h: this.slot, n: e.n }, s, now);
    for (const e of net.takeEvents(performance.now())) this.onEvent(e, s, now);
    this.interface(s, now, reach);
  };

  /** Mes gestes : son et image tout de suite, sans attendre le serveur. */
  private onMine(e: GameEvent, s: Scene, now: number): void {
    this.stage!.play(e, s, now);
    const k = s.props[e.n]?.k ?? 0;
    switch (e.e) {
      case "enter":
        this.sniffUntil = 0;
        say.enter(k);
        this.learn("objet");
        break;
      case "leave":
        say.leave();
        break;
      case "toobig":
        say.tooBig();
        this.tell("gros", s.crabs.length > 1 && PROPS[k]!.size <= capacity(s.crabs[this.slot]!, s.level, 1) + 1 ? `Trop lourd seul, possible à deux. Appelle avec [signal], puis gardez [use] tous les deux.` : `Trop lourd : ${PROPS[k]!.the}. ${this.growth(s)}`, 3200);
        break;
      case "home": {
        const guest = (s.props[e.n]?.guest ?? -1) >= 0;
        say.home(FAMILIES[PROPS[k]!.size]!);
        this.learn("retour");
        const n = familiesFor(s, k, guest, this.net?.local?.mues ?? 0);
        this.gain(k, n, guest);
        this.tell(`livre${this.view?.loot.length ?? 0}`, `${PROPS[k]!.name} : +${n}${guest ? `, dont ${this.rider()} pour le passager` : ""}.`, 2600);
        break;
      }
      case "power":
        say.power(k);
        this.learn("pouvoir");
        break;
      case "pinch":
        say.pinch();
        this.learn("pincer");
        break;
      case "bump":
        say.bump();
        break;
      case "dive":
        say.dive();
        this.learn("egout");
        break;
      case "signal":
        say.signal();
        this.sniffUntil = now + 12_000;
        this.sniffed = true;
        this.learn("flair");
        break;
    }
  }

  private onEvent(e: GameEvent, s: Scene, now: number): void {
    this.stage!.play(e, s, now);
    const me = s.crabs[this.slot] ?? s.crabs[0]!;
    const byCrab = ["enter", "leave", "home", "power", "pinch", "bump", "signal", "crush", "splash", "toobig", "dive"].includes(e.e);
    const src = byCrab ? s.crabs[e.h] : s.humans[e.h];
    const near = src ? Math.max(0, 1 - Math.hypot(src.x - me.x, src.y - me.y) / 22) : 1;
    if (byCrab && e.h !== this.slot) {
      const k = s.props[e.n]?.k ?? 0;
      if (near > 0.3 && e.e === "power") say.power(k);
      else if (near > 0.3 && e.e === "signal") say.signal();
      else if (near > 0.3 && e.e === "enter") say.duck(k);
    }
    if (e.e !== "splash") hear(e, near);
    const mine = e.n === this.slot;
    if (e.e === "caught" && mine) this.catcher = ((w) => w[0]!.toLowerCase() + w.slice(1))(WHO[s.humans[e.h]?.k ?? 0]!);
    if (e.e === "caught" && mine) this.tell("pris", `${WHO[s.humans[e.h]?.k ?? 0]} t'a attrapé${this.lost ? ` : tu lâches ${this.lost[0]!.toLowerCase()}${this.lost.slice(1)}` : ""}.`, 9000, "hot");
    else if (e.e === "splash" && e.h === this.slot) {
      if (this.lost) this.lostUntil = now + 12_000;
      const kept = s.props[this.lostProp]?.st !== PropSt.Rest;
      if (kept) this.lostUntil = 0;
      this.tell("retour-eau", this.lost && !kept ? `Attrapé par ${this.catcher}. ${this.lost} est resté${this.lostFem ? "e" : ""} sur place, tu repars de la planque.` : `Attrapé par ${this.catcher}. Tu repars de la planque.`, 5000);
    }
    else if (e.e === "miss" && mine) this.tell("rate", "Esquivé.", 1100);
    else if (e.e === "slippery" && mine) this.tell("savon", "Échappé, grâce à Insaisissable. C'était la seule fois cette nuit.", 4000);
    else if (e.e === "grow") {
      say.grow();
      const can = [...new Set(s.props.filter((p) => p.st === PropSt.Rest && PROPS[p.k]!.size === s.level + 1).map((p) => PROPS[p.k]!.the))].slice(0, 2);
      const solo = s.crabs.length === 1;
      this.tell("grandir", `Niveau ${s.level}. ${solo ? "Tu peux" : "Vous pouvez"} voler ${can.length ? can.join(" ou ") : ["", "", "une télé", "un frigo", "un piano", "une voiture"][s.level]}.`, 5000);
    } else if (e.e === "patrol") this.tell("patrouille", "Alerte : un vigile de plus arrive.", 2600);
    else if (e.e === "dawn") {
      say.dawn();
      this.dawnLost = this.lost ? `${this.lost} est perdu${this.lostFem ? "e" : ""}. ` : "";
      this.renderMoult();
    }
  }

  // --- Interface ----------------------------------------------------------------------------------------------

  /** Ce que rapporte cet objet, tout compris : cible prioritaire, améliorations. */
  private worth(s: Scene, i: number): number {
    const p = s.props[i]!;
    return familiesFor(s, p.k, false, this.net?.local?.mues ?? 0);
  }

  /** Ce qu'une personne ramenée avec l'objet ajoute. */
  private rider(): number {
    return GUEST_FAMILIES * (hasMue(this.net?.local?.mues ?? 0, "guide") ? 3 : 1);
  }

  /** Secondes pour rentrer d'ici avec un objet, à vue de nez. */
  private wayBack(s: Scene, me: Scene["crabs"][number], size: number, wheels: boolean): number {
    return Math.round((Math.hypot(me.x - NEST.x, me.y - NEST.y) * 1.2) / carrySpeed(size, capacity(me, s.level, 0), wheels));
  }

  private growth(s: Scene): string {
    const n = levelAt(s.level + 1, s.crabs.length);
    return Number.isFinite(n) ? `Encore ${Math.max(1, n - s.total)} de butin pour le niveau ${s.level + 1}` : "";
  }

  /** Dernier objet porté, pour dire ce qu'on a perdu. */
  private lost = "";
  private dawnLost = "";
  private lostFem = false;
  private lostProp = -1;
  private lostUntil = 0;
  private catcher = "un passant";

  /** Déjà appris, ou simple observateur : on peut lui montrer. */
  private knows(what: string): boolean {
    return this.slot < 0 || this.learned.has(what);
  }

  private learn(what: string): void {
    if (this.learned.has(what)) return;
    this.learned.add(what);
    localStorage.setItem(SEEN, JSON.stringify([...this.learned]));
  }

  /** Une phrase, un moment. Les conseils permanents ont une durée nulle : ils restent tant qu'ils servent. */
  private tell(key: string, text: string, ms: number, cls = ""): void {
    // Rien ne recouvre l'explication d'une capture, surtout pas l'alerte qui la suit.
    if ((key === "patrouille" || key === "alerte") && (this.tipKey === "pris" || this.tipKey === "retour-eau") && performance.now() < this.tipUntil) return;
    this.tipUntil = ms ? performance.now() + ms : 0;
    if (this.tipKey === key) return;
    this.tipKey = key;
    this.tip.className = `bern-tip ${cls}`;
    rich(this.tip, text, this.keys);
    this.tip.hidden = !text;
  }

  private tellNight(): void {
    const v = this.view!;
    const place = v.night < 3 ? `Nouveau quartier : ${ZONE_NAMES[v.night]!}` : "Dernière nuit : toute la ville est ouverte";
    window.setTimeout(() => {
      const event = this.latest ? EVENT_TEXT[this.latest.event] : "";
      if (!this.destroyed) this.tell(`nuit${v.night}`, `${place}. ${event}`, 5200);
    }, 700);
  }

  private interface(s: Scene, now: number, reach: { i: number; big: boolean }): void {
    const me = s.crabs[this.slot];
    const net = this.net!;
    const night = s.phase === Phase.Night;

    if (s.total !== this.shownTotal) {
      if (this.shownTotal >= 0 && s.gained > 0) {
        this.total.classList.add("bump");
        window.setTimeout(() => this.total.classList.remove("bump"), 380);
      }
      this.shownTotal = s.total;
      const from = levelAt(s.level, s.crabs.length);
      const to = levelAt(s.level + 1, s.crabs.length);
      this.growBar.style.transform = `scaleX(${Number.isFinite(to) ? Math.min(1, (s.total - from) / (to - from)) : 1})`;
      this.growText.textContent = this.growth(s) || `Niveau ${s.level}, le maximum`;
    }
    // En pause, l'horloge du serveur ne bouge plus : la nôtre non plus.
    const clock = this.deps.client.state.room?.paused ? net.lastTick : net.serverTick(performance.now());
    const left = Math.max(0, Math.ceil((s.phaseEnd - clock) / 60));
    const key = `${s.night}|${s.gained}|${s.goal}|${left}|${s.whim}|${s.whimDone}|${s.phase}`;
    if (key !== this.hudKey) {
      this.hudKey = key;
      const done = s.gained >= s.goal;
      const got = starsOf(s);
      this.total.textContent = s.gained.toLocaleString("fr-FR");
      this.ofGoal.textContent = got < 3 ? `sur ${Math.round(s.goal * STARS[got]!)}${got ? ` pour ${stars(got + 1)}` : ""}` : stars(3);
      this.ofGoal.classList.toggle("done", done);
      this.nightText.textContent = `${done ? "objectif atteint" : "butin"}, nuit ${s.night + 1} sur ${this.view!.nights}`;
      this.clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
      this.clock.classList.toggle("late", night && left * 60 <= DAWN_TICKS);
      this.clockText.textContent = night ? (left * 60 <= DAWN_TICKS ? "l'aube arrive, rentre à la planque" : "avant l'aube") : "avant la nuit";
      this.renderWhim(s);
      const n = this.moult.querySelector(".count");
      if (n) n.textContent = `Nuit suivante dans ${left} s.`;
    }

    // L'ombre a deux seuils : sans cela, le mot clignoterait au bord d'une flaque de lumière.
    const light = night ? net.light() : 0;
    this.dark = this.dark ? light < SHADE + 0.06 : light < SHADE;
    this.stage!.lit = light;
    const level = night ? ALERT.filter((k) => s.alarm >= k).length : 0;
    // L'ombre ne compte que pour qui porte quelque chose ; l'alerte ne s'affiche que lorsqu'elle monte.
    const hidden = !!me && me.shell >= 0 && me.duck === 1 && Math.hypot(me.vx, me.vy) < 0.2;
    const watch = `${night && !!me && me.shell >= 0 && (hidden || this.knows("retour"))}|${this.dark}|${level}|${hidden}`;
    if (this.shade.dataset.key !== watch) {
      this.shade.dataset.key = watch;
      this.shade.hidden = !watch.startsWith("true");
      this.alert.hidden = !level;
      this.shade.textContent = hidden ? "Caché" : this.dark ? "Dans l'ombre" : "Éclairé";
      this.shade.classList.toggle("hidden-in", hidden);
      this.shade.classList.toggle("dark", this.dark);
      this.alert.dataset.level = String(level);
      if (level > 0 && !this.learned.has("alerte") && !this.tipUntil) {
        this.learn("alerte");
        this.tell("alerte", "Le bruit et les poursuites font monter l'alerte. À trois barres, un vigile de plus arrive.", 6000, "warn");
      }
    }

    // Au premier vol, l'écran ne montre que l'objectif et la consigne. Le reste vient quand il sert.
    this.growLine.hidden = this.whim.hidden = !this.knows("retour");

    // Danger : ce que les autres pensent de moi.
    let doubt = 0;
    let chased = false;
    let chaser = 99;
    if (me && night)
      for (const x of s.humans) {
        if (x.who !== this.slot) continue;
        const d = Math.hypot(x.x - me.x, x.y - me.y);
        if (x.st === Hs.Chase || x.st === Hs.Grab) (chased = true), (chaser = Math.min(chaser, d));
        else if (x.gauge > doubt && x.st < Hs.Chase) doubt = x.gauge;
      }
    this.alarm.classList.toggle("hot", chased);
    this.alarm.style.opacity = String(chased ? 0.55 + Math.sin(now * 0.012) * 0.2 : doubt > 0.12 ? doubt * 0.6 : 0);
    if (night && !document.hidden) this.sneak.tick(now, chased ? 2 : doubt > 0.12 ? 1 : 0, s.night);
    if (doubt > 0.3 && now - this.lastDoubt > 2600) {
      this.lastDoubt = now;
      say.doubt(Math.floor(now / 100), 1);
    }

    if (me && me.shell >= 0) {
      const the = PROPS[s.props[me.shell]!.k]!.the;
      this.lost = the[0]!.toUpperCase() + the.slice(1);
      this.lostProp = me.shell;
      this.lostFem = the.startsWith("la ") || the === "l'enseigne" || the === "l'enceinte";
    } else if (me && me.st === CrabSt.Free && me.cd === 0) this.lost = "";
    this.watchers(s, me, night);
    this.whimPointer(s, me, night);
    this.wayHome(s, me, night);
    this.nameTags(s);
    this.sniff(s, me, now);
    this.actions(s, me, night, reach);
    this.steps(me, now);
    if (me) this.advise(s, me, now, doubt, chased, chaser);
  }

  /** La bonne phrase au bon moment. */
  private advise(s: Scene, me: NonNullable<Scene["crabs"][number]>, now: number, doubt: number, chased: boolean, chaser: number): void {
    if (this.tipUntil && now < this.tipUntil) return;
    // Un conseil ne reste pas planté là : sept secondes, puis il laisse voir la rue. Il reviendra, trois fois au plus.
    const say_ = (key: string, text: string, cls = ""): void => {
      const seen = (this.shown[key] ??= { at: now, n: 0, until: 0 });
      // Un conseil à la fois : le suivant attend que la rue ait repris la parole quelques secondes.
      const plain = key && !cls && !CORE.has(key) && !key.startsWith("dormir");
      if (plain && (now < this.sniffUntil || (key !== this.advice.key && now < this.advice.at + QUIET_MS))) return this.tell("", "", 0);
      if (key && !cls) this.advice = { key, at: now };
      if (key && key !== "objet" && key !== "emporte" && !cls) {
        if (this.tipKey !== key && now > seen.until) (seen.at = now), seen.n++;
        // Dit trois fois : on n'insiste plus, et le conseil suivant peut venir.
        if (seen.n > 3 && plain) this.learn(key);
        if (now - seen.at > 7000 || seen.n > 3) {
          if (seen.until < now && this.tipKey === key) seen.until = now + 20_000;
          return this.tell("", "", 0);
        }
      }
      this.tell(key, text, 0, cls);
    };
    if (s.phase !== Phase.Night) return say_("", "");
    this.hidFor = me.duck && (doubt > 0.05 || this.hidFor > 0) ? this.hidFor + 1 : 0;
    if (this.hidFor > 50) this.learn("cacher");
    if (me.st === CrabSt.Carried) {
      const by = s.humans.find((x) => x.st === Hs.Carry && x.prop === me.shell);
      return say_("emporte", `${WHO[by?.k ?? 0]} t'emporte. Sors avec [use].`, "warn");
    }
    if (chased && me.shell >= 0 && !this.learned.has("fuir")) {
      if (chaser > 13) this.learn("fuir");
      const verb = POWERS[PROPS[s.props[me.shell]!.k]!.power].verb;
      return say_("fuir", me.cd === 0 && verb ? `Repéré ! [power] : ${verb}. Ou lâche l'objet avec [use].` : "Repéré ! Sors de sa vue, ou lâche l'objet avec [use].", "hot");
    }
    if (doubt > 0.18 && me.shell >= 0 && !me.duck && !this.learned.has("cacher")) return say_("cacher", "On te regarde. Cache-toi : garde [duck].", "warn");
    if (me.duck && me.shell >= 0 && this.hidFor > 0 && this.hidFor < 400 && !this.learned.has("immobile")) {
      if (this.hidFor > 120) this.learn("immobile");
      return say_("immobile", "Immobile, tu passes pour un objet. Attends qu'il se détourne.", "warn");
    }
    if (doubt > 0.1 && me.shell >= 0 && !me.duck && this.learned.has("immobile") && !this.learned.has("doux")) {
      if (Math.hypot(me.vx, me.vy) < 2.4) this.learn("doux");
      return say_("doux", "Garde [soft] : tu marches sans bruit et on te remarque moins.", "warn");
    }
    if (chased && me.shell < 0 && chaser < 3.2) return say_("pince", "[power] : pince ton poursuivant, il tombera.", "hot");
    if (s.gained >= s.goal && me.shell < 0 && Math.hypot(me.x - NEST.x, me.y - NEST.y) < NEST.r && s.phaseEnd - s.tick > 1200) return say_(`dormir${s.night}`, s.crabs.length > 1 ? "Objectif atteint. Repartez pour une étoile de plus, ou gardez [duck] tous ensemble pour finir la nuit." : "Objectif atteint. Repars pour une étoile de plus, ou garde [duck] pour finir la nuit.");
    if (s.night > 0 && me.shell < 0 && !this.learned.has("egout") && Math.hypot(me.x - NEST.x, me.y - NEST.y) < NEST.r) return say_("egout", "[use] ici : l'égout mène au nouveau quartier. Le retour se fait par les rues.");
    if (me.shell < 0 && !this.learned.has("objet")) return say_("objet", "Vole un objet : approche-toi avec [move] puis garde [use].");
    if (me.shell >= 0 && !this.learned.has("retour")) return say_("retour", "Rapporte-le à la planque sans te faire repérer : suis la flèche.");
    if (me.shell >= 0 && this.learned.has("retour") && !this.learned.has("ombre") && !this.dark) return say_("ombre", "Reste loin des lampes : dans l'ombre, on te voit deux fois moins.");
    if (me.shell >= 0 && this.dark && (this.shown.ombre?.n ?? 0) > 0) this.learn("ombre");
    if (me.shell >= 0 && me.cd === 0 && !this.learned.has("pouvoir") && this.learned.has("retour")) return say_("pouvoir", `Chaque objet a un pouvoir. ${PROPS[s.props[me.shell]!.k]!.name}, [power] : ${POWERS[PROPS[s.props[me.shell]!.k]!.power].name}.`);
    if (s.crabs.length > 1 && !this.learned.has("porter")) {
      const mine = me.shell;
      if (mine >= 0 && s.crabs.some((c) => c.slot !== this.slot && c.shell === mine)) {
        this.learn("porter");
        return this.tell("porter2", "Vous portez à deux. Allez dans le même sens : c'est plus rapide.", 5000);
      }
      if (mine < 0 && s.crabs.some((c) => c.slot !== this.slot && c.shell >= 0 && PROPS[s.props[c.shell]!.k]!.size >= 3 && Math.hypot(c.x - me.x, c.y - me.y) < 6)) return say_("porter", "Va contre l'objet et appuie sur [use] : à deux, on porte plus lourd et plus vite.");
    }
    if (me.shell < 0 && this.learned.has("retour") && !this.learned.has("cible") && !s.whimDone) {
      if (now - (this.shown.cible?.at ?? now) > 6000) this.learn("cible");
      return say_("cible", `Cible prioritaire : ${PROPS[s.whim]!.the}, butin double. Suis la flèche en haut à droite.`);
    }
    if (me.shell < 0 && this.learned.has("retour") && !this.learned.has("flair")) return say_("flair", "[signal] : repère les objets les plus rentables.");
    if (me.shell < 0 && this.learned.has("flair") && !this.learned.has("pincer") && s.humans.some((x) => x.st < Hs.Down && x.k !== Hk.Chien && Math.hypot(x.x - me.x, x.y - me.y) < 2.6)) return say_("pincer", "Quelqu'un est à portée. [power] : pince-le, il tombera.");
    say_("", "");
  }

  private backFor = { i: -1, at: 0, m: 0 };

  private actions(s: Scene, me: Scene["crabs"][number] | undefined, night: boolean, reach: { i: number; big: boolean }): void {
    this.acts.hidden = !night || !me;
    if (!me || !night) return;
    const def = me.shell >= 0 ? PROPS[s.props[me.shell]!.k]! : null;
    const near = reach.i >= 0 ? PROPS[s.props[reach.i]!.k]! : null;
    const home = !def && Math.hypot(me.x - NEST.x, me.y - NEST.y) < NEST.r + 0.5;
    // Trop lourd : on dit quel niveau il faudrait, avec les équipiers déjà à côté.
    const needs = (size: number): string => {
      const n = s.crabs.filter((c) => c.slot !== this.slot && !c.away && c.shell < 0 && c.fly < 0 && Math.hypot(c.x - me.x, c.y - me.y) < HELP_RANGE).length;
      return `niveau ${Math.max(1, size - 1 - n - (capacity(me, 0, 0)))} requis${n ? ` à ${n + 1}` : ""}`;
    };
    // Un équipier porte déjà, ou se tient là : à deux, ce qui est lourd devient léger.
    const carrier = near ? s.crabs.find((c) => c.slot !== this.slot && c.shell === reach.i) : undefined;
    const mate = near && !carrier && near.size >= 3 ? s.crabs.find((c) => c.slot !== this.slot && !c.away && c.shell < 0 && c.fly < 0 && Math.hypot(c.x - s.props[reach.i]!.x, c.y - s.props[reach.i]!.y) < 4) : undefined;
    // Un équipier chargé à côté de la planque : la touche sert à l'aider, pas à partir par l'égout.
    const loaded = s.crabs.some((c) => c.slot !== this.slot && c.shell >= 0 && !c.away && Math.hypot(c.x - me.x, c.y - me.y) < HELP_RANGE);
    const nameOf = (slot: number) => this.view!.players[slot]!.name;
    const use = carrier ? `porter ${near!.the} avec ${nameOf(carrier.slot)}` : def ? `lâcher ${def.the}${s.crabs.filter((c) => c.slot !== this.slot && c.shell === me.shell).map((c) => `, porté avec ${nameOf(c.slot)}`).slice(0, 1).join("")}` : near ? (reach.big ? (s.crabs.length > 1 && near.size <= capacity(me, s.level, 1) + 1 ? `trop lourd seul : ${near.the}, possible à deux` : `trop lourd : ${near.the}, ${needs(near.size)}`) : `voler ${near.the}`) : home && s.night > 0 && !loaded ? `égout vers ${["", "la place", "le casino"][Math.min(2, s.night)]} (sans retour)` : "voler";
    const worth = near ? this.worth(s, reach.i) : 0;
    if (near && (this.backFor.i !== reach.i || this.backFor.at + 1500 < performance.now())) this.backFor = { i: reach.i, at: performance.now(), m: this.net!.wayTo(NEST.x, NEST.y + 2, 1, near.size).total };
    const back = near ? Math.round((this.backFor.m * 1.08) / carrySpeed(near.size, capacity(me, s.level, 0), !!near.wheels)) : 0;
    const left = (s.phaseEnd - s.tick) / 60;
    const late = near && !reach.big && back > left;
    const heavy = !near || carrier || reach.big ? "" : ` : +${worth}${s.props[reach.i]!.guest >= 0 ? `, +${this.rider()} avec le passager` : ""}${mate ? ", plus rapide à deux" : `${near.size > capacity(me, s.level, 0) ? ", lourd" : ""}${late ? ", trop loin avant l'aube" : back > 14 ? `, à ${back} s de la planque` : ""}`}`;
    const chasing = s.humans.some((x) => x.who === this.slot && (x.st === Hs.Chase || x.st === Hs.Grab));
    const verb = def && chasing && me.cd === 0 ? POWERS[def.power].verb : "";
    // Objectif atteint, à la planque, les mains vides : on peut finir la nuit tout de suite.
    const napping = s.crabs.some((c) => c.nap > 0);
    const awake = napping ? s.crabs.filter((c) => !c.away && c.nap < 1 && !(c.slot === this.slot && me.duck)).map((c) => (c.slot === this.slot ? "" : nameOf(c.slot))) : [];
    const nap = !def && (s.gained >= s.goal || s.phaseEnd - s.tick < 2700) && s.phaseEnd - s.tick > 200 && Math.hypot(me.x - NEST.x, me.y - NEST.y) < NEST.r + 1.5;
    const power_ = def ? POWERS[def.power].name : "pincer";
    const full = def ? cooldownOf(me, def.power) : 34;
    const cool = me.cd > 0 ? 1 - me.cd / full : 1;
    // Seules les touches utiles à cet instant ; toutes sont dans « Commandes ».
    const later = this.knows("retour");
    const close = !def && s.humans.some((x) => x.st !== Hs.Gone && x.st !== Hs.Guest && x.k !== Hk.Chien && Math.hypot(x.x - me.x, x.y - me.y) < 3);
    const key = [use, heavy, power_, me.duck, nap, s.gained >= s.goal, me.nap, close, this.learned.size, awake.join(), this.keys.device, this.keys.label("use"), this.keys.label("duck"), this.keys.label("power")].join("|");
    if (this.acts.dataset.key !== key) {
      this.acts.dataset.key = key;
      const act = (a: Action, text: string, cls: string, extra?: HTMLElement) => h("span", { class: `bern-act ${cls}` }, h("kbd", {}, this.keys.label(a)), text, extra ?? null);
      this.acts.replaceChildren(
        near || def || (home && s.night > 0 && !loaded) ? act("use", use + heavy, !def && !(near && reach.big) ? "ready" : "") : "",
        !(def || nap || me.duck) ? "" : act("duck", nap ? (napping && awake.length && s.crabs.length > 1 ? (awake.includes("") ? "garde pour finir la nuit" : `finir la nuit, on attend ${awake.join(", ")}`) : `${s.gained >= s.goal ? "finir la nuit" : "finir la nuit sans l'objectif"}${me.nap > 0 ? ` : ${Math.round(me.nap * 100)} %` : ""}`) : "se cacher", me.duck || nap ? "ready" : ""),
        !(later && (def || close)) ? "" : act("power", power_, verb ? "ready" : "", h("span", { class: "cool" }, h("i"))),
        def ? (this.knows("cacher") ? act("soft", "sans bruit", "") : "") : later ? act("signal", "repérer", "") : "",
      );
    }
    const bar = this.acts.querySelector<HTMLElement>(".cool i");
    if (bar) bar.style.transform = `scaleX(${Math.max(0, Math.min(1, cool)).toFixed(3)})`;
  }

  /** Où est la cible prioritaire la plus proche : une petite flèche et une distance, à côté de son portrait. */
  private whimPointer(s: Scene, me: Scene["crabs"][number] | undefined, night: boolean): void {
    let best = Infinity;
    let angle = 0;
    const at = this.stage!.crabs.at[this.slot];
    // Une flèche à la fois : chargé, c'est celle de la planque ; en repérage, celles des objets.
    if (me && at && night && !s.whimDone && me.shell < 0 && performance.now() > this.sniffUntil)
      for (const p of s.props) {
        if (!p || p.k !== s.whim || p.st === PropSt.Home) continue;
        const d = Math.hypot(p.x - at.x, p.y + at.z);
        if (d < best) (best = d), (angle = Math.atan2(p.y + at.z, p.x - at.x));
      }
    this.whimWay.hidden = !Number.isFinite(best) || best < 2;
    if (this.whimWay.hidden) return;
    (this.whimWay.firstElementChild as HTMLElement).style.transform = `rotate(${(-angle).toFixed(2)}rad)`;
    const text = `${Math.round(best)} m`;
    if (this.whimWay.lastElementChild!.textContent !== text) this.whimWay.lastElementChild!.textContent = text;
  }

  private sniff(s: Scene, me: Scene["crabs"][number] | undefined, now: number): void {
    const gone = me && me.shell < 0 && now < this.lostUntil ? s.props[this.lostProp] : undefined;
    const lostOne = gone && gone.st === PropSt.Rest ? [{ p: gone, i: this.lostProp, d: Math.hypot(gone.x - me!.x, gone.y - me!.y), v: 0 }] : [];
    const best = !me || now > this.sniffUntil || s.phase !== Phase.Night
      ? []
      : s.props
          .map((p, i) => ({ p, i, d: Math.hypot(p.x - me.x, p.y - me.y), v: 0 }))
          .filter((x) => x.p.st === PropSt.Rest && PROPS[x.p.k]!.size <= capacity(me, s.level, 0) + 1)
          .map((x) => ({ ...x, v: this.worth(s, x.i) }))
          .filter((x) => this.wayBack(s, { ...me, x: x.p.x, y: x.p.y }, PROPS[x.p.k]!.size, !!PROPS[x.p.k]!.wheels) + x.d / 5 < (s.phaseEnd - s.tick) / 60)
          .sort((a, b) => b.v / (b.d + 12) - a.v / (a.d + 12))
          .slice(0, 8);
    if (this.sniffed && !best.length && me) this.tell("rien", "Aucun objet à rapporter avant l'aube.", 3500);
    this.sniffed = false;
    const shown = [...lostOne, ...best.filter((x) => x.d > 6.5 && (x.i !== this.lostProp || !lostOne.length))].slice(0, this.sniffs.length);
    // Les noms des équipiers sont déjà posés : on ne s'écrit pas dessus.
    const taken: { x: number; y: number }[] = [...this.tagAt.values()];
    this.sniffs.forEach((el, i) => {
      const x = shown[i];
      el.hidden = !x;
      if (!x || !me) return;
      const def = PROPS[x.p.k]!;
      const m = this.stage!.project(x.p.x, def.h + 0.9, x.p.y, 84, true);
      el.classList.toggle("over", !m.off);
      if (m.x < 240 && m.y < 330 && s.crabs.length > 1) m.y = 330;
      while (taken.some((t) => Math.abs(t.x - m.x) < 190 && Math.abs(t.y - m.y) < 46)) m.y += 48;
      taken.push(m);
      el.style.transform = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px)`;
      (el.firstElementChild as HTMLElement).style.transform = `rotate(${(m.off ? -Math.atan2(x.p.y - me.y, x.p.x - me.x) : Math.PI / 2).toFixed(2)}rad)`;
      const text = typo(x.v ? `${def.name} : ${x.v}, à ${Math.round(x.d)} m` : `${def.name}, laissé${this.lostFem ? "e" : ""} à ${Math.round(x.d)} m`);
      if (el.lastElementChild!.textContent !== text) el.lastElementChild!.textContent = text;
    });
  }

  private watchers(s: Scene, me: Scene["crabs"][number] | undefined, night: boolean): void {
    let n = 0;
    if (me && night)
      for (const x of s.humans) {
        const hot = x.st === Hs.Chase || x.st === Hs.Grab;
        if (n >= this.eyes.length || x.who !== this.slot || (!hot && (x.gauge < 0.15 || x.st >= Hs.Chase)) || Math.hypot(x.x - me.x, x.y - me.y) > 20) continue;
        const m = this.stage!.project(x.x, 1.6, x.y, 40, true);
        if (!m.off) continue;
        const el = this.eyes[n++]!;
        el.hidden = false;
        el.classList.toggle("hot", hot);
        const mark = hot ? "!" : "?";
        if (el.textContent !== mark) el.textContent = mark;
        el.style.transform = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px)`;
      }
    for (let k = n; k < this.eyes.length; k++) this.eyes[k]!.hidden = true;
  }

  /** Flèche vers la planque quand on porte quelque chose et qu'il est hors de l'écran. */
  private pointing = -Math.PI / 2;
  private route = { at: 0, p: { x: 0, y: 0, total: 0 } };
  private wayHome(s: Scene, me: Scene["crabs"][number] | undefined, night: boolean): void {
    const at = this.stage!.crabs.at[this.slot];
    const far = me && night && me.shell >= 0 && at && this.stage!.project(NEST.x, 0.4, NEST.y, 40).off;
    this.way.hidden = !far;
    if (!far || !me) return;
    // La flèche suit les rues : elle vise le prochain tournant, pas la planque à travers les murs. Elle tourne
    // autour de mon crabe, là où je regarde déjà.
    if (this.route.at + 400 < performance.now()) this.route = { at: performance.now(), p: this.net!.wayTo(NEST.x, NEST.y + 2, 6) };
    const angle = Math.atan2(this.route.p.y - me.y, this.route.p.x - me.x);
    let turn = angle - this.pointing;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    this.pointing += turn * 0.18;
    const c = this.stage!.project(at.x, 0.3, -at.z, 0);
    const r = 96 + PROPS[s.props[me.shell]!.k]!.r * 26;
    this.way.style.transform = `translate(${(c.x + Math.cos(this.pointing) * r).toFixed(1)}px, ${(c.y - Math.sin(this.pointing) * r * 0.86).toFixed(1)}px)`;
    (this.way.firstElementChild as HTMLElement).style.transform = `rotate(${(-this.pointing).toFixed(3)}rad)`;
    const text = `planque, ${Math.round(this.route.p.total)} m`;
    const label = this.way.lastElementChild!;
    if (label.textContent !== text) label.textContent = text;
  }

  private readonly tagAt = new Map<number, { x: number; y: number }>();
  private nameTags(s: Scene): void {
    if (s.crabs.length < 2) return;
    for (const c of s.crabs) {
      if (c.slot === this.slot) continue;
      const p = this.view!.players[c.slot]!;
      let el = this.tags.get(c.slot);
      if (!el) {
        el = h("div", { class: "bern-tag" }, h("i"), h("span", {}, p.name));
        el.style.color = `#${p.color.toString(16).padStart(6, "0")}`;
        this.tags.set(c.slot, el);
        this.hud.append(el);
      }
      const at = this.stage!.crabs.at[c.slot];
      if (!at) continue;
      const m = this.stage!.project(at.x, at.y + 1.15, -at.z, 26, true);
      // Là où l'on me voit, pas là où les règles me rangent : en vol, les deux diffèrent.
      const me = this.stage!.crabs.at[this.slot];
      // La liste des joueurs occupe ce coin.
      if (m.off && m.x < 240 && m.y < 330) m.y = 330;
      this.tagAt.set(c.slot, m);
      // Hors de l'écran : où il est, à combien, et ce qu'il porte.
      const text = m.off && me ? `${p.name}, ${Math.round(Math.hypot(at.x - me.x, at.z - me.z))} m${c.shell >= 0 ? `, ${PROPS[s.props[c.shell]!.k]!.name.toLowerCase()}` : ""}` : p.name;
      const label = el.lastElementChild as HTMLElement;
      if (label.textContent !== text) label.textContent = text;
      const arrow = el.firstElementChild as HTMLElement;
      arrow.hidden = !m.off;
      if (m.off && me) arrow.style.transform = `rotate(${(-Math.atan2(me.z - at.z, at.x - me.x)).toFixed(2)}rad)`;
      el.style.transform = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }

  private steps(me: Scene["crabs"][number] | undefined, now: number): void {
    if (!me) return;
    if (me.duck && !this.wasDuck && me.shell >= 0) say.duck(this.latest!.props[me.shell]?.k ?? 0);
    this.wasDuck = me.duck;
    const v = Math.hypot(me.vx, me.vy);
    if (v < 0.5 || now < this.stepAt) return;
    this.stepAt = now + 420 / Math.max(1.5, v);
    say.step(me.shell >= 0 ? PROPS[this.latest!.props[me.shell]!.k]!.size : 0, v < 2.4);
  }

  private renderWhim(s: Scene): void {
    const def = PROPS[s.whim];
    const key = `${s.night}:${s.whim}:${s.whimDone}`;
    if (!def || this.whim.dataset.key === key) return;
    this.whim.dataset.key = key;
    this.whim.classList.toggle("done", s.whimDone);
    this.whim.replaceChildren(h("div", {}, "Cible prioritaire", h("b", {}, def.name), s.whimDone ? "butin doublé" : "butin ×2", s.whimDone ? null : this.whimWay));
    const thumb = this.stage?.thumbs[s.whim];
    if (thumb) this.whim.append(copy(thumb));
  }

  private renderCrew(): void {
    const v = this.view!;
    if (v.players.length < 2) return;
    this.crew.replaceChildren(...v.players.map((p) => h("li", {}, dot(p.color), h("span", {}, p.name), p.away ? h("span", { class: "what" }, "absent") : null)));
  }

  /** « +12 » qui monte de la planque. */
  private gain(k: number, n: number, guest: boolean): void {
    const el = this.gains.shift()!;
    this.gains.push(el);
    el.textContent = typo(`${PROPS[k]!.name} : +${n}${guest ? ", passager compris" : ""}`);
    const m = this.stage?.project(NEST.x, 1.4, NEST.y, 90) ?? { x: 0, y: 0 };
    el.style.left = `${m.x}px`;
    el.style.top = `${m.y}px`;
    el.style.translate = "-50% 0";
    el.classList.remove("go");
    void el.offsetWidth;
    el.classList.add("go");
  }

  // --- Entre deux nuits ---------------------------------------------------------------------------------------------------

  private pick(n: number): void {
    if (this.choice || n > (this.view?.offers.length ?? 0)) return;
    this.choice = n;
    say.leave();
    this.renderMoult();
  }

  private renderMoult(): void {
    const v = this.view!;
    const last = v.results.at(-1);
    const open = !v.ended && v.results.length > v.night && !!last;
    if (!open) {
      this.moult.hidden = true;
      this.moult.dataset.key = "";
      return;
    }
    const picked = this.choice || (this.slot >= 0 ? v.picks[this.slot]! : 0);
    const waiting = v.players.filter((p) => !p.away && !v.picks[p.slot] && !(p.slot === this.slot && picked)).map((p) => p.name);
    const key = `${v.night}|${picked}|${waiting.join()}|${v.offers.join()}|${this.keys.device}|${this.dawnLost}`;
    if (this.moult.dataset.key === key) return;
    this.moult.dataset.key = key;
    const ok = last.gained >= last.goal;
    this.moult.replaceChildren(
      h("h1", {}, ok ? `Objectif atteint, ${stars(starsOf(last))}` : "Objectif manqué"),
      h("p", {}, `Butin de la nuit : ${last.gained}, objectif : ${last.goal}. ${this.dawnLost}${ok ? "" : "Le prochain objectif sera plus bas. "}${v.offers.length ? "Choisis une amélioration." : ""}`),
      h(
        "div",
        { class: "bern-cards" },
        ...v.offers.map((m, i) => h("button", { class: `bern-card${picked === i + 1 ? " picked" : ""}`, attrs: { disabled: !!picked }, on: { click: () => this.pick(i + 1) } }, h("strong", {}, MUES[m]!.name), h("span", {}, MUES[m]!.text), h("kbd", {}, this.keys.device === "manette" ? ["X", "A", "B"][i]! : String(i + 1)))),
      ),
      h("p", { class: "count" }),
      h("p", {}, picked && waiting.length ? `On attend ${waiting.join(", ")}.` : "\u00a0"),
    );
    this.moult.hidden = false;
  }

  // --- La fin -----------------------------------------------------------------------------------------------------

  private renderEnd(): void {
    const v = this.view!;
    if (!v.ended) return;
    if (!this.endBox.hidden) return;
    say.over();
    this.tell("", "", 0);
    this.acts.hidden = true;
    const won = v.results.filter((r) => r.gained >= r.goal).length;
    const title = won === v.results.length ? "Casse réussi" : won > 0 ? "Casse partiel" : "Casse raté";
    const bestKey = `${v.players.length}:${v.nights}:${v.nightSec}`;
    const best = read<Record<string, number>>(BEST, {});
    const record = this.slot >= 0 && v.ended.total > (best[bestKey] ?? 0);
    if (record) localStorage.setItem(BEST, JSON.stringify({ ...best, [bestKey]: v.ended.total }));
    const known = new Set(read<string[]>(ALBUM, []));
    const got = new Set(v.loot.map((l) => PROPS[l.k]!.id));
    const fresh = new Set([...got].filter((id) => !known.has(id)));
    this.album = new Set([...known, ...got]);
    if (this.slot >= 0) localStorage.setItem(ALBUM, JSON.stringify([...this.album]));
    const solo = v.players.length === 1;
    const thumbs = this.stage?.thumbs ?? [];
    this.endBox.replaceChildren(
      h(
        "div",
        { class: "bern-end" },
        h("h1", {}, title),
        h("div", {}, h("div", { class: "big" }, v.ended.total.toLocaleString("fr-FR")), h("p", {}, `de butin. Objectifs atteints : ${won} sur ${v.results.length}. Étoiles : ${v.results.reduce((n, r) => n + starsOf(r), 0)} sur ${v.results.length * 3}. ${record ? "Nouveau record." : best[bestKey] ? `Record : ${best[bestKey]}.` : ""}`)),
        h("ol", { class: "crew" }, ...[...v.players].sort((a, b) => v.ended!.families[b.slot]! - v.ended!.families[a.slot]!).map((p) => h("li", {}, dot(p.color), h("strong", {}, p.name), h("span", {}, `${v.ended!.families[p.slot]}`), h("span", { class: "why" }, v.ended!.titles[p.slot]!)))),
        this.deps.isHost()
          ? h(
              "div",
              { class: "row" },
              solo ? h("button", { class: "btn primary", on: { click: () => (this.deps.client.act({ t: "room.end" }), this.deps.client.act({ t: "room.start" })) } }, "Rejouer") : null,
              h("button", { class: solo ? "btn" : "btn primary", attrs: { "data-back": true }, on: { click: () => this.deps.client.act({ t: "room.end" }) } }, "Retour à la salle"),
            )
          : h("p", { class: "muted" }, "L'hôte peut relancer une partie depuis la salle."),
        h("div", {}, h("p", {}, `Catalogue : ${this.album.size} objets volés sur ${PROPS.length}${fresh.size ? `, dont ${fresh.size} nouveau${fresh.size > 1 ? "x" : ""}` : ""}`), h("ul", { class: "album" }, ...PROPS.map((p, k) => h("li", { class: `${this.album!.has(p.id) ? "got" : ""}${fresh.has(p.id) ? " new" : ""}`, attrs: { title: this.album!.has(p.id) ? p.name : "Pas encore volé" } }, thumbs[k] ? copy(thumbs[k]!) : h("span", {}, "?"))))),
      ),
    );
    this.endBox.hidden = false;
    this.hud.hidden = true;
    this.moult.hidden = true;
  }

  // --- Menu -------------------------------------------------------------------------------------------------------

  private openMenu(): void {
    if (this.closeMenu || this.view?.ended) return;
    this.release();
    const solo = this.view?.players.length === 1;
    // Seul, ouvrir le menu met la nuit en pause. À plusieurs, elle continue.
    if (solo && !this.deps.client.state.room?.paused) this.deps.client.act({ t: "room.pause", paused: true });
    const music = h("button", { class: "btn", attrs: { type: "button" } }, this.sneak.on ? "Musique activée" : "Musique coupée");
    music.addEventListener("click", () => (music.textContent = this.sneak.toggle() ? "Musique activée" : "Musique coupée"));
    const now = h("p", { class: "muted small" });
    const quality = () => (now.textContent = `Qualité 3D${qualityPref.get() === "auto" ? " : s'adapte à la machine" : ""}. En ce moment : ${this.stage?.qualityName ?? "haute"}.`);
    quality();
    const close = modal(this.el, "wide", [
      h("h2", {}, "Commandes"),
      h(
        "ul",
        { class: "bern-how" },
        h("li", {}, "Vole des objets et rapporte-les à la planque. Plus c'est gros, plus ça rapporte."),
        h("li", {}, "Quand on te regarde, cache-toi : immobile, tu passes pour un objet. Dans l'ombre, on te voit deux fois moins."),
        h("li", {}, "Repéré, sors de sa vue, sers-toi du pouvoir de l'objet ou lâche-le. Attrapé, tu perds l'objet et tu repars de la planque."),
        h("li", {}, "À plusieurs, on porte plus lourd et plus vite. Chaque équipier compte pour un niveau de plus."),
        h("li", {}, "Le bruit et les poursuites font monter l'alerte. À trois barres, un vigile de plus arrive."),
        h("li", {}, "À l'aube, ce qui n'est pas à la planque est perdu."),
      ),
      this.keys.editor(() => delete this.acts.dataset.key, (why) => this.deps.toast(why)),
      h("p", { class: "muted small" }, "Clique une case, puis presse la touche ou le bouton de souris voulu. Clic droit maintenu : marcher vers la souris. Molette : zoom."),
      h("div", { class: "row wrap" }, segmented(["auto", "haute", "moyenne", "basse"] as const, qualityPref.get(), (q) => (qualityPref.set(q), this.stage?.applyQuality(), quality())), music),
      now,
      h("div", { class: "row end" }, h("button", { class: "btn primary", on: { click: () => close() } }, "Reprendre")),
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
    const close = modal(this.el, "", [
      h("h2", {}, "Quitter la partie ?"),
      h("p", {}, this.view?.ended || this.slot < 0 ? "Tu retournes à l'accueil." : this.view?.players.length === 1 ? "La partie s'arrête et le butin est perdu." : "Les autres continuent sans toi."),
      h("div", { class: "row end" }, h("button", { class: "btn", on: { click: () => close() } }, "Rester"), h("button", { class: "btn danger", on: { click: () => this.deps.client.act({ t: "room.leave" }) } }, "Quitter")),
    ], () => (this.quitting = false));
  }
  private quitting = false;

  // --- Divers ---------------------------------------------------------------------------------------------------------

  private robotView(s: Scene) {
    const me = this.net!.local!;
    return { city: this.net!.city, broken: s.broken, limit: s.limit, level: s.level, me, props: s.props, humans: s.humans, left: s.phaseEnd - s.tick, whim: s.whim, mates: s.crabs, offers: s.phase === Phase.Moult && !this.view!.picks[this.slot] ? this.view!.offers.length : 0 };
  }

  /** Prise pour les parcours de test et le showcase (?debug). */
  private expose(): void {
    Object.assign(window, {
      __bernards: {
        slot: () => this.slot,
        scene: () => this.latest,
        local: () => this.net?.local ?? null,
        corrections: () => this.net?.corrections.slice() ?? [],
        view: () => this.view,
        stage: () => this.stage,
        autopilot: (on: boolean) => (this.robot = on ? new Robot(new Rng(Date.now() | 0)) : null),
        mue: (id: string) => hasMue(this.net?.local?.mues ?? 0, id),
        factor: crowdFactor,
      },
    });
  }

  update(_s: ClientState): void {}

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    clearInterval(this.timer);
    this.closeMenu?.();
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
    window.removeEventListener("blur", this.release);
    window.removeEventListener("mouseup", this.onMouse);
    window.removeEventListener("mousemove", this.onMove);
    for (const u of this.unsub) u();
    this.stage?.destroy();
    this.stage = null;
    this.net = null;
    if (location.search.includes("debug")) delete (window as unknown as { __bernards?: unknown }).__bernards;
  }
}

function copy(src: HTMLCanvasElement): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = src.width;
  c.height = src.height;
  c.getContext("2d")!.drawImage(src, 0, 0);
  return c;
}
