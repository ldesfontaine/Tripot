import "pixi.js/unsafe-eval";
import { Application, Container } from "pixi.js";
import { Act, arenaOf, trust, ARENA_H, ARENA_W, BrClient, HARD, HUGE, HAZARD_SRC, ITEMS, Item, RISING, Proj, TICK_MS, attackDef, hazardPhase, type BrEvent, type Env, type Hazard, type RenderFighter, type RenderState, type ShownItem, type StickView } from "@tripot/shared";
import type { ClientState } from "../../net/client.js";
import { sfx } from "../../sound.js";
import { reportFrame, stopReporting } from "../../perf.js";
import { clear, h } from "../../ui/dom.js";
import { youTag } from "../../ui/you.js";
import { FAST, SHAKES, gentle, onSetting, shakePref } from "../common/prefs.js";
import { AutoQuality } from "../common/quality/auto.js";
import type { GameScreen, GameScreenDeps } from "../registry.js";
import { Body, Pt, type Around } from "./body.js";
import { mixed, type Brush } from "./brush.js";
import { BrushMesh } from "./brush-mesh.js";
import { Controls } from "./controls.js";
import { stickColor } from "./colors.js";
import { detach, drawStickman, drawTrails, marker } from "./figures.js";
import { backdrop, bareOf, darkness, foreground, omens, stage, toneFor, viewOf } from "./flat.js";
import { Effects, Shake } from "./fx.js";
import { coversGround } from "./card.js";
import { Guide } from "./guide.js";
import { drawLoose, DARK } from "./things.js";

/*
 * Écran TheStick. Boucle d'input à pas fixe (60 Hz) : chaque tick lit les commandes, prédit son
 * bonhomme (BrClient.tickInput) et envoie le paquet binaire. Le rendu (requestAnimationFrame)
 * affiche son bonhomme prédit et les autres interpolés dans le passé ; aucune attente réseau.
 *
 * Tout ce qu'on voit, décor compris, tient dans un seul maillage réécrit à chaque image : des aplats, aucun
 * fichier, un appel de dessin. Corps, particules et étiquettes sont créés à l'ouverture et réutilisés.
 */

/** Le grand mot de fin de manche, selon la façon dont le dernier est tombé. */
const LAST_WORDS = {
  alone: ["TOUT SEUL", "OUPS", "SANS AIDE"],
  thrown: ["ÉJECTÉ", "BALAYÉ", "PLIÉ", "AU TAPIS", "EXPÉDIÉ"],
  armed: ["EN MIETTES", "DÉCOUPÉ", "RAPLATI", "FINI"],
  hazard: ["AU MAUVAIS ENDROIT", "RAPLATI", "PAS DE CHANCE"],
} as const;
const DEBUG = location.search.includes("debug");

/**
 * Crans de qualité. Le jeu est en deux dimensions : ce qui coûte à une petite puce graphique, c'est le nombre de pixels peints, et presque toutes savent en
 * remplir l'écran. `weight`, `floor`, `blind` : voir common/quality/governor.ts.
 */
const LEVELS = [
  { name: "haute", density: 1, weight: 1.1, floor: 1_600_000, blind: 2_600_000 },
  { name: "moyenne", density: 0.8, weight: 1.05, floor: 1_300_000, blind: 2_100_000 },
  { name: "basse", density: 0.5, weight: 1, floor: 0, blind: 1_300_000 },
] as const;
/** Réveil de la minuterie des gestes : deux fois par geste, le processeur dort entre-temps. */
const INPUT_MS = 8;
/** Couleur d'une silhouette, pendant une panne de lumière. */
const SHADE = 0x050609;
/** Laisse voir la danse du vainqueur avant le classement (ms). */
const VICTORY_MS = 2200;

interface Figure {
  body: Body;
  color: number;
  around: Around;
  /** Ce qu'il tenait à l'image d'avant, son dernier lancer, et son élan. */
  item: number;
  threw: number;
  was: { vx: number; vy: number; stop: number };
}

export class TheStickScreen implements GameScreen {
  readonly el: HTMLElement;
  private app: Application | null = null;
  private readonly world = new Container();
  private paint: BrushMesh | null = null;
  private readonly fx = new Effects();
  private readonly shaker = new Shake();
  private readonly figs = new Map<number, Figure>();
  private level = -1;
  private quality: AutoQuality | null = null;
  private spent = 0;
  private calm = gentle();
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
  private readonly touched = new Map<number, { tick: number; x: number; y: number; ux: number; uy: number }>();
  /** Coup de zoom d'un choc, qui retombe aussitôt. */
  private kick = 0;
  private readonly cam = { x: ARENA_W / 2, y: ARENA_H / 2 - 30, z: 1 };
  private round = -1;
  /** Passage de main auquel tient ce réseau (voir net/direct). */
  private term = 0;
  /** Début de la manche à l'image : la flèche au-dessus de moi ne reste qu'un instant. */
  private began = 0;
  private destroyed = false;
  private latest: RenderState | null = null;
  private readonly unsub: (() => void)[] = [];
  private readonly host = h("div", { class: "stick-stage" });
  private readonly hud = h("div", { class: "stick-hud" });
  private readonly timer = h("div", { class: "stick-timer" });
  private readonly guide = new Guide(this.controls);
  /** Classement affiché : plus de boucle de dessin. */
  private resting = false;
  private ro: ResizeObserver | null = null;
  private liftedRound = -1;
  private lifted = 0;

  private readonly word = h("strong", { class: "stick-word", attrs: { hidden: true, role: "status" } });
  private readonly endBox = h("div", { class: "podium wide", attrs: { hidden: true } });

  constructor(private readonly deps: GameScreenDeps) {
    this.el = h("section", { class: "stick" }, this.host, this.timer, this.hud, this.word, this.guide.card, this.guide.bubble, this.endBox);
    this.guide.refresh();
    this.controls.mouse(this.host);
    this.unsub.push(
      onSetting(() => {
        this.calm = gentle();
        this.guide.refresh();
        if (this.quality) this.setLevel(this.level);
      }),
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
      app.init({ width: Math.max(1, this.host.clientWidth), height: Math.max(1, this.host.clientHeight), background: 0x0e151f, antialias: !FAST, autoDensity: true, resolution: FAST ? 0.25 : 1, preference: "webgl", autoStart: false, sharedTicker: false }),
      document.fonts.load("800 40px 'Bricolage Grotesque Variable'"),
    ]);
    if (this.destroyed) return app.destroy({ removeView: true, releaseGlobalResources: true });
    this.app = app;
    const gl = app.canvas.getContext("webgl2");
    if (gl) this.countDraws(gl);
    this.host.appendChild(app.canvas);
    this.paint = new BrushMesh();
    this.world.addChild(this.paint.mesh);
    app.stage.addChild(this.world);
    this.quality = new AutoQuality(
      {
        rungs: LEVELS,
        key: "tripot.auto.thestick",
        oldKey: "tripot.2d.cran",
        density: 2,
        humble: 1,
        room: () => ({ w: Math.max(1, this.host.clientWidth), h: Math.max(1, this.host.clientHeight) }),
        set: (level, pixels) => this.setQuality(level, pixels),
      },
      gl,
    );
    this.quality.read();
    this.ro = new ResizeObserver(() => this.resting && this.still());
    this.ro.observe(this.host);
    // Arrivé après la fin, le classement est peut-être déjà là : une image du lieu, et rien d'autre.
    if (this.resting) this.still();
    else this.raf = requestAnimationFrame(this.frame);
    // Inputs échantillonnés à 60 Hz sur une minuterie dédiée : indépendants de la fréquence d'affichage.
    this.inputTimer = window.setInterval(this.inputTick, INPUT_MS);
  }

  /** Pauses finies dont l'horloge a tenu compte. */
  private resumed = 0;
  private readonly inputTick = () => {
    const now = performance.now();
    const dt = Math.min(250, now - this.lastInput);
    this.lastInput = now;
    // Banc d'essai : les paquets passent par un lien simulé, au rythme d'une horloge virtuelle.
    const tap = DEBUG ? (window as unknown as { __stickTap?: (bytes: Uint8Array) => void }).__stickTap : undefined;
    const paused = !tap && !!this.deps.client.state.room?.paused;
    const { resumed } = this.deps.client.state;
    if (this.resumed !== resumed) (this.resumed = resumed), this.net?.resume(now);
    if (!this.net || paused || this.view?.ended) return;
    this.acc += dt;
    while (this.acc >= TICK_MS) {
      this.acc -= TICK_MS;
      if (this.meSlot < 0) continue;
      const bytes = this.net.tickInput(this.controls.read(), now, now - this.acc);
      // Vide : arrêté faute de réponse, rien à dire à ce tick.
      if (!bytes.length) continue;
      if (tap) tap(bytes);
      else this.deps.client.sendBinary(bytes);
    }
  };

  private get meSlot(): number {
    return this.view?.players.find((p) => p.id === this.deps.client.state.playerId)?.slot ?? -1;
  }

  /** Un réseau neuf : autre manche, ou autre porteur. */
  private connect(v: StickView): void {
    const { client } = this.deps;
    this.term = client.term;
    this.net = new BrClient(this.meSlot >= 0 ? this.meSlot : 99, v.arena, v.round, client.guard?.());
    this.net.friends = (slot) => v.mode === "teams" && v.players.find((p) => p.slot === slot)?.team === v.players.find((p) => p.slot === this.meSlot)?.team;
  }

  private onView(v: StickView): void {
    this.view = v;
    // La partie a changé de main : le même monde, à quelques instants près. L'image reste ce qu'elle est.
    if (this.net && this.round === v.round && this.term !== this.deps.client.term && !v.ended) this.connect(v);
    if (!this.net || this.round !== v.round) {
      // Le même terrain que le serveur, ou rien : au moindre écart, on prend le sien.
      if (trust(v.ground, v.seal)) {
        this.swapped++;
        console.error(`TheStick : terrain différent de celui du serveur, le sien est repris (${v.arena})`);
      }
      // Nouvelle manche : autre arène, corps neufs, et l'on repart tout de suite.
      this.round = v.round;
      if (this.app) Object.assign(this.cam, viewOf(arenaOf(v), this.app.screen.width, this.app.screen.height));
      this.connect(v);
      this.latest = null;
      this.fx.clear();
      this.touched.clear();
      for (const f of this.figs.values()) f.body.renew();
      this.flown = this.lain = 0;
      this.began = performance.now();
      this.word.hidden = true;
      this.told = -1;
      this.whole.clear();
      Object.assign(this.moment, { length: 0, gone: true });
    }
    // Le résultat arrive avant l'image du KO, montrée un peu en retard : c'est elle qui l'annonce.
    if (v.last < 0 || !this.hud.childElementCount) this.renderScore(v);
    if (v.last >= 0 && this.told !== v.round) {
      clearTimeout(this.tellTimer);
      this.tellTimer = window.setTimeout(() => this.conclude(), 700);
    }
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
        /** Nouvelle manche, dans un film où le serveur ne parle plus. */
        show: (view: StickView) => this.onView(view),
        /** Le terrain tel que cette page l'a construit, à comparer à celui du serveur. */
        terrain: () => JSON.stringify(arenaOf(this.view!)),
        /** Combien de fois il a fallu prendre le terrain du serveur : toujours zéro, sinon il y a un défaut. */
        swapped: () => this.swapped,
        /** Où regarde la caméra : pour suivre l'action de près dans un film. */
        camera: () => ({ ...this.cam, w: this.app?.screen.width ?? 0, h: this.app?.screen.height ?? 0 }),
        pending: () => this.net?.pendingCount ?? 0,
        heard: () => this.net?.heard ?? 0,
        corrections: () => this.net?.corrections.slice(-50) ?? [],
      };
    }
  }

  // --- Boucle ---------------------------------------------------------------------------

  private readonly frame = (now: number) => {
    if (this.destroyed || !this.app) return;
    this.raf = requestAnimationFrame(this.frame);
    // En pause, l'arène est figée : une image de temps en temps suffit.
    const { quality } = this;
    if (!quality || (!FAST && !quality.cadence.due(now, this.deps.client.state.room?.paused ? 2 : Infinity))) return;
    const started = performance.now();
    const raw = now - this.last;
    const dt = Math.min(250, raw);
    this.last = now;
    // Un geste dû passe avant l'image : la minuterie peut avoir quelques millisecondes de retard, le corps s'arrêterait d'autant.
    if (this.acc + started - this.lastInput >= TICK_MS) this.inputTick();
    this.net?.decay(dt);
    const rs = this.net?.render(now) ?? null;
    if (rs) {
      this.latest = rs;
      // Un nouveau cran se prend avant de dessiner : jamais une image vide entre deux tailles.
      quality.step(now, { dt: raw, paced: !this.deps.client.state.room?.paused, whole: true, quiet: true, cpu: this.spent });
      const events = this.net!.events;
      this.touches(rs);
      for (const e of events) this.onEvent(e, rs);
      events.length = 0;
      this.draw(rs, now, dt);
      this.renderHud(rs);
      this.drawn.calls = this.drawn.triangles = 0;
      const { app } = this;
      quality.clock.around(() => app.render());
      const { fps, why } = quality.cadence.limit;
      this.spent += (performance.now() - started - this.spent) * 0.1;
      reportFrame("arène", started, { ...this.drawn, geometries: 1, textures: this.figs.size, level: quality.level, auto: quality.auto, gpu: quality.clock.ms, pixels: quality.pixels, scale: app.renderer.resolution / (window.devicePixelRatio || 1), limit: fps, why });
    }
  };

  // --- Qualité ---------------------------------------------------------------------------

  /** Prend ce cran, et autant de pixels que la qualité en permet : la taille du dessin reste celle de la fenêtre. */
  private setQuality(level: number, pixels: number): number {
    const app = this.app!;
    const { clientWidth: w, clientHeight: h } = this.host;
    if (level !== this.level) this.setLevel(level);
    if (!w || !h) return pixels;
    const full = window.devicePixelRatio || 1;
    const ratio = Math.min(full, Math.sqrt(pixels / (w * h)));
    // À un rien de la pleine finesse, on la prend : un pixel calculé pour un pixel de la dalle, sans étirement.
    app.renderer.resize(w, h, FAST ? 0.25 : ratio > full * 0.97 ? full : ratio);
    // Au classement, plus rien ne dessine : l'image fixe se refait à sa nouvelle taille.
    if (this.resting && !this.stilling) this.still();
    return app.canvas.width * app.canvas.height;
  }

  private setLevel(level: number): void {
    this.level = level;
    this.fx.density = LEVELS[level]!.density * (this.calm ? 0.5 : 1);
    this.shaker.strength = this.calm ? 0 : SHAKES[shakePref.get()];
  }

  // --- Dessin ----------------------------------------------------------------------------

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

  /**
   * Caméra large et presque fixe : toute l'arène tient dans l'écran, comme une scène. Elle penche un peu du
   * côté des joueurs, et se rapproche quand un KO est joué.
   */
  private frameFighters(rs: RenderState, dt: number): void {
    let [x, y, n] = [0, 0, 0];
    for (const f of rs.fighters) {
      if (f.act === Act.Dead || f.lives <= 0) continue;
      x += Math.max(0, Math.min(ARENA_W, f.x));
      y += Math.max(100, Math.min(ARENA_H, f.y));
      n++;
    }
    const { width, height } = this.app!.screen;
    const slim = width < 640;
    const mx = n ? x / n : ARENA_W / 2;
    const my = n ? y / n : ARENA_H / 2;
    // Un petit terrain se voit de plus près : le cadre se cale sur lui, puis ne bouge plus.
    const lift = this.headroom(width, height);
    const frame = viewOf(arenaOf(this.view!), width, height - lift);
    const [gx, gy] = slim ? [mx, my - 60] : [frame.x, frame.y];
    const z = slim ? height / 760 : frame.z;

    const k = 1 - Math.pow(0.05, dt / 1000);
    this.cam.x += (gx - this.cam.x) * k;
    this.cam.y += (gy - this.cam.y) * k;
    this.cam.z = z;
    this.shaker.update(dt);
    const near = this.calm ? 0 : this.focus * (this.moment.last ? 1 : 0.35);
    this.kick *= Math.exp(-dt / 85);
    const cz = z * (1 + 0.34 * near) * (1 + this.kick);
    const cx = this.cam.x + (this.moment.x - this.cam.x) * 0.5 * near;
    const cy = this.cam.y + (this.moment.y - this.cam.y) * 0.5 * near;
    this.world.scale.set(cz);
    this.world.position.set(width / 2 - cx * cz + this.shaker.x, lift + (height - lift) / 2 - cy * cz + this.shaker.y);
  }

  /** Hauteur laissée à la carte des touches au-dessus de l'arène : nulle presque toujours, décidée à chaque manche. */
  private headroom(width: number, height: number): number {
    if (this.liftedRound === this.round) return this.lifted;
    const box = this.guide.open ? this.guide.box() : null;
    // La carte pas encore posée : on redemandera à l'image suivante.
    if (this.guide.open && !box) return 0;
    const arena = arenaOf(this.view!);
    this.liftedRound = this.round;
    return (this.lifted = box && coversGround(arena, bareOf(arena), viewOf(arena, width, height), { width, height }, box) ? box.bottom : 0);
  }

  /** La carte des touches s'efface tant qu'un bonhomme est derrière elle. */
  private veilCard(rs: RenderState, scale: number, at: { x: number; y: number }): void {
    if (!this.guide.open) return;
    const box = this.guide.box();
    if (!box) return;
    this.guide.veil(rs.fighters.some((f) => this.seen(f) && f.x * scale + at.x + 30 * scale > box.left && f.x * scale + at.x - 30 * scale < box.right && (f.y - 100) * scale + at.y < box.bottom));
  }

  private draw(rs: RenderState, now: number, dt: number): void {
    const { app, paint } = this;
    if (!app || !paint) return;
    if (app.screen.width !== this.host.clientWidth || app.screen.height !== this.host.clientHeight) this.quality?.refit();
    this.frameFighters(rs, dt);
    const q = app.renderer.resolution;
    paint.tune(app.screen.width * q, app.screen.height * q, this.calm ? 0 : Math.floor(now / 60) % 97);
    // Décor mobile et événement, au tick où je joue.
    const tick = this.net!.stageTick(now);
    const env = this.net!.scene(tick);
    const arena = arenaOf(this.view!);

    const b = paint.begin();
    const dark = darkness(rs.hazard, tick);
    backdrop(b, arena, this.cam, tick);
    // Plus de lumière : une lueur au fond, et tout ce qui est devant n'est qu'une ombre.
    if (dark) b.home().rect(-900, -900, ARENA_W + 1800, ARENA_H + 1800, 0x07090d, dark * 0.9);
    if (dark === 1) b.halo(ARENA_W / 2, 470, 860, 0x8d8a92, 0.62);
    stage(b, arena, env, tick, rs.hazard, this.net!.cracks);
    this.shatter(env, arena.fragile);
    this.landings(rs);
    this.drawMoment(b, dt);
    for (const f of rs.fighters) this.pose(f, env, dt);
    for (const it of rs.items) this.object(b, it, now);
    this.lain = 0;
    for (const it of rs.items)
      if (it.kind < 100 && this.lain < 8) {
        this.lying[this.lain * 2] = it.x;
        this.lying[this.lain++ * 2 + 1] = it.y;
      }
    for (const f of rs.fighters) {
      const fig = this.figs.get(f.slot)!;
      if (this.seen(f)) drawTrails(b, f, fig.body, fig.color);
    }
    // Moi en dernier : jamais caché derrière les autres.
    for (let k = 0; k <= rs.fighters.length; k++) {
      const f = k < rs.fighters.length ? rs.fighters[k]! : rs.fighters.find((x) => x.local);
      if (!f || (f.local && k < rs.fighters.length) || !this.seen(f)) continue;
      const fig = this.figs.get(f.slot)!;
      if (dark !== 1 && rs.fighters.some((o, i) => (f.local ? !o.local : i < k && !o.local) && this.seen(o) && Math.abs(o.x - f.x) < 46 && Math.abs(o.y - f.y) < 80)) detach(b, fig.body, mixed(toneFor(arena).sky, toneFor(arena).haze, 0.6));
      // Protégé après son apparition : il pâlit et revient. Jamais effacé, on se perdrait de vue.
      const safe = f.inv > RISING ? (this.calm ? 0.5 : 0.35 + 0.35 * Math.sin(now / 45)) : 0;
      drawStickman(b, f, fig.body, dark === 1 ? SHADE : safe ? mixed(fig.color, 0xffffff, safe) : fig.color, now);
      // Dans le noir, seule cette flèche dit encore qui l'on est : elle reprend sa grande taille.
      if (f.local) marker(b, fig.body, f.y, fig.color, dark === 1 ? 0.8 : 1 - (now - this.began - 1500) / 600, this.calm ? 0 : Math.sin(now / 160) * 3);
    }
    foreground(b, arena, tick);
    this.beacons(b, rs);
    omens(b, arena, rs.hazard, tick);
    this.herald(rs.hazard, tick);
    if (env.pace < 1) this.linger(rs, dt);
    this.fx.draw(b, this.moment.gone ? dt : dt * 0.3);
    // Le lieu suivant s'ouvre en fondu, sans retenir les commandes.
    const veil = 1 - (now - this.began) / 280;
    if (veil > 0) b.home().rect(-900, -900, ARENA_W + 1800, ARENA_H + 1800, 0x07090d, Math.min(1, veil));
    paint.end();
    const me = rs.fighters[this.meSlot];
    const [scale, at] = [this.world.scale.x, this.world.position];
    this.veilCard(rs, scale, at);
    this.guide.quiet = !this.moment.gone;
    this.guide.update(rs, me?.local ? me : undefined, env, now, (me?.x ?? 0) * scale + at.x, ((me?.y ?? 0) - 118) * scale + at.y);
  }

  /** Qui sort du cadre se montre au bord : une pastille à sa couleur, et une pointe vers lui. */
  private beacons(b: Brush, rs: RenderState): void {
    const { width, height } = this.app!.screen;
    const { x: z } = this.world.scale;
    const at = this.world.position;
    const pad = 30 / z;
    const [l, r, t, d] = [-at.x / z + pad, (width - at.x) / z - pad, -at.y / z + pad, (height - at.y) / z - pad];
    for (const f of rs.fighters) {
      if (!this.seen(f)) continue;
      const [fx, fy] = [f.x, f.y - 40];
      if (fx > l - pad - 14 && fx < r + pad + 14 && fy > t - pad - 34 && fy < d + pad + 34) continue;
      const x = Math.max(l, Math.min(r, fx));
      const y = Math.max(t, Math.min(d, fy));
      const color = this.figs.get(f.slot)!.color;
      b.home().disc(x, y, 15 / z, 0x0c0b0d).disc(x, y, 11 / z, color);
      b.at(x, y, Math.atan2(fy - y, fx - x), 1 / z).points([18, -9, 29, 0, 18, 9]).fill(color).home();
    }
  }

  /** Éliminé, son pantin continue de tomber jusqu'à sortir de l'écran. */
  private seen(f: RenderFighter): boolean {
    return f.act !== Act.Dead && (f.lives > 0 || f.act === Act.Stun);
  }

  /** Objets au sol à l'image d'avant : x, y… pour savoir d'où vient ce qu'on ramasse. */
  private readonly lying = new Float32Array(16);
  private lain = 0;

  private object(b: Brush, it: ShownItem, now: number): void {
    let { x, y } = it;
    const p = it.by > 0 && it.age < 5 ? this.figs.get(it.by - 1)?.body : undefined;
    if (p) {
      // Il part de la main, pas d'un point à côté.
      const k = (1 - it.age / 5) ** 2;
      x += (p.x(Pt.HandA) - x) * k;
      y += (p.y(Pt.HandA) - y) * k;
    }
    if (it.kind === 100 + Proj.Grappin) {
      const hand = this.figs.get(it.by - 1)?.body;
      if (hand) b.home().move(hand.x(Pt.HandA), hand.y(Pt.HandA)).line(x, y).stroke(2.4, DARK);
    }
    drawLoose(b, it, x, y, now);
  }

  /** Projectiles de l'image d'avant : numéro, x, y, genre. Celui qui disparaît s'est écrasé là. */
  private readonly flying = new Float32Array(48);
  private flown = 0;

  private landings(rs: RenderState): void {
    for (let k = 0; k < this.flown; k++) {
      const id = this.flying[k * 4]!;
      if (rs.items.some((it) => it.id === id)) continue;
      const [x, y, kind] = [this.flying[k * 4 + 1]!, this.flying[k * 4 + 2]!, this.flying[k * 4 + 3]!];
      const dust = this.dust;
      if (kind === 100 + Proj.Enclume) {
        this.fx.chips(x, y, 0, 14, dust);
        this.fx.dust(x, y, 0, 12, dust, 17);
        this.shaker.add(0.55, 0, 1);
        sfx.thud(1);
      } else if (kind === 100 + Proj.Fleche || kind === 100 + Proj.Grappin) this.fx.dust(x, y, 0, 3, 0xe8edf2, 4);
      else if (kind === 100 + Proj.Boulet) {
        this.fx.chips(x, y, 0, 12, dust);
        this.shaker.add(0.5, 0, 1);
        sfx.thud(1);
      }
    }
    this.flown = 0;
    for (const it of rs.items) {
      if ((it.kind < 100 && it.by <= 0) || this.flown >= 12) continue;
      const at = this.flown++ * 4;
      this.flying[at] = it.id;
      this.flying[at + 1] = it.x;
      this.flying[at + 2] = it.y;
      this.flying[at + 3] = it.kind;
      const fig = this.figs.get(it.by - 1);
      if (!fig || it.age > 4 || it.id <= fig.threw || it.kind === 100 + Proj.Fleche) continue;
      fig.threw = it.id;
      fig.body.fling();
      sfx.throw();
    }
  }

  /** Il vient de prendre quelque chose : l'objet monte du sol à sa main. */
  private lift(f: RenderFighter, body: Body): void {
    let best = 90;
    for (let k = 0; k < this.lain; k++) {
      const d = Math.abs(this.lying[k * 2]! - f.x) + Math.abs(this.lying[k * 2 + 1]! - f.y) * 0.5;
      if (d >= best) continue;
      best = d;
      body.pick(this.lying[k * 2]!, this.lying[k * 2 + 1]!);
    }
  }

  /** Dalles fragiles debout à l'image d'avant : celle qui vient de céder vole en éclats. */
  private readonly whole = new Map<number, { x: number; y: number; w: number }>();
  private shatter(env: Env, fragile: readonly number[] | undefined): void {
    for (const i of fragile ?? []) {
      const s = env.solids[i];
      const was = this.whole.get(i);
      if (s && s.y < 3000) {
        this.whole.set(i, { x: s.x, y: s.y, w: s.w });
        continue;
      }
      if (!was) continue;
      this.whole.delete(i);
      for (let k = 0; k < was.w / 60; k++) this.fx.chips(was.x + 30 + k * 60, was.y + 6, 0, 4, k % 2 ? this.dust : 0xffffff);
      sfx.shatter();
    }
  }

  /** Le bruit d'un événement qui s'annonce, puis celui de son arrivée. Le décor montre, l'oreille prévient. */
  private heard = "";
  private herald(hz: Hazard | null, tick: number): void {
    const { t, on, over } = hazardPhase(hz, tick);
    const stage = !hz || over || t < 0 ? "" : `${hz.from} ${on}`;
    if (stage === this.heard) return;
    this.heard = stage;
    if (stage) sfx.omen(hz!.kind, on);
  }

  /** Au ralenti, chaque corps laisse des images de lui derrière. */
  private linger(rs: RenderState, dt: number): void {
    this.ghost += dt;
    if (this.ghost > 90) {
      this.ghost = 0;
      for (const f of rs.fighters) if (this.seen(f)) this.fx.dust(f.x, f.y - 40, 0, 1, this.figs.get(f.slot)!.color, 5);
    }
  }
  private ghost = 0;

  private get dust(): number {
    return toneFor(arenaOf(this.view!)).edge;
  }

  /** Met à jour un corps et ce qu'il soulève : poussière, bruits. */
  private pose(f: RenderFighter, env: Env, dt: number): void {
    const fig = this.figs.get(f.slot) ?? this.figure(f.slot);
    const { around, body } = fig;
    around.solids = env.solids;
    around.gap = 999;
    let [left, right] = [false, false];
    for (const s of env.solids) {
      if (f.x > s.x - 14 && f.x < s.x + s.w + 14 && s.y >= f.y - 3) around.gap = Math.min(around.gap, Math.max(0, s.y - f.y));
      if (!f.ground || Math.abs(s.y - f.y) > 3) continue;
      if (f.x - 24 > s.x && f.x - 24 < s.x + s.w) left = true;
      if (f.x + 24 > s.x && f.x + 24 < s.x + s.w) right = true;
    }
    around.edge = !f.ground || left === right ? 0 : left ? 1 : -1;
    const last = this.view!.last;
    around.outcome = last < 0 ? 0 : this.view!.players[f.slot]?.team === this.view!.players[last]?.team ? 1 : -1;
    if (f.act === Act.Dead) {
      body.renew();
      return;
    }
    if (f.item && !fig.item) this.lift(f, body);
    fig.item = f.item;
    body.update(f, dt, around, this.calm);
    const dust = this.dust;
    this.crash(f, fig, dust);
    if (body.landed > 0.25) this.fx.dust(f.x, f.y, 0, 2 + body.landed * 5, 0xe8edf2, 4 + body.landed * 3);
    if (body.leapt === 1) this.fx.dust(f.x, f.y, -f.vx * 0.2, 3, 0xe8edf2, 4);
    if (body.started) this.fx.dust(f.x - f.face * 12, f.y, -f.face * 130, 3, 0xe8edf2, 4);
    if (body.skidding && Math.random() < dt / 34) this.fx.dust(f.x + Math.sign(f.vx) * 16, f.y, f.vx * 0.35, 1, 0xe8edf2, 4);
    if (!f.local) return;
    // Mes propres bruits partent avec mon geste, sans attendre le serveur.
    if (body.leapt) sfx.step();
    if (body.landed > 0.45) sfx.land(body.landed);
    if (body.swung) sfx.swing(f.item === Item.Epee || f.item === Item.Poele);
  }

  /** Mes coups qui viennent de porter à l'écran : le contact se montre tout de suite, sans promettre plus. */
  private touches(rs: RenderState): void {
    const list = this.net!.touches;
    for (const t of list) {
      const me = rs.fighters[this.meSlot];
      if (!me) break;
      const angle = (attackDef(me).angle * Math.PI) / 180;
      const [ux, uy] = me.actDir === 1 ? [0, -1] : [Math.cos(angle) * me.face, -Math.sin(angle)];
      this.touched.set(t.v, { tick: rs.tick, x: t.x, y: t.y, ux, uy });
      this.contact(t.v, t.x, t.y, ux, uy, Math.min(0.45, t.kb / 1300), true);
    }
    list.length = 0;
    // Le serveur l'accorde : c'est là, et là seulement, que part le grand effet. Les deux sont encore figés.
    for (const g of this.net!.granted) {
      const t = this.touched.get(g.v);
      if (t && rs.tick - t.tick < 70) this.boom(g.v, t.x, t.y, t.ux, t.uy, g.kb, true);
    }
    this.net!.granted.length = 0;
  }

  /** Le poing touche : une petite étoile, un claquement, et le corps commence à se plier. Vrai pour tout coup, fort ou faible. */
  private contact(slot: number, x: number, y: number, ux: number, uy: number, blow: number, mine: boolean): void {
    const fig = this.figs.get(slot);
    this.fx.hit(x, y, ux, uy, 0, fig?.color ?? 0xffffff);
    fig?.body.struck(ux, uy, blow, y);
    // Les coups des autres secouent moins : à quatre, on suit d'abord les siens.
    this.shaker.add(mine ? 0.3 : 0.14, ux, uy);
    sfx.punch(0);
  }

  /** Le coup compte, et voici sa force : à l'éclat, à la secousse, au cadre qui saute, au son, et au corps qui se plie. */
  private boom(slot: number, x: number, y: number, ux: number, uy: number, kb: number, mine: boolean): void {
    const level = kb >= HUGE ? 2 : kb >= HARD ? 1 : 0;
    const fig = this.figs.get(slot);
    fig?.body.press(Math.min(1, kb / 1300));
    if (!level) return;
    this.fx.hit(x, y, ux, uy, level, fig?.color ?? 0xffffff);
    this.shaker.add([0, 0.62, 1][level]! * (mine ? 1 : 0.5), ux, uy);
    if (!this.calm) this.kick = Math.max(this.kick, [0, 0.02, 0.05][level]! * (mine ? 1 : 0.5));
    sfx.punch(level);
  }

  /** Ce que soulève un corps projeté : départ, murs et sols qu'il cogne. */
  private crash(f: RenderFighter, fig: Figure, dust: number): void {
    const was = fig.was;
    const speed = Math.hypot(f.vx, f.vy);
    if (f.act === Act.Stun && f.stop === 0) {
      if (was.stop > 0 && speed > 500) sfx.fly(Math.min(1, speed / 2000));
      // Le sol ne vole en éclats que sous un coup fort : on part 1,6 fois plus vite que sa force (voir sim.ts).
      if (was.stop > 0 && speed > HARD * 1.4) {
        this.fx.dust(f.x, f.y - 20, -f.vx * 0.12, 6, 0xe8edf2, 5);
        if (fig.around.gap < 70) this.fx.chips(f.x, f.y + fig.around.gap, Math.sign(f.vx), 4 + Math.round(speed / 200), dust);
      } else if (was.vx * f.vx < 0 && Math.abs(was.vx) > 260) {
        const side = Math.sign(was.vx);
        this.fx.chips(f.x + side * 18, f.y - 30, -side, 9, dust);
        this.fx.dust(f.x + side * 14, f.y - 36, -side * 140, 6, 0xe8edf2, 5);
        this.shaker.add(Math.min(0.7, Math.abs(was.vx) / 1500), side, 0);
        sfx.thud(Math.min(1, Math.abs(was.vx) / 1200));
      } else if (was.vy > 500 && f.vy <= 0) {
        this.fx.chips(f.x, f.y, Math.sign(f.vx), 8, dust);
        this.fx.dust(f.x, f.y, 0, 8, 0xe8edf2, 5);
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
      this.fx.burst(m.x, m.y, 12, 760, 0xffffff, 60);
    }
    const k = this.focus;
    if (k <= 0) return;
    b.home().rect(-900, -900, ARENA_W + 1800, ARENA_H + 1800, 0x070b11, k * (m.last ? 0.66 : 0.34));
  }

  private figure(slot: number): Figure {
    const p = this.view?.players.find((x) => x.slot === slot);
    const fig: Figure = { body: new Body(), color: stickColor(p?.color ?? 0xffffff), around: { edge: 0, gap: 0, outcome: 0, solids: [] }, item: 0, threw: 0, was: { vx: 0, vy: 0, stop: 0 } };
    this.figs.set(slot, fig);
    return fig;
  }

  // --- Événements ------------------------------------------------------------------------------

  private onEvent(e: BrEvent, rs: RenderState): void {
    const who = (slot: number) => rs.fighters.find((x) => x.slot === slot);
    const colorOf = (slot: number) => this.figs.get(slot)?.color ?? 0xffffff;
    switch (e.e) {
      case "hit": {
        const v = who(e.v);
        if (!v) break;
        // Mon coup a déjà fait son éclat quand je l'ai vu toucher ; le serveur ne fait que confirmer.
        const shown = e.a === this.meSlot && e.a !== e.v && rs.tick - (this.touched.get(e.v)?.tick ?? -999) < 70;
        this.touched.delete(e.v);
        if (!shown) {
          const speed = Math.hypot(v.vx, v.vy) || 1;
          const side = v.act === Act.Stun ? v.vx / speed : v.x >= e.x ? 0.8 : -0.8;
          const mine = v.local || e.a === this.meSlot;
          const uy = v.act === Act.Stun ? v.vy / speed : -0.5;
          this.contact(e.v, e.x, e.y, side, uy, Math.min(1, e.kb / 1300), mine);
          this.boom(e.v, e.x, e.y, side, uy, e.kb, mine);
        }
        // Touché, moi : ça doit se sentir autant que quand je touche.
        if (v.local && e.a !== e.v) {
          this.fx.burst(v.x, v.y - 44, 9, 620, this.figs.get(e.v)?.color ?? 0xffffff, 30);
          this.shaker.add(0.55, Math.sign(v.x - e.x) || 1, 0);
        }
        if (e.fatal) this.suspend(v, e.fatal === 2);
        break;
      }
      case "ko": {
        const dx = e.x <= 1 ? 1 : e.x >= ARENA_W - 1 ? -1 : 0;
        const dy = dx ? 0 : e.y <= 1 ? 1 : -1;
        this.fx.column(e.x, e.y, dx, dy, colorOf(e.v));
        this.shaker.add(1);
        sfx.ko();
        break;
      }
      case "pick": {
        const f = who(e.p);
        if (f) sfx.pick();
        break;
      }
      case "fire": {
        if (e.power <= 100) {
          sfx.bow(e.power);
          break;
        }
        // Coup de canon : une gerbe à la gueule, et la secousse du recul.
        const f = who(e.p);
        if (f) this.fx.hit(f.x + (f.actDir ? 0 : f.face * 40), f.y - (f.actDir === 1 ? 92 : f.actDir === 2 ? 0 : 46), f.actDir ? 0 : f.face, f.actDir === 1 ? -1 : f.actDir === 2 ? 1 : 0, 1, 0xffb84a);
        this.shaker.add(f?.local ? 0.6 : 0.3, f ? -f.face : 0, 0);
        sfx.boom();
        break;
      }
      case "boom":
        this.fx.burst(e.x, e.y, 30, 900, 0xffb040, 120);
        this.shaker.add(0.85);
        sfx.boom();
        break;
      case "slip":
        sfx.slip();
        break;
      case "clang":
        this.fx.burst(e.x, e.y, 6, 380, 0xffffff);
        sfx.clang();
        break;
      case "disarm":
        sfx.squeak();
        break;
      case "swap":
        for (const f of rs.fighters) if (f.slot === e.a || f.slot === e.v) this.fx.burst(f.x, f.y - 40, 14, 420, colorOf(f.slot), 70);
        sfx.swap();
        break;
      case "bounce": {
        const f = who(e.p);
        if (f?.local) sfx.bounce();
        if (f && this.view?.arena === "train" && f.act === Act.Stun) this.fx.dust(f.x, 850, -520, 9, this.dust, 9);
        break;
      }
      case "respawn": {
        const f = who(e.p);
        if (f) this.fx.burst(f.x, f.y - 40, 9, 260, colorOf(e.p));
        break;
      }
      case "end":
        this.conclude();
        sfx.win();
        break;
      case "jump":
        break;
    }
  }

  // --- Interface DOM ------------------------------------------------------------------------

  /** Le compte à rebours ne se montre qu'à la fin : le reste du temps, rien ne couvre le jeu. */
  private renderHud(rs: RenderState): void {
    const sec = Math.max(0, Math.ceil(rs.ticksLeft / 60));
    if (sec === this.clock) return;
    this.clock = sec;
    this.timer.hidden = sec > 10 || (this.view?.last ?? -1) >= 0;
    this.timer.textContent = String(sec);
  }

  /** Manches gagnées, une par coin, chacun dans sa couleur. */
  /** Coupé du réseau : son bonhomme ne bouge plus, et le score doit dire pourquoi. */
  private lost(id: string): boolean {
    return this.deps.client.state.room?.players?.find((p) => p.id === id)?.connected === false;
  }
  private lostKey = "";
  update(s: ClientState): void {
    const key = (s.room?.players ?? []).filter((p) => !p.connected).map((p) => p.id).join();
    if (key === this.lostKey) return;
    this.lostKey = key;
    if (this.view) this.renderScore(this.view);
  }

  private renderScore(v: StickView): void {
    this.hud.replaceChildren(
      ...v.players.map((p) => {
        const el = h("span", { class: `stick-score corner-${p.slot}${v.last === p.slot ? " won" : ""}${this.lost(p.id) ? " away" : ""}`, attrs: { title: p.name } }, h("strong", {}, String(v.wins[p.slot] ?? 0)), h("em", {}, p.name), p.id === this.deps.client.state.playerId ? youTag() : null, this.lost(p.id) ? h("small", {}, "absent") : null);
        el.style.color = `#${stickColor(p.color).toString(16).padStart(6, "0")}`;
        return el;
      }),
    );
  }

  private swapped = 0;
  /** Manche dont le résultat est déjà affiché. */
  private told = -1;
  private tellTimer = 0;

  private conclude(): void {
    const v = this.view;
    if (!v || v.last < 0 || this.told === v.round || this.destroyed || this.resting) return;
    this.told = v.round;
    this.renderScore(v);
    this.lastWord(v);
  }

  /** Un grand mot, à la couleur du gagnant ; la manche suivante arrive toute seule. */
  private lastWord(v: StickView): void {
    const { by, src } = v.how;
    const kind = by < 0 && src < HAZARD_SRC ? "alone" : src >= HAZARD_SRC ? "hazard" : src > 0 ? "armed" : "thrown";
    const list = LAST_WORDS[kind];
    const winner = v.players.find((p) => p.slot === v.last);
    const text = list[(v.round * 7 + v.last) % list.length]!;
    this.word.textContent = text;
    // Court, il prend presque tout l'écran ; long, il tient encore sur une ligne.
    this.word.style.fontSize = `${Math.min(15, 84 / text.length)}vw`;
    this.word.style.color = `#${stickColor(winner?.color ?? 0xffffff).toString(16).padStart(6, "0")}`;
    this.word.hidden = false;
  }

  rules(): Node[] {
    const goal = this.view?.goal ?? 0;
    const rows: [string, string][] = [
      ["But", `On est éliminé en sortant de l'écran, et plus on a pris de coups, plus on vole loin. Le dernier debout gagne la manche${goal ? `, et à ${goal} manche${goal > 1 ? "s" : ""} le match` : ""}. Au bout du temps, les vies puis les dégâts départagent.`],
      ["Souris", "Clic gauche frappe, clic droit lance."],
    ];
    return [h("dl", { class: "rules" }, ...[...rows, ...Object.values(ITEMS).map((d) => [d.name, d.tip] as [string, string])].flatMap(([k, d]) => [h("dt", {}, k), h("dd", {}, d)]))];
  }

  leaving(): string {
    return this.view?.ended || this.meSlot < 0 ? "" : "Tu perds tes vies restantes, et les autres continuent sans toi.";
  }

  private renderEnd(): void {
    const v = this.view;
    if (!v?.ended) {
      clearTimeout(this.endTimer);
      this.endTimer = 0;
      clear(this.endBox);
      this.endBox.hidden = true;
      if (this.resting) {
        this.resting = false;
        if (this.app) this.raf = requestAnimationFrame(this.frame);
      }
      return;
    }
    // D'abord la danse du vainqueur, puis le classement (tout de suite si l'on arrive après la fin).
    if (!this.endTimer) {
      const wait = FAST || !this.latest ? 0 : VICTORY_MS;
      this.endTimer = window.setTimeout(() => this.showPodium(v), wait);
    }
  }

  /**
   * Le classement est affiché : la boucle s'arrête, il ne reste qu'une image fixe derrière lui. Le mot de la fin et la carte des touches
   * s'en vont.
   */
  private rest(): void {
    clearTimeout(this.tellTimer);
    this.word.hidden = true;
    this.timer.hidden = true;
    this.guide.close();
    if (this.resting) return;
    this.resting = true;
    cancelAnimationFrame(this.raf);
    this.still();
  }

  private stilling = false;
  /** Une image du lieu, sans boucle : la dernière reçue, ou le lieu seul quand on arrive après la fin. */
  private still(): void {
    const { app, paint, view, net } = this;
    if (!app || !paint || !view || !net) return;
    this.stilling = true;
    if (this.latest) this.draw(this.latest, performance.now(), 0);
    else {
      this.quality?.refit();
      const arena = arenaOf(view);
      const env = net.scene(0);
      const { width, height } = app.screen;
      const seen = viewOf(arena, width, height);
      this.world.scale.set(seen.z);
      this.world.position.set(width / 2 - seen.x * seen.z, height / 2 - seen.y * seen.z);
      const q = app.renderer.resolution;
      paint.tune(width * q, height * q, 0);
      const b = paint.begin();
      backdrop(b, arena, seen, 0);
      stage(b, arena, env, 0, null, net.cracks);
      foreground(b, arena, 0);
      paint.end();
    }
    app.render();
    this.stilling = false;
  }

  private showPodium(v: StickView): void {
    if (!v.ended || this.destroyed) return;
    this.rest();
    clear(this.endBox);
    const name = (slot: number) => v.players.find((p) => p.slot === slot)?.name ?? "?";
    const title = v.mode === "teams" ? `L'équipe ${v.ended.team + 1} gagne` : `${name(v.ended.winner)} gagne`;
    const list = h(
      "ol",
      { class: "ranking" },
      ...v.ended.ranking.map((slot) => h("li", {}, h("span", { class: "pname" }, name(slot)), slot === this.meSlot ? youTag() : null, h("span", { class: "score" }, `${v.wins[slot]} manche${v.wins[slot]! > 1 ? "s" : ""}, ${v.ended!.kos[slot]} KO`))),
    );
    this.endBox.append(
      h(
        "div",
        { class: "podium-card" },
        h("p", { class: "muted" }, "Fin du match"),
        h("h1", {}, title),
        list,
        this.deps.isHost()
          ? h("button", { class: "btn primary", on: { click: () => this.deps.client.act({ t: "room.end" }) } }, "Retour à la salle")
          : h("p", { class: "muted" }, "L'hôte peut relancer une partie depuis la salle."),
      ),
    );
    this.endBox.hidden = false;
  }

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.ro?.disconnect();
    this.quality?.dispose();
    clearInterval(this.inputTimer);
    clearTimeout(this.endTimer);
    clearTimeout(this.tellTimer);
    this.controls.destroy();
    for (const u of this.unsub) u();
    this.paint?.destroy();
    // Pixi laisse le contexte WebGL au ramasse-miettes : on le rend tout de suite, il y en a peu par onglet.
    const gl = this.app?.canvas.getContext("webgl2");
    this.app?.destroy({ removeView: true, releaseGlobalResources: true }, { children: true, texture: true, textureSource: true });
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    this.app = null;
    stopReporting("arène");
  }
}
