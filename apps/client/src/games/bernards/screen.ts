import "./bernards.css";
import {
  BernardsClient,
  CrabSt,
  DAWN_TICKS,
  FAMILIES,
  HUMAN_NAMES,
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
  ZONE_NAMES,
  capacity,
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
import { ACTIONS, ACTION_NAMES, Keys, type Action } from "./keys.js";
import { Sneak, hear, say } from "./sounds.js";
import type { Stage } from "./stage.js";

/*
 * L'écran des Bernards : touches, boucle de gestes à pas fixe, interface. Les règles se découvrent en
 * jouant : une phrase à la fois, au moment où elle sert, et plus jamais ensuite.
 */

const SEEN = "tripot.bernards.appris";
const ALBUM = "tripot.bernards.album";
const BEST = "tripot.bernards.record";
const EVENT_TEXT: Record<Scene["event"], string> = {
  calme: "",
  orage: "Orage : quand ça gronde, l'éclair arrive et tout se voit.",
  panne: "Panne de courant : on y voit moins, eux aussi.",
  braderie: "Grande braderie : il y a des objets partout.",
  fete: "Fête de quartier : quand la musique part, tout le monde danse.",
};

const read = <T>(key: string, fallback: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
};

/** Texte où `[action]` devient une touche dessinée. */
function rich(el: HTMLElement, text: string, keys: Keys): void {
  clear(el);
  for (const bit of typo(text).split(/(\[\w+\])/)) {
    const a = /^\[(\w+)\]$/.exec(bit)?.[1];
    if (a === "move") for (const k of ["up", "left", "down", "right"] as const) el.append(h("kbd", {}, keys.label(k)));
    else if (a) el.append(h("kbd", {}, keys.label(a as Action)));
    else el.append(bit);
  }
}

export class BernardsScreen implements GameScreen {
  readonly el: HTMLElement;
  private readonly host = h("div", { class: "bern-stage" });
  private readonly alarm = h("div", { class: "bern-alarm" });
  private readonly total = h("strong", {}, "0");
  private readonly growBar = h("i");
  private readonly growText = h("p");
  private readonly goalText = h("p", { class: "goal" });
  private readonly clock = h("strong");
  private readonly clockText = h("p");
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
  /** Le flair : les meilleures prises du moment, quelques secondes. */
  private readonly sniffs = Array.from({ length: 3 }, () => h("div", { class: "bern-way sniff", attrs: { hidden: true } }, h("i"), h("span")));
  private sniffUntil = 0;
  private readonly tags = new Map<number, HTMLElement>();
  private readonly hud: HTMLElement;

  private readonly keys = new Keys();
  private readonly held = new Set<Action>();
  /** Touches enfoncées depuis le dernier tick : un appui très bref compte quand même. */
  private readonly tapped = new Set<Action>();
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
  private readonly unsub: (() => void)[] = [];
  private destroyed = false;
  private readonly sneak = new Sneak();
  private closeMenu: (() => void) | null = null;
  private capture: ((code: string) => void) | null = null;
  private robot: Robot | null = null;

  private readonly learned = new Set(read<string[]>(SEEN, []));
  private tipKey = "";
  private tipUntil = 0;
  private hidFor = 0;
  private stepAt = 0;
  private wasDuck = 0;
  private lastDoubt = 0;
  private hudKey = "";
  private shownTotal = -1;
  private album: Set<string> | null = null;

  constructor(private readonly deps: GameScreenDeps) {
    this.hud = h(
      "div",
      {},
      h("div", { class: "bern-score" }, this.total, h("p", {}, "familles relogées"), h("div", { class: "grow" }, this.growBar), this.growText, this.goalText),
      h("div", { class: "bern-clock" }, this.clock, this.clockText),
      this.whim,
      h("button", { class: "bern-menu-btn", on: { click: () => this.openMenu() } }, "Menu (Échap)"),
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
      if (l.by !== this.slot) this.gain(v, l.k, l.guest);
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
    this.raf = requestAnimationFrame(this.frame);
    // Gestes à 60 par seconde, sur une minuterie à part : la cadence d'affichage n'y change rien.
    this.lastTick = performance.now();
    this.timer = window.setInterval(this.tick, 4);
    if (location.search.includes("debug")) this.expose();
  }

  // --- Entrées --------------------------------------------------------------------------------------------

  private press(a: Action, down: boolean): void {
    if (down) {
      if (!this.held.has(a)) this.tapped.add(a);
      this.held.add(a);
    } else this.held.delete(a);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement) return;
    const down = e.type === "keydown";
    if (this.capture) {
      if (down) {
        e.preventDefault();
        e.stopPropagation();
        this.capture(e.code);
      }
      return;
    }
    if (e.code === "Escape") {
      if (down && !e.repeat) this.closeMenu ? this.closeMenu() : this.openMenu();
      return;
    }
    if (down && !this.moult.hidden && /^(Digit|Numpad)[123]$/.test(e.code)) return this.pick(Number(e.code.slice(-1)));
    const a = this.keys.actionOf(e.code);
    if (!a || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    this.press(a, down);
  };

  private readonly onMouse = (e: MouseEvent): void => {
    const down = e.type === "mousedown";
    const code = `Mouse${e.button}`;
    if (down && this.capture) {
      this.capture(code);
      return;
    }
    const a = this.keys.actionOf(code);
    if (a) this.press(a, down);
    else if (e.button === 2) this.mouse.walk = down;
  };

  private readonly onMove = (e: MouseEvent): void => {
    this.mouse.x = e.clientX;
    this.mouse.y = e.clientY;
    this.mouse.seen = true;
  };
  private readonly noMenu = (e: Event): void => e.preventDefault();
  private readonly onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    if (this.stage) this.stage.zoom = Math.max(0.72, Math.min(1.35, this.stage.zoom * (e.deltaY > 0 ? 1.07 : 0.935)));
  };
  private readonly release = (): void => {
    this.held.clear();
    this.tapped.clear();
    this.mouse.walk = false;
  };

  private readInput(): Input {
    const on = (a: Action) => this.held.has(a) || this.tapped.has(a);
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
    const moving = dx !== 0 || dy !== 0;
    const dir = moving ? toTurn(Math.atan2(dy, dx)) : 0;
    const input: Input = {
      b: (moving ? Key.Move : 0) | (on("soft") ? Key.Soft : 0) | (on("duck") ? Key.Duck : 0) | (on("use") ? Key.Use : 0) | (on("power") ? Key.Power : 0) | (on("signal") ? Key.Signal : 0),
      dir,
      aim: this.mouse.seen ? this.aim : moving ? dir : toTurn(me?.face ?? 0),
      choice: this.choice,
    };
    this.tapped.clear();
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
    const net = this.net;
    const stage = this.stage;
    if (!net || !stage) return;
    const s = net.scene(performance.now(), Math.min(1, this.acc / TICK_MS));
    if (!s) return;
    this.latest = s;
    const reach = net.reachable();
    stage.frame(s, now, dt, reach, net.serverTick(performance.now()));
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
        say.enter(k);
        this.learn("objet");
        break;
      case "leave":
        say.leave();
        break;
      case "toobig":
        say.tooBig();
        this.tell("gros", `Trop lourd pour toi : ${PROPS[k]!.the}. ${this.growth(s)}`, 2600);
        break;
      case "home": {
        const guest = (s.props[e.n]?.guest ?? -1) >= 0;
        say.home(FAMILIES[PROPS[k]!.size]!);
        if (this.view) this.gain(this.view, k, guest);
        this.learn("retour");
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
      case "signal":
        say.signal();
        this.sniffUntil = now + 6000;
        this.learn("flair");
        break;
    }
  }

  private onEvent(e: GameEvent, s: Scene, now: number): void {
    this.stage!.play(e, s, now);
    const me = s.crabs[this.slot] ?? s.crabs[0]!;
    const byCrab = ["enter", "leave", "home", "power", "pinch", "bump", "signal", "crush", "splash", "toobig"].includes(e.e);
    const src = byCrab ? s.crabs[e.h] : s.humans[e.h];
    const near = src ? Math.max(0, 1 - Math.hypot(src.x - me.x, src.y - me.y) / 22) : 1;
    if (byCrab && e.h !== this.slot) {
      const k = s.props[e.n]?.k ?? 0;
      if (near > 0.3 && e.e === "power") say.power(k);
      else if (near > 0.3 && e.e === "signal") say.signal();
      else if (near > 0.3 && e.e === "enter") say.duck(k);
    }
    hear(e, near);
    const mine = e.n === this.slot;
    if (e.e === "caught" && mine) this.tell("pris", `${HUMAN_NAMES[s.humans[e.h]?.k ?? 0]} t'a attrapé. Au canal !`, 5200, "hot");
    else if (e.e === "miss" && mine) this.tell("rate", "Raté.", 1100);
    else if (e.e === "slippery" && mine) this.tell("savon", "Ça glisse !", 1500);
    else if (e.e === "grow") {
      say.grow();
      this.tell("grandir", `Vous grandissez ! ${["", "", "Une télé", "Un frigo", "Un piano", "Une voiture"][s.level] ?? "Tout"} ne vous fait plus peur.`, 4200);
    } else if (e.e === "patrol") this.tell("patrouille", "Trop de bruit : un vigile de plus.", 2600);
    else if (e.e === "dawn") say.dawn();
  }

  // --- Interface ----------------------------------------------------------------------------------------------

  private growth(s: Scene): string {
    const n = levelAt(s.level + 1, s.crabs.length);
    return Number.isFinite(n) ? ((k) => `Encore ${k} famille${k > 1 ? "s" : ""} pour grandir.`)(Math.max(1, n - s.total)) : "";
  }

  private learn(what: string): void {
    if (this.learned.has(what)) return;
    this.learned.add(what);
    localStorage.setItem(SEEN, JSON.stringify([...this.learned]));
  }

  /** Une phrase, un moment. Les conseils permanents ont une durée nulle : ils restent tant qu'ils servent. */
  private tell(key: string, text: string, ms: number, cls = ""): void {
    this.tipUntil = ms ? performance.now() + ms : 0;
    if (this.tipKey === key) return;
    this.tipKey = key;
    this.tip.className = `bern-tip ${cls}`;
    rich(this.tip, text, this.keys);
    this.tip.hidden = !text;
  }

  private tellNight(): void {
    const v = this.view!;
    const place = v.night < 3 ? ZONE_NAMES[v.night]! : "Toute la ville";
    window.setTimeout(() => {
      const event = this.latest ? EVENT_TEXT[this.latest.event] : "";
      if (!this.destroyed) this.tell(`nuit${v.night}`, `${place} est ouvert. ${event}`, 5200);
    }, 700);
  }

  private interface(s: Scene, now: number, reach: { i: number; big: boolean }): void {
    const me = s.crabs[this.slot];
    const net = this.net!;
    const night = s.phase === Phase.Night;

    if (s.total !== this.shownTotal) {
      if (this.shownTotal >= 0) {
        this.total.classList.add("bump");
        window.setTimeout(() => this.total.classList.remove("bump"), 380);
      }
      this.shownTotal = s.total;
      this.total.textContent = s.total.toLocaleString("fr-FR");
      const from = levelAt(s.level, s.crabs.length);
      const to = levelAt(s.level + 1, s.crabs.length);
      this.growBar.style.transform = `scaleX(${Number.isFinite(to) ? Math.min(1, (s.total - from) / (to - from)) : 1})`;
      this.growText.textContent = this.growth(s) || "Vous portez tout, voitures comprises.";
    }
    // En pause, l'horloge du serveur ne bouge plus : la nôtre non plus.
    const clock = this.deps.client.state.room?.paused ? net.lastTick : net.serverTick(performance.now());
    const left = Math.max(0, Math.ceil((s.phaseEnd - clock) / 60));
    const key = `${s.night}|${s.gained}|${s.goal}|${left}|${s.whim}|${s.whimDone}|${s.phase}`;
    if (key !== this.hudKey) {
      this.hudKey = key;
      const done = s.gained >= s.goal;
      this.goalText.textContent = `Nuit ${s.night + 1} sur ${this.view!.nights} : ${s.gained} sur ${s.goal}${done ? ", objectif atteint" : ""}`;
      this.goalText.classList.toggle("done", done);
      this.clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
      this.clock.classList.toggle("late", night && left * 60 <= DAWN_TICKS);
      this.clockText.textContent = night ? (left * 60 <= DAWN_TICKS ? "le jour se lève, rentrez !" : "avant l'aube") : "avant la nuit";
      this.renderWhim(s);
      const n = this.moult.querySelector(".count");
      if (n) n.textContent = `La nuit tombe dans ${left} s.`;
    }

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

    this.watchers(s, me, night);
    this.whimPointer(s, me, night);
    this.sniff(s, me, now);
    this.wayHome(s, me, night);
    this.nameTags(s);
    this.actions(s, me, night, reach);
    this.steps(me, now);
    if (me) this.advise(s, me, now, doubt, chased, chaser);
  }

  /** La bonne phrase au bon moment. */
  private advise(s: Scene, me: NonNullable<Scene["crabs"][number]>, now: number, doubt: number, chased: boolean, chaser: number): void {
    if (this.tipUntil && now < this.tipUntil) return;
    const say_ = (key: string, text: string, cls = "") => this.tell(key, text, 0, cls);
    if (s.phase !== Phase.Night) return say_("", "");
    this.hidFor = me.duck && (doubt > 0.05 || this.hidFor > 0) ? this.hidFor + 1 : 0;
    if (this.hidFor > 50) this.learn("cacher");
    if (me.st === CrabSt.Carried) return say_("emporte", "On te range. [use] pour sauter.", "warn");
    if (chased && me.shell >= 0 && !this.learned.has("fuir")) {
      if (chaser > 13) this.learn("fuir");
      return say_("fuir", "Il t'a reconnu ! Sors de sa vue, ou lâche tout avec [use].", "hot");
    }
    if (doubt > 0.18 && me.shell >= 0 && !me.duck && !this.learned.has("cacher")) return say_("cacher", "On te regarde : rentre ! [duck]", "warn");
    if (me.duck && me.shell >= 0 && this.hidFor > 0 && this.hidFor < 400 && !this.learned.has("immobile")) {
      if (this.hidFor > 120) this.learn("immobile");
      return say_("immobile", "Immobile, tu n'es qu'un objet. Attends qu'il se détourne.", "warn");
    }
    if (doubt > 0.1 && me.shell >= 0 && !me.duck && this.learned.has("immobile") && !this.learned.has("doux")) {
      if (Math.hypot(me.vx, me.vy) < 2.4) this.learn("doux");
      return say_("doux", "Garde [soft] pour marcher doucement : on te remarque bien moins.", "warn");
    }
    if (me.shell < 0 && !this.learned.has("objet")) return say_("objet", "Tu n'as plus de coquille. Trouve un objet [move] et installe-toi [use].");
    if (me.shell >= 0 && !this.learned.has("retour")) return say_("retour", "Parfait. Rapporte ça à l'égout, tout le monde a besoin d'un toit.");
    if (me.shell >= 0 && me.cd === 0 && !this.learned.has("pouvoir") && this.learned.has("retour")) return say_("pouvoir", `Chaque objet a son pouvoir. ${PROPS[s.props[me.shell]!.k]!.name} : ${POWERS[PROPS[s.props[me.shell]!.k]!.power].name.toLowerCase()} [power].`);
    if (me.shell < 0 && this.learned.has("retour") && !this.learned.has("flair")) return say_("flair", "[signal] : flaire les meilleures prises du quartier.");
    if (me.shell < 0 && this.learned.has("flair") && !this.learned.has("pincer") && s.humans.some((x) => x.st < Hs.Down && x.k !== Hk.Chien && Math.hypot(x.x - me.x, x.y - me.y) < 2.6)) return say_("pincer", "Pince-lui la cheville [power] : il saute sur un pied et lâche tout.");
    say_("", "");
  }

  private actions(s: Scene, me: Scene["crabs"][number] | undefined, night: boolean, reach: { i: number; big: boolean }): void {
    this.acts.hidden = !night || !me;
    if (!me || !night) return;
    const def = me.shell >= 0 ? PROPS[s.props[me.shell]!.k]! : null;
    const near = reach.i >= 0 ? PROPS[s.props[reach.i]!.k]! : null;
    const use = def ? "sortir" : near ? (reach.big ? `trop lourd : ${near.the}` : `s'installer dans ${near.the}`) : "s'installer";
    const worth = near ? FAMILIES[near.size]! * (s.props[reach.i]!.k === s.whim && !s.whimDone ? 3 : 1) : 0;
    const heavy = near ? ` (${worth} famille${worth > 1 ? "s" : ""}${!reach.big && near.size > capacity(me, s.level, 0) ? ", lourd" : ""})` : "";
    const power = def ? POWERS[def.power].name.toLowerCase() : "pincer";
    const full = def ? cooldownOf(me, def.power) : 34;
    const cool = me.cd > 0 ? 1 - me.cd / full : 1;
    const key = [use, heavy, power, me.duck, this.keys.label("use"), this.keys.label("duck"), this.keys.label("power")].join("|");
    if (this.acts.dataset.key !== key) {
      this.acts.dataset.key = key;
      const act = (a: Action, text: string, cls: string, extra?: HTMLElement) => h("span", { class: `bern-act ${cls}` }, h("kbd", {}, this.keys.label(a)), text, extra ?? null);
      this.acts.replaceChildren(
        act("use", use + heavy, near && !def && !reach.big ? "ready" : def ? "" : "off"),
        act("duck", def ? "rentrer" : "se tasser", me.duck ? "ready" : ""),
        act("power", power, "", h("span", { class: "cool" }, h("i"))),
        def ? act("soft", "doucement", "") : act("signal", "flairer", ""),
      );
    }
    const bar = this.acts.querySelector<HTMLElement>(".cool i");
    if (bar) bar.style.transform = `scaleX(${Math.max(0, Math.min(1, cool)).toFixed(3)})`;
  }

  /** Où est le caprice le plus proche : une petite flèche et une distance, à côté de son portrait. */
  private whimPointer(s: Scene, me: Scene["crabs"][number] | undefined, night: boolean): void {
    let best = Infinity;
    let angle = 0;
    if (me && night && !s.whimDone)
      for (const p of s.props) {
        if (!p || p.k !== s.whim || p.st === PropSt.Home) continue;
        const d = Math.hypot(p.x - me.x, p.y - me.y);
        if (d < best) (best = d), (angle = Math.atan2(p.y - me.y, p.x - me.x));
      }
    this.whimWay.hidden = !Number.isFinite(best) || best < 2;
    if (this.whimWay.hidden) return;
    (this.whimWay.firstElementChild as HTMLElement).style.transform = `rotate(${(-angle).toFixed(2)}rad)`;
    const text = `${Math.round(best)} m`;
    if (this.whimWay.lastElementChild!.textContent !== text) this.whimWay.lastElementChild!.textContent = text;
  }

  private sniff(s: Scene, me: Scene["crabs"][number] | undefined, now: number): void {
    const best = !me || now > this.sniffUntil || s.phase !== Phase.Night
      ? []
      : s.props
          .filter((p) => p && p.st === PropSt.Rest && PROPS[p.k]!.size <= capacity(me, s.level, 0) + 1)
          .map((p) => ({ p, d: Math.hypot(p.x - me.x, p.y - me.y) }))
          .filter((x) => x.d > 3)
          .sort((a, b) => FAMILIES[PROPS[b.p.k]!.size]! / (b.d + 12) - FAMILIES[PROPS[a.p.k]!.size]! / (a.d + 12))
          .slice(0, this.sniffs.length);
    this.sniffs.forEach((el, i) => {
      const x = best[i];
      el.hidden = !x;
      if (!x || !me) return;
      const def = PROPS[x.p.k]!;
      const m = this.stage!.project(x.p.x, def.h, x.p.y, 84);
      el.style.transform = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px)`;
      (el.firstElementChild as HTMLElement).style.transform = `rotate(${(m.off ? -Math.atan2(x.p.y - me.y, x.p.x - me.x) : Math.PI / 2).toFixed(2)}rad)`;
      const text = typo(`${def.name} : ${FAMILIES[def.size]}, à ${Math.round(x.d)} m`);
      if (el.lastElementChild!.textContent !== text) el.lastElementChild!.textContent = text;
    });
  }

  private watchers(s: Scene, me: Scene["crabs"][number] | undefined, night: boolean): void {
    let n = 0;
    if (me && night)
      for (const x of s.humans) {
        const hot = x.st === Hs.Chase || x.st === Hs.Grab;
        if (n >= this.eyes.length || x.who !== this.slot || (!hot && (x.gauge < 0.15 || x.st >= Hs.Chase)) || Math.hypot(x.x - me.x, x.y - me.y) > 20) continue;
        const m = this.stage!.project(x.x, 1.6, x.y, 40);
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

  /** Flèche vers l'égout quand on porte quelque chose et qu'il est hors de l'écran. */
  private wayHome(s: Scene, me: Scene["crabs"][number] | undefined, night: boolean): void {
    const m = me && night && me.shell >= 0 ? this.stage!.project(NEST.x, 0.4, NEST.y, 70) : null;
    this.way.hidden = !m?.off;
    if (!m?.off || !me) return;
    const angle = Math.atan2(NEST.y - me.y, NEST.x - me.x);
    this.way.style.transform = `translate(${m.x.toFixed(1)}px, ${Math.min(m.y, this.host.clientHeight - 150).toFixed(1)}px)`;
    (this.way.firstElementChild as HTMLElement).style.transform = `rotate(${(-angle).toFixed(3)}rad)`;
    const text = `l'égout, ${Math.round(Math.hypot(me.x - NEST.x, me.y - NEST.y))} m`;
    const label = this.way.lastElementChild!;
    if (label.textContent !== text) label.textContent = text;
    void s;
  }

  private nameTags(s: Scene): void {
    if (s.crabs.length < 2) return;
    for (const c of s.crabs) {
      if (c.slot === this.slot) continue;
      const p = this.view!.players[c.slot]!;
      let el = this.tags.get(c.slot);
      if (!el) {
        el = h("div", { class: "bern-tag" }, p.name);
        el.style.color = `#${p.color.toString(16).padStart(6, "0")}`;
        this.tags.set(c.slot, el);
        this.hud.append(el);
      }
      const at = this.stage!.crabs.at[c.slot];
      if (!at) continue;
      const m = this.stage!.project(at.x, at.y + 0.55, -at.z, 26);
      el.style.transform = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px) translate(-50%, -100%)`;
      el.style.opacity = m.off ? "0.75" : "1";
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
    this.whim.replaceChildren(h("div", {}, "Caprice de Mamie", h("b", {}, def.name), s.whimDone ? "elle est ravie" : "compte triple", s.whimDone ? null : this.whimWay));
    const thumb = this.stage?.thumbs[s.whim];
    if (thumb) this.whim.append(copy(thumb));
  }

  private renderCrew(): void {
    const v = this.view!;
    if (v.players.length < 2) return;
    this.crew.replaceChildren(...v.players.map((p) => h("li", {}, dot(p.color), h("span", {}, p.name), p.away ? h("span", { class: "what" }, "absent") : null)));
  }

  /** « +12 » qui monte de l'égout. */
  private gain(v: BernardsView, k: number, guest: boolean): void {
    const el = this.gains.shift()!;
    this.gains.push(el);
    el.textContent = typo(`${PROPS[k]!.name} : +${FAMILIES[PROPS[k]!.size]}${guest ? ", avec un voisin" : ""}`);
    const m = this.stage?.project(NEST.x, 1.4, NEST.y, 90) ?? { x: 0, y: 0 };
    el.style.left = `${m.x}px`;
    el.style.top = `${m.y}px`;
    el.style.translate = "-50% 0";
    el.classList.remove("go");
    void el.offsetWidth;
    el.classList.add("go");
    void v;
  }

  // --- La mue ---------------------------------------------------------------------------------------------------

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
    const key = `${v.night}|${picked}|${waiting.join()}|${v.offers.join()}`;
    if (this.moult.dataset.key === key) return;
    this.moult.dataset.key = key;
    const ok = last.gained >= last.goal;
    this.moult.replaceChildren(
      h("h1", {}, ok ? "Nuit réussie" : "Nuit trop courte"),
      h("p", {}, `${last.gained} familles relogées, il en fallait ${last.goal}. ${v.offers.length ? "C'est la saison de la mue : choisis ta nouvelle carapace." : ""}`),
      h(
        "div",
        { class: "bern-cards" },
        ...v.offers.map((m, i) => h("button", { class: `bern-card${picked === i + 1 ? " picked" : ""}`, attrs: { disabled: !!picked }, on: { click: () => this.pick(i + 1) } }, h("strong", {}, MUES[m]!.name), h("span", {}, MUES[m]!.text), h("kbd", {}, String(i + 1)))),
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
    const title = won === v.results.length ? "Tout le monde a un toit" : won > 0 ? "Presque tout le monde dort au sec" : "On se serrera un peu";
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
        h("div", {}, h("div", { class: "big" }, v.ended.total.toLocaleString("fr-FR")), h("p", {}, `familles relogées, ${won} nuit${won > 1 ? "s" : ""} réussie${won > 1 ? "s" : ""} sur ${v.results.length}. ${record ? "Nouveau record !" : best[bestKey] ? `Record : ${best[bestKey]}.` : ""}`)),
        h("ol", { class: "crew" }, ...[...v.players].sort((a, b) => v.ended!.families[b.slot]! - v.ended!.families[a.slot]!).map((p) => h("li", {}, dot(p.color), h("strong", {}, p.name), h("span", {}, `${v.ended!.families[p.slot]}`), h("span", { class: "why" }, v.ended!.titles[p.slot]!)))),
        this.deps.isHost()
          ? h(
              "div",
              { class: "row" },
              solo ? h("button", { class: "btn primary", on: { click: () => (this.deps.client.act({ t: "room.end" }), this.deps.client.act({ t: "room.start" })) } }, "Rejouer") : null,
              h("button", { class: solo ? "btn" : "btn primary", attrs: { "data-back": true }, on: { click: () => this.deps.client.act({ t: "room.end" }) } }, "Retour à la salle"),
            )
          : h("p", { class: "muted" }, "L'hôte peut relancer une partie depuis la salle."),
        h("div", {}, h("p", {}, `Album : ${this.album.size} objets sur ${PROPS.length}${fresh.size ? `, dont ${fresh.size} nouveaux` : ""}`), h("ul", { class: "album" }, ...PROPS.map((p, k) => h("li", { class: `${this.album!.has(p.id) ? "got" : ""}${fresh.has(p.id) ? " new" : ""}`, attrs: { title: this.album!.has(p.id) ? p.name : "Pas encore trouvé" } }, thumbs[k] ? copy(thumbs[k]!) : h("span", {}, "?"))))),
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
    const grid = h("div", { class: "bern-keys" });
    const draw = () => {
      grid.replaceChildren(
        ...ACTIONS.flatMap((a) => {
          const b = h("button", { class: "btn", attrs: { type: "button" } }, this.keys.label(a));
          b.addEventListener("click", () => {
            b.textContent = "Appuie…";
            b.classList.add("wait");
            // Le clic qui vient d'ouvrir la saisie ne doit pas la remplir.
            window.setTimeout(() => {
              this.capture = (code) => {
                this.capture = null;
                const no = code === "Escape" ? null : this.keys.set(a, code);
                if (no) this.deps.toast(no);
                delete this.acts.dataset.key;
                draw();
              };
            }, 60);
          });
          return [h("span", {}, ACTION_NAMES[a]), b];
        }),
      );
    };
    draw();
    const music = h("button", { class: "btn", attrs: { type: "button" } }, this.sneak.on ? "Musique activée" : "Musique coupée");
    music.addEventListener("click", () => (music.textContent = this.sneak.toggle() ? "Musique activée" : "Musique coupée"));
    let sure = false;
    const quit = h("button", { class: "btn danger", attrs: { type: "button" } }, "Quitter la partie");
    quit.addEventListener("click", () => {
      if (sure) return void this.deps.client.act({ t: "room.leave" });
      sure = true;
      quit.textContent = "Sûr ? Clique encore";
    });
    const close = modal(this.el, "wide", [
      h("h2", {}, "Menu"),
      h(
        "ul",
        { class: "bern-how" },
        h("li", {}, "Installe-toi dans un objet et rapporte-le à l'égout. Plus il est gros, plus il loge de familles."),
        h("li", {}, "Quand on te regarde, rentre dans ta coquille et ne bouge plus. Doucement, on te remarque moins."),
        h("li", {}, "Poursuivi, sors de sa vue, fais-le trébucher ou abandonne l'objet. Pris, tu voles jusqu'au canal."),
        h("li", {}, "À partir d'une télé, on peut porter à plusieurs : chacun compte pour une taille de plus."),
        h("li", {}, "À l'aube, ce qui n'est pas rentré est perdu."),
      ),
      grid,
      h("p", { class: "muted small" }, "Clique une action, puis la touche ou le bouton de souris voulu. Clic droit maintenu : marcher vers la souris. Molette : zoom."),
      h("div", { class: "row wrap" }, segmented(["auto", "haute", "moyenne", "basse"] as const, qualityPref.get(), (q) => (qualityPref.set(q), this.stage?.applyQuality())), music, h("button", { class: "btn", attrs: { type: "button" }, on: { click: () => (this.keys.reset(), draw()) } }, "Touches d'origine")),
      h("div", { class: "row end" }, quit, h("button", { class: "btn primary", on: { click: () => close() } }, "Reprendre")),
    ], () => {
      this.closeMenu = null;
      this.capture = null;
      if (solo && this.deps.client.state.room?.paused) this.deps.client.act({ t: "room.pause", paused: false });
    });
    this.closeMenu = close;
    // Le bouton principal prend le focus en bas : on rouvre la fenêtre par le haut.
    this.el.querySelector(".modal-card")?.scrollTo(0, 0);
  }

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
