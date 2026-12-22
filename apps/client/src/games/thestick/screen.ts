import "pixi.js/unsafe-eval";
import { Application, Container, Sprite, Text, type Texture } from "pixi.js";
import { Act, ARENA_H, ARENA_W, BOW_MAX, BrClient, HARD, HAZARDS, HUGE, ITEMS, ITEM_NAMES, Item, Proj, TICK_MS, WARN, attackDef, hazardPhase, type BrEvent, type Env, type RenderFighter, type RenderState, type ShownItem, type StickView } from "@tripot/shared";
import type { ClientState } from "../../net/client.js";
import { palette } from "../../theme.js";
import { sfx } from "../../sound.js";
import { reportFrame, stopReporting } from "../../perf.js";
import { clear, dot, h } from "../../ui/dom.js";
import { modal, segmented } from "../../ui/kit.js";
import { FAST, SHAKES, calmMotion, qualityPref, shakePref } from "../common/prefs.js";
import { Pace, firstLevel, pixelRatio } from "../common/three/pace.js";
import type { GameScreen, GameScreenDeps } from "../registry.js";
import { ArenaArt } from "./arena-art.js";
import type { Brush } from "./brush.js";
import { BrushMesh } from "./brush-mesh.js";
import { Controls } from "./controls.js";
import { drawObject, drawStickman, drawTrails, marker } from "./figures.js";
import { Guide } from "./guide.js";
import { Effects, Shake } from "./fx.js";
import { darkness, drawHazard, drawHazardFront } from "./hazard-art.js";
import { Pt, Puppet, type Around } from "./puppet.js";
import { FRAME } from "./sheet.js";

/*
 * Écran TheStick. Boucle d'input à pas fixe (60 Hz) : chaque tick lit les commandes, prédit son
 * bonhomme (BrClient.tickInput) et envoie le paquet binaire. Le rendu (requestAnimationFrame)
 * affiche son bonhomme prédit et les autres interpolés dans le passé ; aucune attente réseau.
 *
 * Le décor fixe est fait de quelques images ; tout le reste tient dans un seul maillage réécrit à chaque
 * image. Squelettes, particules et mots sont créés à l'ouverture et réutilisés.
 */

const ONOMATO = ["PAF !", "BIM !", "VLAN !", "POUF !", "BONK !", "SBAM !", "TCHAC !"];
/** Mots affichés sur les coups : dessinés une fois, teintés et réutilisés. */
const WORDS = [...ONOMATO, "KO !", "BOUM !", "GLIIISSE", "DING !", "COUIC !", "À TA PLACE !"];
const WORD_POOL = 10;
const DEBUG = location.search.includes("debug");

/**
 * Crans de qualité. Le jeu est en deux dimensions : ce qui coûte à une petite puce graphique, c'est le
 * nombre de pixels peints. Le cran bas les plafonne, fond les arrière-plans en une image et se passe
 * de premier plan et de lueurs.
 */
const LEVELS = [
  { name: "haute", ratio: 2, pixels: 9_000_000, density: 1 },
  { name: "moyenne", ratio: 1, pixels: 2_100_000, density: 0.75 },
  { name: "basse", ratio: 1, pixels: 1_300_000, density: 0.45 },
] as const;
const LOWEST = LEVELS.length - 1;
/** Cran trouvé en automatique pour ce jeu, gardé d'une partie à l'autre. */
const AUTO_KEY = "tripot.2d.cran";
/** Laisse voir la danse du vainqueur avant le classement (ms). */
const VICTORY_MS = 2200;
/** Couleur de la poussière sous les pieds, par lieu. */
const DUST: Record<string, number> = { train: 0xe9d2a4, pistes: 0xffffff, chantier: 0xc9c7c2, hotel: 0xd9a08a, nuages: 0xffffff };

/** Un mot en cours d'affichage : place, taille, temps vécu. */
interface Word {
  sprite: Sprite;
  x: number;
  y: number;
  size: number;
  age: number;
}

interface Figure {
  puppet: Puppet;
  label: Text;
  color: number;
  /** Distance au sol, pour l'ombre. */
  around: Around;
  /** Ce qu'il tenait à l'image d'avant, son dernier lancer, et son élan. */
  item: number;
  threw: number;
  was: { vx: number; vy: number; stop: number };
}

/** Une fiche de joueur : créée une fois, mise à jour seulement quand quelque chose change. */
interface Card {
  el: HTMLElement;
  dmg: HTMLElement;
  lives: HTMLElement;
  item: HTMLElement;
  /** Dernières valeurs affichées : rien n'est écrit tant qu'elles ne bougent pas. */
  shown: { dmg: number; lives: number; item: number; uses: number; charge: number };
}

const mood = (dmg: number) => (dmg > 120 ? "en miettes" : dmg > 60 ? "sonné" : dmg > 0 ? "cabossé" : "intact");

export class TheStickScreen implements GameScreen {
  readonly el: HTMLElement;
  private app: Application | null = null;
  private readonly world = new Container();
  private readonly labels = new Container();
  private paint: BrushMesh | null = null;
  private readonly fx = new Effects();
  private readonly shaker = new Shake();
  private readonly figs = new Map<number, Figure>();
  private art: ArenaArt | null = null;
  private readonly wordTextures = new Map<string, Texture>();
  private readonly words: Word[] = [];
  private nextWord = 0;
  /** Instant du dernier mot de coup : jamais deux l'un sur l'autre. */
  private lastWord = 0;
  private quality = 0;
  private pace: Pace | null = null;
  private calm = calmMotion();
  private readonly cards = new Map<number, Card>();
  private readonly drawn = { calls: 0, triangles: 0 };
  private net: BrClient | null = null;
  private view: StickView | null = null;
  private readonly controls = new Controls();
  private acc = 0;
  private last = performance.now();
  private raf = 0;
  private inputTimer = 0;
  private lastInput = performance.now();
  private endTimer = 0;
  private clock = -1;
  /** Coups que j'ai déjà montrés : sur qui, et à quel tick. */
  private readonly touched = new Map<number, number>();
  private cam = { x: ARENA_W / 2, y: ARENA_H / 2, z: 1 };
  private destroyed = false;
  private latest: RenderState | null = null;
  private readonly unsub: (() => void)[] = [];
  private readonly host = h("div", { class: "stick-stage" });
  private readonly hud = h("div", { class: "stick-hud" });
  private readonly timer = h("div", { class: "stick-timer" });
  private readonly guide = new Guide(this.controls);
  /** Annonce d'un événement, et mode d'emploi de l'objet qu'on vient de ramasser. */
  private readonly alert = h("div", { class: "stick-alert", attrs: { hidden: true, role: "status" } });
  private readonly tip = h("p", { class: "stick-tip", attrs: { hidden: true } });
  private alerted = 0;
  private tipTimer = 0;
  private readonly endBox = h("div", { class: "podium wide", attrs: { hidden: true } });

  readonly tools: HTMLElement[] = [
    h("button", { class: "bar-btn", on: { click: () => this.showControls() } }, "Commandes"),
    h("button", { class: "bar-btn", on: { click: () => this.showDisplay() } }, "Affichage"),
    h("button", { class: "bar-btn", on: { click: () => this.confirmQuit() } }, "Quitter"),
  ];

  constructor(private readonly deps: GameScreenDeps) {
    this.el = h("section", { class: "stick" }, this.host, this.timer, this.hud, this.alert, this.tip, this.guide.card, this.guide.bubble, this.endBox);
    this.guide.refresh();
    this.controls.mouse(this.host);
    this.unsub.push(
      deps.client.onGame((v) => this.onView(v as StickView)),
      deps.client.onBinary((data) => this.net?.onSnapshot(data, performance.now())),
    );
    const g = deps.client.state.game;
    if (g) this.onView(g.view as StickView);
    this.controls.onPad = (name) => deps.toast(`Manette reconnue : ${name}. A saute, X frappe et ramasse, B lance.`);
    void this.init();
  }

  private async init(): Promise<void> {
    const app = new Application();
    await Promise.all([
      app.init({ width: Math.max(1, this.host.clientWidth), height: Math.max(1, this.host.clientHeight), background: palette.ink, antialias: !FAST, autoDensity: true, resolution: FAST ? 0.25 : 1, preference: "webgl", autoStart: false, sharedTicker: false }),
      document.fonts.load("800 40px 'Bricolage Grotesque Variable'"),
    ]);
    if (this.destroyed) return app.destroy({ removeView: true, releaseGlobalResources: true });
    this.app = app;
    const gl = app.canvas.getContext("webgl2");
    if (gl) this.countDraws(gl);
    this.host.appendChild(app.canvas);
    this.paint = new BrushMesh();
    this.world.addChild(this.paint.mesh, this.labels);
    app.stage.addChild(this.world);
    this.makeWords(app);
    this.applyQuality();
    if (this.view) this.setArena(this.view.arena);
    this.raf = requestAnimationFrame(this.frame);
    // Inputs échantillonnés à 60 Hz sur une minuterie dédiée : indépendants de la fréquence d'affichage.
    this.inputTimer = window.setInterval(this.inputTick, 4);
  }

  private readonly inputTick = () => {
    const now = performance.now();
    const dt = Math.min(250, now - this.lastInput);
    this.lastInput = now;
    // Banc d'essai : les paquets passent par un lien simulé, au rythme d'une horloge virtuelle.
    const tap = DEBUG ? (window as unknown as { __stickTap?: (bytes: Uint8Array) => void }).__stickTap : undefined;
    const paused = !tap && this.deps.client.state.room?.paused;
    if (!this.net || paused || this.view?.ended) return;
    this.acc += dt;
    while (this.acc >= TICK_MS) {
      this.acc -= TICK_MS;
      if (this.meSlot < 0) continue;
      const bytes = this.net.tickInput(this.controls.read(), now, now - this.acc);
      if (tap) tap(bytes);
      else this.deps.client.sendBinary(bytes);
    }
  };

  private get meSlot(): number {
    return this.view?.players.find((p) => p.id === this.deps.client.state.playerId)?.slot ?? -1;
  }

  private onView(v: StickView): void {
    const first = !this.view || this.view.arena !== v.arena;
    this.view = v;
    if (!this.net) this.net = new BrClient(this.meSlot >= 0 ? this.meSlot : 99, v.arena);
    this.net.friends = (slot) => v.mode === "teams" && v.players.find((p) => p.slot === slot)?.team === v.players.find((p) => p.slot === this.meSlot)?.team;
    if (first && this.app) this.setArena(v.arena);
    this.renderEnd();
    // L'entraînement, sans salle, ne se fait pas passer pour le match auprès des robots.
    if (DEBUG && this.deps.client.state.room) {
      (window as unknown as { __thestick: unknown }).__thestick = {
        slot: () => this.meSlot,
        local: () => (this.net?.local ? { x: this.net.local.x, y: this.net.local.y, dmg: this.net.local.dmg } : null),
        server: () => {
          const q = this.latest?.fighters.find((f) => !f.local && f.slot === this.meSlot);
          return q ? { x: q.x } : null;
        },
        fighters: () => this.net?.render(performance.now())?.fighters.map((f) => ({ slot: f.slot, x: f.x, y: f.y, dmg: f.dmg, lives: f.lives, act: f.act, actT: f.actT, face: f.face, inv: f.inv })) ?? [],
        /** Ce qu'un joueur voit, pour les robots des parcours. */
        view: () => {
          const now = performance.now();
          const rs = this.net?.render(now);
          if (!rs) return null;
          const tick = Math.round(this.net!.stageTick(now));
          return { arena: v.arena, tick, solids: this.net!.env(tick).solids, hazard: rs.hazard, fighters: rs.fighters, items: rs.items.filter((i) => i.kind < 100) };
        },
        /** Film à horloge virtuelle : les snapshots arrivent par ici, au rythme de la caméra. */
        feed: (bytes: number[]) => this.net?.onSnapshot(new Uint8Array(bytes), performance.now()),
        /** Où regarde la caméra : pour suivre l'action de près dans un film. */
        camera: () => ({ ...this.cam, w: this.app?.screen.width ?? 0, h: this.app?.screen.height ?? 0 }),
        pending: () => this.net?.pendingCount ?? 0,
        corrections: () => this.net?.corrections.slice(-50) ?? [],
      };
    }
  }

  // --- Boucle ---------------------------------------------------------------------------

  private readonly frame = (now: number) => {
    if (this.destroyed || !this.app) return;
    const started = performance.now();
    const raw = now - this.last;
    const dt = Math.min(250, raw);
    this.last = now;
    this.net?.decay(dt);
    const rs = this.net?.render(now) ?? null;
    if (rs) {
      this.latest = rs;
      const events = this.net!.events;
      this.touches(rs);
      for (const e of events) this.onEvent(e, rs);
      events.length = 0;
      this.draw(rs, now, dt);
      this.renderHud(rs);
      this.drawn.calls = this.drawn.triangles = 0;
      this.app.render();
      reportFrame("arène", started, { ...this.drawn, geometries: 1, textures: 6 + this.wordTextures.size + this.figs.size, level: LEVELS[this.quality]!.name });
      this.regulate(raw);
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  // --- Qualité ---------------------------------------------------------------------------

  private applyQuality(): void {
    const q = qualityPref.get();
    let level = q === "moyenne" ? 1 : q === "basse" ? LOWEST : 0;
    if (q === "auto") {
      const known = Number(localStorage.getItem(AUTO_KEY) ?? NaN);
      const gl = this.app?.canvas.getContext("webgl2");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      const gpu = String((info && gl?.getParameter(info.UNMASKED_RENDERER_WEBGL)) ?? "");
      // Un jeu en deux dimensions pèse peu : une puce intégrée commence au milieu, pas en bas.
      level = known in LEVELS ? known : /swiftshader|llvmpipe/i.test(gpu) ? LOWEST : Math.min(1, firstLevel(gpu, LOWEST));
    }
    if (FAST) level = LOWEST;
    this.pace = q === "auto" && !FAST ? new Pace(level, LOWEST) : null;
    this.setLevel(level);
  }

  private setLevel(level: number): void {
    const app = this.app;
    this.quality = level;
    this.fx.density = LEVELS[level]!.density * (this.calm ? 0.5 : 1);
    this.shaker.strength = this.calm ? 0 : SHAKES[shakePref.get()];
    if (!app) return;
    this.resize();
    this.art?.simplify(app.renderer, level === LOWEST);
  }

  /** Taille du dessin : celle de la fenêtre, avec autant de pixels que le cran en autorise. */
  private readonly resize = (): void => {
    const app = this.app;
    const w = this.host.clientWidth;
    const hgt = this.host.clientHeight;
    if (!app || !w || !hgt) return;
    app.renderer.resize(w, hgt, FAST ? 0.25 : pixelRatio(w, hgt, window.devicePixelRatio || 1, LEVELS[this.quality]!));
  };

  /** En automatique : le cran suit le temps réel entre deux images. */
  private regulate(ms: number): void {
    if (!this.pace || ms > 400) return;
    const next = this.pace.frame(ms);
    if (!next) return;
    this.pace.moved(next.level);
    localStorage.setItem(AUTO_KEY, String(next.level));
    this.setLevel(next.level);
  }

  // --- Dessin ----------------------------------------------------------------------------

  private setArena(id: string): void {
    this.art?.destroy();
    performance.mark("décor");
    this.art = new ArenaArt(id, this.quality === LOWEST);
    performance.measure("décor", "décor");
    this.world.addChildAt(this.art.back, 0);
    this.world.addChildAt(this.art.front, 2);
    this.fx.clear();
  }

  /** Pixi ne dit pas ce qu'il envoie à la carte graphique : on compte à la source. */
  private countDraws(gl: WebGL2RenderingContext): void {
    const elements = gl.drawElements.bind(gl);
    const arrays = gl.drawArrays.bind(gl);
    gl.drawElements = (mode, count, type, offset) => {
      this.drawn.calls++;
      this.drawn.triangles += count / 3;
      elements(mode, count, type, offset);
    };
    gl.drawArrays = (mode, first, count) => {
      this.drawn.calls++;
      this.drawn.triangles += count / 3;
      arrays(mode, first, count);
    };
  }

  /** Caméra : cadre tous les bonshommes vivants, zoom borné, mouvements amortis. */
  private frameFighters(rs: RenderState, dt: number): void {
    let [x0, x1, y0, y1] = [1e9, -1e9, 1e9, -1e9];
    const ended = this.view?.ended;
    for (const f of rs.fighters) {
      if (f.act === Act.Dead || f.lives <= 0) continue;
      x0 = Math.min(x0, f.x);
      x1 = Math.max(x1, f.x);
      y0 = Math.min(y0, f.y - 40);
      y1 = Math.max(y1, f.y - 40);
    }
    if (x0 > x1) [x0, x1, y0, y1] = [500, 1100, 350, 650];
    const { width, height } = this.app!.screen;
    // Panneau étroit de l'entraînement : on suit de près, l'arène entière n'y tiendrait pas.
    const slim = width < 640;
    if (!slim) {
      // Toujours un peu du milieu de l'arène dans le cadre : on sait où est le vide.
      x0 = Math.min(x0, 900);
      x1 = Math.max(x1, 700);
      y1 = Math.max(y1, 560);
    }
    const star = ended && rs.fighters.find((f) => f.slot === ended.winner);
    if (star && star.act !== Act.Dead) {
      // La manche est finie : on s'approche de celui qui a gagné.
      [x0, x1, y0, y1] = [star.x - 70, star.x + 70, star.y - 90, star.y + 30];
    }
    // On serre de près quand ils sont au contact ; la même part de monde quelle que soit la taille de l'écran.
    const zoom = Math.min(width / (star ? 760 : slim ? 470 : 900), height / (star ? 430 : 506));
    const side = slim ? 90 : 230;
    const [left, right, top, bottom] = [x0 - side, x1 + side, y0 - 190, y1 + 170];
    const z = Math.max(0.45, Math.min(zoom, width / (right - left), height / (bottom - top)));
    const k = 1 - Math.pow(0.02, dt / 1000);
    this.cam.x += ((left + right) / 2 - this.cam.x) * k;
    this.cam.y += ((top + bottom) / 2 - this.cam.y) * k;
    this.cam.z += (z - this.cam.z) * k;
    this.shaker.update(dt);
    // Gros plan sur un KO : léger, et par-dessus le cadrage habituel, qui n'en garde pas trace.
    const near = this.calm ? 0 : this.focus * (this.moment.last ? 1 : 0.4);
    const cz = this.cam.z * (1 + 0.3 * near);
    const cx = this.cam.x + (this.moment.x - this.cam.x) * 0.55 * near;
    const cy = this.cam.y + (this.moment.y - this.cam.y) * 0.55 * near;
    this.world.scale.set(cz);
    this.world.position.set(width / 2 - cx * cz + this.shaker.x, height / 2 - cy * cz + this.shaker.y);
  }

  private draw(rs: RenderState, now: number, dt: number): void {
    const { app, art, paint } = this;
    if (!app || !art || !paint) return;
    if (app.screen.width !== this.host.clientWidth || app.screen.height !== this.host.clientHeight) this.resize();
    this.frameFighters(rs, dt);
    // Décor mobile et événement, au tick où je joue.
    const tick = this.net!.stageTick(now);
    const env = this.net!.scene(tick);
    const arena = this.view!.arena;
    const rich = this.quality < LOWEST;
    art.parallax(this.cam.x, this.cam.y, tick);
    this.announce(rs, tick);

    const b = paint.begin();
    art.draw(b, env, rs.hazard, tick, rich);
    drawHazard(b, arena, rs.hazard, tick, env);
    for (const it of rs.items) if (it.kind >= 100) this.object(b, it, now);
    this.landings(rs);
    this.drawMoment(b, dt);
    const dark = darkness(rs.hazard, tick);
    art.back.tint = art.front.tint = dark ? (dark < 1 ? 0x6b5a70 : 0x120b16) : 0xffffff;
    if (dark) b.home().rect(FRAME.x, FRAME.y, FRAME.w, FRAME.h, 0x120b16, dark * 0.9);

    for (const f of rs.fighters) this.pose(f, env, dt);
    this.lain = 0;
    for (const it of rs.items)
      if (it.kind < 100 && this.lain < 8) {
        this.lying[this.lain * 2] = it.x;
        this.lying[this.lain++ * 2 + 1] = it.y;
      }
    for (const f of rs.fighters) {
      const fig = this.figs.get(f.slot)!;
      if (fig.label.visible && dark < 1) drawTrails(b, f, fig.puppet, fig.color);
    }
    // Moi en dernier : jamais caché derrière les autres.
    for (let k = 0; k <= rs.fighters.length; k++) {
      const f = k < rs.fighters.length ? rs.fighters[k]! : rs.fighters.find((x) => x.local);
      if (!f || (f.local && k < rs.fighters.length)) continue;
      const fig = this.figs.get(f.slot)!;
      if (!fig.label.visible) continue;
      // Protégé après sa réapparition : il clignote doucement, cerné d'un anneau.
      const shielded = f.inv > 0;
      if (!shielded || this.calm || Math.floor(now / 90) % 3) drawStickman(b, f, fig.puppet, fig.color, now, dark, fig.around.gap);
      if (shielded) b.home().ring(f.x, f.y - 42, 58 + Math.sin(now / 110) * 2, 3, 0xfff6e6, Math.min(0.6, f.inv / 60));
      if (dark === 1) fig.label.visible = false;
      if (f.local && !this.view!.ended) marker(b, f.x, f.y - 138 + (this.calm ? 0 : Math.sin(now / 190) * 3), fig.color);
    }
    // Au sol, les objets passent devant les jambes : on voit ce qu'on va ramasser.
    for (const it of rs.items) if (it.kind < 100) this.object(b, it, now);
    drawHazardFront(b, arena, rs.hazard, tick);
    art.weather(b, tick, rich);
    this.fx.draw(b, this.moment.gone ? dt : dt * 0.3);
    paint.end();
    this.moveWords(dt);
    const me = rs.fighters[this.meSlot];
    const [scale, at] = [this.world.scale.x, this.world.position];
    this.guide.quiet = !this.moment.gone;
    this.guide.update(rs, me?.local ? me : undefined, env, now, (me?.x ?? 0) * scale + at.x, ((me?.y ?? 0) - 164) * scale + at.y);
  }

  /** Objets au sol à l'image d'avant : x, y… pour savoir d'où vient ce qu'on ramasse. */
  private readonly lying = new Float32Array(16);
  private lain = 0;

  private object(b: Brush, it: ShownItem, now: number): void {
    let { x, y } = it;
    const p = it.kind >= 100 && it.age < 5 ? this.figs.get(it.by - 1)?.puppet : undefined;
    if (p) {
      // Il part de la main, pas d'un point à côté.
      const k = (1 - it.age / 5) ** 2;
      x += (p.x(Pt.HandA) - x) * k;
      y += (p.y(Pt.HandA) - y) * k;
    }
    drawObject(b, it, x, y, now);
  }

  /** Projectiles de l'image d'avant : numéro, x, y, genre. Celui qui disparaît s'est écrasé là. */
  private readonly flying = new Float32Array(48);
  private flown = 0;

  private landings(rs: RenderState): void {
    for (let k = 0; k < this.flown; k++) {
      const id = this.flying[k * 4]!;
      if (rs.items.some((it) => it.id === id && it.kind >= 100)) continue;
      const [x, y, kind] = [this.flying[k * 4 + 1]!, this.flying[k * 4 + 2]!, this.flying[k * 4 + 3]!];
      const dust = DUST[this.view!.arena] ?? 0xd9c0a8;
      if (kind === 100 + Proj.Enclume) {
        this.fx.chips(x, y, 0, 14, dust);
        this.fx.dust(x, y, 0, 12, dust, 17);
        this.shaker.add(0.55, 0, 1);
        sfx.thud(1);
      } else if (kind === 100 + Proj.Objet) this.fx.chips(x, y, 0, 7, 0xb3a8b8);
      else if (kind === 100 + Proj.Fleche || kind === 100 + Proj.Ventouse) this.fx.dust(x, y, 0, 3, dust, 7);
    }
    this.flown = 0;
    for (const it of rs.items) {
      if (it.kind < 100 || this.flown >= 12) continue;
      const at = this.flown++ * 4;
      this.flying[at] = it.id;
      this.flying[at + 1] = it.x;
      this.flying[at + 2] = it.y;
      this.flying[at + 3] = it.kind;
      const fig = this.figs.get(it.by - 1);
      if (!fig || it.age > 4 || it.id <= fig.threw || it.kind === 100 + Proj.Fleche) continue;
      fig.threw = it.id;
      fig.puppet.fling();
      sfx.throw();
    }
  }

  /** Il vient de prendre quelque chose : l'objet monte du sol à sa main. */
  private lift(f: RenderFighter, puppet: Puppet): void {
    let best = 90;
    for (let k = 0; k < this.lain; k++) {
      const d = Math.abs(this.lying[k * 2]! - f.x) + Math.abs(this.lying[k * 2 + 1]! - f.y) * 0.5;
      if (d >= best) continue;
      best = d;
      puppet.pick(this.lying[k * 2]!, this.lying[k * 2 + 1]! - 24);
    }
  }

  /** Met à jour un squelette et ce qu'il soulève : poussière, bruit de pas, traînées. */
  private pose(f: RenderFighter, env: Env, dt: number): void {
    const fig = this.figs.get(f.slot) ?? this.figure(f.slot);
    const visible = f.act !== Act.Dead && f.lives > 0;
    fig.label.visible = visible;
    const { around, puppet } = fig;
    around.gap = 999;
    let [left, right] = [false, false];
    for (const s of env.solids) {
      if (f.x > s.x - 14 && f.x < s.x + s.w + 14 && s.y >= f.y - 3) around.gap = Math.min(around.gap, Math.max(0, s.y - f.y));
      if (!f.ground || Math.abs(s.y - f.y) > 3) continue;
      if (f.x - 24 > s.x && f.x - 24 < s.x + s.w) left = true;
      if (f.x + 24 > s.x && f.x + 24 < s.x + s.w) right = true;
    }
    around.edge = !f.ground || left === right ? 0 : left ? 1 : -1;
    const ended = this.view?.ended;
    around.outcome = !ended ? 0 : this.view!.players[f.slot]?.team === ended.team ? 1 : -1;
    if (f.item && !fig.item) this.lift(f, puppet);
    fig.item = f.item;
    puppet.update(f, dt, around, this.calm);
    if (!visible) return;
    fig.label.position.set(f.x, f.y - 108);
    const dust = DUST[this.view!.arena] ?? 0xd9c0a8;
    this.crash(f, fig, dust);
    if (puppet.landed > 0.2) this.fx.dust(f.x, f.y, 0, 3 + puppet.landed * 7, dust, 7 + puppet.landed * 6);
    if (puppet.leapt === 1) this.fx.dust(f.x, f.y, -f.vx * 0.2, 4, dust, 8);
    else if (puppet.leapt === 2) this.fx.dust(f.x, f.y + 4, 0, 5, 0xfff6e6, 6);
    if (puppet.started) this.fx.dust(f.x - f.face * 12, f.y, -f.face * 130, 4, dust, 8);
    if (puppet.skidding && Math.random() < dt / 34) this.fx.dust(f.x + Math.sign(f.vx) * 20, f.y, f.vx * 0.35, 1, dust, 9);
    if (!f.local) return;
    // Mes propres bruits partent avec mon geste, sans attendre le serveur.
    if (puppet.leapt) sfx.step();
    if (puppet.landed > 0.45) sfx.land(puppet.landed);
    if (puppet.swung) sfx.swing(f.item === Item.Epee || f.item === Item.Poele);
  }

  /** Mes coups qui viennent de porter à l'écran : tout part tout de suite, le serveur ne décide que des dégâts. */
  private touches(rs: RenderState): void {
    const list = this.net!.touches;
    for (const t of list) {
      const me = rs.fighters[this.meSlot];
      if (!me) break;
      const angle = (attackDef(me).angle * Math.PI) / 180;
      const [ux, uy] = me.actDir === 1 ? [0, -1] : [Math.cos(angle) * me.face, -Math.sin(angle)];
      this.touched.set(t.v, rs.tick);
      this.impact(t.v, t.x, t.y, ux, uy, t.kb, true);
    }
    list.length = 0;
  }

  /** Un coup porte. Trois forces : elles se distinguent à l'éclat, à la secousse, au son et à la déformation. */
  private impact(slot: number, x: number, y: number, ux: number, uy: number, kb: number, mine: boolean): void {
    const level = kb >= HUGE ? 2 : kb >= HARD ? 1 : 0;
    this.fx.hit(x, y, ux, uy, level, level === 2 ? palette.orange : palette.amber);
    this.figs.get(slot)?.puppet.struck(ux, uy, Math.min(1, kb / 1100));
    // Les coups des autres secouent moins : à quatre, on suit d'abord les siens.
    this.shaker.add([0.24, 0.52, 0.95][level]! * (mine ? 1 : 0.5), ux, uy);
    sfx.punch(level);
    if (level && performance.now() - this.lastWord > 420) {
      this.lastWord = performance.now();
      this.pop(ONOMATO[Math.floor(Math.random() * ONOMATO.length)]!, x + (Math.abs(ux) < 0.35 ? 150 : -Math.sign(ux) * 170), y - 72, level === 2 ? palette.orange : palette.text, level === 2 ? 44 : 27);
    }
  }

  /** Ce que soulève un corps projeté : départ, murs et sols qu'il cogne. */
  private crash(f: RenderFighter, fig: Figure, dust: number): void {
    const was = fig.was;
    const speed = Math.hypot(f.vx, f.vy);
    if (f.act === Act.Stun && f.stop === 0) {
      if (was.stop > 0 && speed > HARD * 0.8) {
        this.fx.dust(f.x, f.y - 20, -f.vx * 0.12, 7, dust, 15);
        if (fig.around.gap < 70) this.fx.chips(f.x, f.y + fig.around.gap, Math.sign(f.vx), 5 + Math.round(speed / 130), dust);
      } else if (was.vx * f.vx < 0 && Math.abs(was.vx) > 260) {
        const side = Math.sign(was.vx);
        this.fx.chips(f.x + side * 18, f.y - 30, -side, 9, dust);
        this.fx.dust(f.x + side * 14, f.y - 36, -side * 140, 7, dust, 14);
        this.shaker.add(Math.min(0.7, Math.abs(was.vx) / 1500), side, 0);
        sfx.thud(Math.min(1, Math.abs(was.vx) / 1200));
      } else if (was.vy > 500 && f.vy <= 0) {
        this.fx.chips(f.x, f.y, Math.sign(f.vx), 8, dust);
        this.fx.dust(f.x, f.y, 0, 9, dust, 15);
        this.shaker.add(Math.min(0.6, was.vy / 1900), 0, 1);
        sfx.thud(Math.min(1, was.vy / 1300));
      }
    }
    was.vx = f.vx;
    was.vy = f.vy;
    was.stop = f.stop;
  }

  /** Le KO est joué : le temps se suspend, le décor s'éteint, la caméra s'approche, puis il part. */
  private readonly moment = { t: 0, length: 0, x: 0, y: 0, last: false, gone: true };

  private suspend(f: RenderFighter, last: boolean): void {
    if (!this.moment.gone && this.moment.last) return;
    Object.assign(this.moment, { t: 0, length: (last ? 27 : 16) * TICK_MS, x: f.x, y: f.y - 44, last, gone: false });
  }

  /** Part du gros plan à cet instant (0 à 1). */
  private get focus(): number {
    const m = this.moment;
    if (m.t >= m.length + 260 || !m.length) return 0;
    return m.t < m.length ? Math.min(1, m.t / 80) : (1 - (m.t - m.length) / 260) ** 2;
  }

  private drawMoment(b: Brush, dt: number): void {
    const m = this.moment;
    if (!m.length) return;
    m.t += dt;
    if (!m.gone && m.t >= m.length) {
      m.gone = true;
      sfx.launch();
      this.shaker.add(1);
      this.fx.burst(m.x, m.y, 14, 700, 0xfff6e6, 210);
    }
    const k = this.focus;
    if (k <= 0) return;
    b.home().rect(FRAME.x, FRAME.y, FRAME.w, FRAME.h, 0x1a0f20, k * (m.last ? 0.72 : 0.42));
    if (this.calm) return;
    const rays = m.last ? 16 : 9;
    for (let q = 0; q < rays; q++) {
      const a = (q / rays) * 6.283 + ((q * 7) % 5) * 0.07;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const from = 120 + ((q * 53) % 60) + (1 - k) * 200;
      b.beam(m.x + c * from, m.y + s * from, m.x + c * 1300, m.y + s * 1300, 60, 0xffe2b0, 0.34 * k);
    }
  }

  private figure(slot: number): Figure {
    const p = this.view?.players.find((x) => x.slot === slot);
    const label = new Text({ text: p?.name ?? "?", style: { fontFamily: "Bricolage Grotesque Variable, sans-serif", fontSize: 20, fontWeight: "700", fill: 0xfff6e6, stroke: { color: 0x22142a, width: 6, join: "round" } } });
    label.anchor.set(0.5, 1);
    this.labels.addChildAt(label, 0);
    const fig: Figure = { puppet: new Puppet(), label, color: p?.color ?? palette.text, around: { edge: 0, gap: 0, outcome: 0 }, item: 0, threw: 0, was: { vx: 0, vy: 0, stop: 0 } };
    this.figs.set(slot, fig);
    return fig;
  }

  // --- Mots ---------------------------------------------------------------------------------

  private makeWords(app: Application): void {
    for (const w of new Set(WORDS)) {
      const t = new Text({ text: w, style: { fontFamily: "Bricolage Grotesque Variable, sans-serif", fontSize: 64, fontWeight: "800", fill: 0xffffff, stroke: { color: 0x22142a, width: 14, join: "round" }, padding: 8 } });
      this.wordTextures.set(w, app.renderer.generateTexture({ target: t, resolution: 1 }));
      t.destroy(true);
    }
    for (let k = 0; k < WORD_POOL; k++) {
      const sprite = new Sprite();
      sprite.anchor.set(0.5);
      sprite.visible = false;
      this.words.push({ sprite, x: 0, y: 0, size: 1, age: 0 });
      this.labels.addChild(sprite);
    }
  }

  private pop(text: string, x: number, y: number, color: number, size = 34): void {
    const texture = this.wordTextures.get(text);
    const w = this.words[this.nextWord++ % WORD_POOL];
    if (!w || !texture) return;
    w.sprite.texture = texture;
    w.sprite.tint = color;
    w.sprite.rotation = (Math.random() - 0.5) * 0.3;
    w.sprite.visible = true;
    Object.assign(w, { x, y, size: size / 64, age: 0 });
  }

  private moveWords(dt: number): void {
    for (const w of this.words) {
      if (!w.sprite.visible) continue;
      w.age += dt;
      const k = w.age / 700;
      if (k >= 1) {
        w.sprite.visible = false;
        continue;
      }
      // Il claque, dépasse un peu sa taille, puis s'efface en montant.
      w.sprite.scale.set(w.size * (this.calm ? 1.1 : k < 0.14 ? 0.5 + (k / 0.14) * 0.85 : 1.35 - Math.min(1, (k - 0.14) / 0.12) * 0.25));
      w.sprite.position.set(w.x, w.y - k * 34);
      w.sprite.alpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
    }
  }

  // --- Événements ------------------------------------------------------------------------------

  private onEvent(e: BrEvent, rs: RenderState): void {
    const who = (slot: number) => rs.fighters.find((x) => x.slot === slot);
    const colorOf = (slot: number) => this.figs.get(slot)?.color ?? palette.text;
    switch (e.e) {
      case "hit": {
        const v = who(e.v);
        if (!v) break;
        // Mon coup a déjà fait son éclat quand je l'ai vu toucher ; le serveur ne fait que confirmer.
        const shown = e.a === this.meSlot && e.a !== e.v && rs.tick - (this.touched.get(e.v) ?? -999) < 70;
        this.touched.delete(e.v);
        if (!shown) {
          const speed = Math.hypot(v.vx, v.vy) || 1;
          const side = v.act === Act.Stun ? v.vx / speed : v.x >= e.x ? 0.8 : -0.8;
          this.impact(e.v, e.x, e.y, side, v.act === Act.Stun ? v.vy / speed : -0.5, e.kb, v.local || e.a === this.meSlot);
        }
        if (e.fatal) this.suspend(v, e.fatal === 2);
        break;
      }
      case "ko": {
        const dx = e.x <= 1 ? 1 : e.x >= ARENA_W - 1 ? -1 : 0;
        const dy = dx ? 0 : e.y <= 1 ? 1 : -1;
        this.fx.column(e.x, e.y, dx, dy, colorOf(e.v));
        this.pop("KO !", Math.max(140, Math.min(ARENA_W - 140, e.x + dx * 120)), Math.max(140, Math.min(ARENA_H - 160, e.y + dy * 120)), palette.orange, 66);
        this.shaker.add(1);
        sfx.ko();
        break;
      }
      case "pick": {
        const f = who(e.p);
        if (f?.local) this.explain(e.kind);
        else sfx.step();
        break;
      }
      case "fire":
        sfx.bow(e.power);
        break;
      case "boom":
        this.fx.burst(e.x, e.y, 26, 620, palette.orange, 230);
        this.pop("BOUM !", e.x, e.y - 40, palette.amber, 52);
        this.shaker.add(0.85);
        sfx.boom();
        break;
      case "slip": {
        const f = who(e.p);
        if (f) this.pop("GLIIISSE", f.x, f.y - 96, palette.amber, 26);
        sfx.slip();
        break;
      }
      case "clang":
        this.fx.burst(e.x, e.y, 7, 300, palette.mauveLight);
        if (performance.now() - this.lastWord > 700) this.pop("DING !", e.x, e.y - 70, palette.mauveLight, 20);
        this.lastWord = performance.now();
        sfx.clang();
        break;
      case "disarm": {
        const f = who(e.v);
        if (f) this.pop("COUIC !", f.x, f.y - 112, palette.amber, 32);
        sfx.squeak();
        break;
      }
      case "swap":
        for (const f of rs.fighters) if (f.slot === e.a || f.slot === e.v) this.fx.burst(f.x, f.y - 40, 14, 380, palette.mauveLight, 120);
        this.pop("À TA PLACE !", ARENA_W / 2, 220, palette.mauveLight, 38);
        sfx.swap();
        break;
      case "bounce": {
        const f = who(e.p);
        if (f?.local) sfx.bounce();
        if (f && this.view?.arena === "train" && f.act === Act.Stun) this.fx.dust(f.x, 850, -520, 9, 0xe9d2a4, 13);
        break;
      }
      case "respawn": {
        const f = who(e.p);
        if (f) this.fx.burst(f.x, f.y - 40, 9, 260, colorOf(e.p));
        break;
      }
      case "end":
        sfx.win();
        break;
      case "jump":
        break;
    }
  }

  // --- Interface DOM ------------------------------------------------------------------------

  private renderHud(rs: RenderState): void {
    const v = this.view;
    if (!v) return;
    const sec = Math.max(0, Math.ceil(rs.ticksLeft / 60));
    if (sec !== this.clock) {
      this.clock = sec;
      this.timer.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    }
    for (const f of rs.fighters) {
      let c = this.cards.get(f.slot);
      if (!c) {
        const p = v.players.find((x) => x.slot === f.slot);
        if (!p) continue;
        c = { el: h("div", { class: "stick-card" }), dmg: h("span", { class: "stick-dmg" }), lives: h("span", { class: "stick-lives" }), item: h("span", { class: "stick-item" }), shown: { dmg: -1, lives: -1, item: -1, uses: -1, charge: -1 } };
        c.el.append(c.dmg, h("div", {}, h("p", { class: "stick-name" }, dot(p.color), `${p.name}${v.mode === "teams" ? `, équipe ${p.team + 1}` : ""}`), c.lives, c.item));
        this.hud.append(c.el);
        this.cards.set(f.slot, c);
      }
      const dmg = Math.round(f.dmg);
      const charge = f.charge ? Math.round((f.charge / BOW_MAX) * 10) * 10 : 0;
      const uses = f.item === Item.Arc ? f.uses : f.item === Item.Extincteur ? Math.ceil((f.uses / ITEMS[f.item]!.uses) * 10) * 10 : 0;
      const was = c.shown;
      if (was.dmg === dmg && was.lives === f.lives && was.item === f.item && was.uses === uses && was.charge === charge) continue;
      // Le chiffre encaisse aussi.
      if (dmg > was.dmg && was.dmg >= 0 && !this.calm) c.dmg.animate([{ scale: 1 + Math.min(0.7, 0.2 + (dmg - was.dmg) / 30), rotate: "-6deg" }, { scale: 1, rotate: "0deg" }], { duration: 260, easing: "cubic-bezier(.2,.8,.3,1)" });
      was.dmg = dmg;
      was.lives = f.lives;
      was.item = f.item;
      was.uses = uses;
      was.charge = charge;
      const item = f.item ? `${ITEM_NAMES[f.item]}${f.item === Item.Arc ? `, ${uses} flèches` : f.item === Item.Extincteur ? `, ${uses} %` : ""}${charge ? `, tendu à ${charge} %` : ""}` : "";
      c.el.classList.toggle("out", f.lives <= 0);
      c.dmg.textContent = String(dmg);
      c.dmg.className = `stick-dmg${dmg > 120 ? " hot" : dmg > 60 ? " warm" : ""}`;
      c.lives.textContent = f.lives > 0 ? `${f.lives} vie${f.lives > 1 ? "s" : ""}, ${mood(dmg)}` : "éliminé";
      c.item.textContent = item;
    }
  }

  /** Un événement approche : son nom et quoi faire, le temps de l'annonce et un peu au-delà. */
  private announce(rs: RenderState, tick: number): void {
    const hz = rs.hazard;
    const { t } = hazardPhase(hz, tick);
    const show = !!hz && t >= 0 && t < WARN + 50;
    if (hz && show && this.alerted !== hz.from) {
      this.alerted = hz.from;
      const d = HAZARDS[hz.kind]!;
      this.alert.replaceChildren(h("strong", {}, d.name), h("span", {}, d.tip));
      sfx.alert();
    }
    if (this.alert.hidden === show) this.alert.hidden = !show;
  }

  private explain(item: number): void {
    const d = ITEMS[item];
    if (!d) return;
    this.tip.replaceChildren(h("strong", {}, d.name), ` ${d.tip}`);
    this.tip.hidden = false;
    clearTimeout(this.tipTimer);
    this.tipTimer = window.setTimeout(() => (this.tip.hidden = true), 3600);
  }

  private showControls(): void {
    const close = modal(this.el, "wide", [
      h("h2", {}, "Commandes"),
      h("p", { class: "muted" }, "Clique une case, puis presse la touche voulue. La souris marche aussi : clic gauche frappe, clic droit lance. Une manette, dès qu'elle est branchée."),
      this.controls.editor(() => this.guide.refresh()),
      h("div", { class: "row end" }, h("button", { class: "btn primary", on: { click: () => close() } }, "C'est bon")),
    ]);
  }

  private showDisplay(): void {
    const row = (label: string, hint: string, control: HTMLElement) => h("div", { class: "field" }, h("div", {}, h("span", { class: "field-label" }, label), h("p", { class: "muted small" }, hint)), control);
    const close = modal(this.el, "", [
      h("h2", {}, "Affichage"),
      row("Qualité", `Auto : s'adapte à la machine.${qualityPref.get() === "auto" ? ` En ce moment : ${LEVELS[this.quality]!.name}.` : ""}`, segmented(["auto", "haute", "moyenne", "basse"], qualityPref.get(), (q) => (qualityPref.set(q), this.applyQuality()))),
      row("Secousses", this.calm ? "Coupées : ton système demande moins de mouvement." : "Quand un coup porte.", segmented(["aucune", "légère", "forte"], shakePref.get(), (v) => (shakePref.set(v), this.setLevel(this.quality)))),
      h("div", { class: "row end" }, h("button", { class: "btn primary", on: { click: () => close() } }, "Fermer")),
    ]);
  }

  private confirmQuit(): void {
    const close = modal(this.el, "", [
      h("h2", {}, "Quitter le match ?"),
      h("p", {}, this.view?.ended || this.meSlot < 0 ? "Tu retournes à l'accueil." : "Tu perds tes vies restantes, et les autres continuent sans toi."),
      h("div", { class: "row end" }, h("button", { class: "btn", on: { click: () => close() } }, "Rester"), h("button", { class: "btn danger", on: { click: () => this.deps.client.act({ t: "room.leave" }) } }, "Quitter")),
    ]);
  }

  private renderEnd(): void {
    const v = this.view;
    if (!v?.ended) {
      clearTimeout(this.endTimer);
      this.endTimer = 0;
      clear(this.endBox);
      this.endBox.hidden = true;
      return;
    }
    // D'abord la danse du vainqueur, puis le classement (tout de suite si l'on arrive après la fin).
    if (!this.endTimer) {
      const wait = FAST || !this.latest || this.latest.winner >= 0 ? 0 : VICTORY_MS;
      this.endTimer = window.setTimeout(() => this.showPodium(v), wait);
    }
  }

  private showPodium(v: StickView): void {
    if (!v.ended || this.destroyed) return;
    clear(this.endBox);
    const name = (slot: number) => v.players.find((p) => p.slot === slot)?.name ?? "?";
    const title = v.mode === "teams" ? `L'équipe ${v.ended.team + 1} gagne` : `${name(v.ended.winner)} gagne`;
    const list = h(
      "ol",
      { class: "ranking" },
      ...v.ended.ranking.map((slot) => h("li", {}, h("span", { class: "pname" }, name(slot)), h("span", { class: "score" }, `${v.ended!.kos[slot]} KO`))),
    );
    this.endBox.append(
      h(
        "div",
        { class: "podium-card" },
        h("p", { class: "muted" }, "Fin de la manche"),
        h("h1", {}, title),
        list,
        this.deps.isHost()
          ? h("button", { class: "btn primary", on: { click: () => this.deps.client.act({ t: "room.end" }) } }, "Retour à la salle")
          : h("p", { class: "muted" }, "L'hôte peut relancer une partie depuis la salle."),
      ),
    );
    this.endBox.hidden = false;
  }

  update(_s: ClientState): void {}

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    clearInterval(this.inputTimer);
    clearTimeout(this.tipTimer);
    clearTimeout(this.endTimer);
    this.controls.destroy();
    for (const u of this.unsub) u();
    this.art?.destroy();
    this.paint?.destroy();
    for (const t of this.wordTextures.values()) t.destroy(true);
    // Pixi laisse le contexte WebGL au ramasse-miettes : on le rend tout de suite, il y en a peu par onglet.
    const gl = this.app?.canvas.getContext("webgl2");
    this.app?.destroy({ removeView: true, releaseGlobalResources: true }, { children: true, texture: true, textureSource: true });
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    this.app = null;
    stopReporting("arène");
  }
}
