import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Sprite, Text, type Texture } from "pixi.js";
import { Act, ARENA_H, ARENA_W, BOW_MAX, BrClient, HAZARDS, ITEMS, ITEM_NAMES, Item, TICK_MS, WARN, hazardPhase, type BrEvent, type RenderState, type StickView } from "@tripot/shared";
import type { ClientState } from "../../net/client.js";
import { palette } from "../../theme.js";
import { sfx } from "../../sound.js";
import { reportFrame, stopReporting } from "../../perf.js";
import { clear, dot, h } from "../../ui/dom.js";
import { modal } from "../../ui/kit.js";
import { FAST } from "../common/prefs.js";
import type { GameScreen, GameScreenDeps } from "../registry.js";
import { ArenaArt } from "./arena-art.js";
import { Controls } from "./controls.js";
import { drawObject, drawStickman } from "./figures.js";
import { darkness, drawHazard } from "./hazard-art.js";

/*
 * Écran TheStick. Boucle d'input à pas fixe (60 Hz) : chaque tick lit les commandes, prédit son
 * bonhomme (BrClient.tickInput) et envoie le paquet binaire. Le rendu (requestAnimationFrame)
 * affiche son bonhomme prédit et les autres interpolés dans le passé ; aucune attente réseau.
 */

const ONOMATO = ["PAF !", "BIM !", "VLAN !", "POUF !", "BONK !", "SBAM !", "TCHAC !"];
/** Mots affichés sur les coups : dessinés une fois, teintés et réutilisés. */
const WORDS = [...ONOMATO, "KO !", "BOUM !", "GLIIISSE", "DING !", "COUIC !", "À TA PLACE !", ...Object.values(ITEM_NAMES).map((n) => `+ ${n}`)];
const FX_POOL = 20;

interface Fx {
  node: Container;
  life: number;
  max: number;
  update: (k: number) => void;
}

/** Une fiche de joueur : créée une fois, mise à jour seulement quand quelque chose change. */
interface Card {
  el: HTMLElement;
  dmg: HTMLElement;
  lives: HTMLElement;
  item: HTMLElement;
  key: string;
}

const mood = (dmg: number) => (dmg > 120 ? "en miettes" : dmg > 60 ? "sonné" : dmg > 0 ? "cabossé" : "intact");

export class TheStickScreen implements GameScreen {
  readonly el: HTMLElement;
  private app: Application | null = null;
  private readonly world = new Container();
  private readonly hazardLayer = new Graphics();
  private readonly itemLayer = new Graphics();
  private readonly hazardFront = new Graphics();
  private readonly figLayer = new Container();
  private readonly fxLayer = new Container();
  private readonly figs = new Map<number, { g: Graphics; label: Text }>();
  private art: ArenaArt | null = null;
  private fx: Fx[] = [];
  private readonly sparks: Graphics[] = [];
  private readonly words = new Map<string, Texture>();
  private readonly wordSprites: Sprite[] = [];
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
  private shake = 0;
  private cam = { x: ARENA_W / 2, y: ARENA_H / 2, z: 1 };
  private destroyed = false;
  private latest: RenderState | null = null;
  private readonly unsub: (() => void)[] = [];
  private readonly host = h("div", { class: "stick-stage" });
  private readonly hud = h("div", { class: "stick-hud" });
  private readonly timer = h("div", { class: "stick-timer" });
  private readonly help = h("div", { class: "stick-help" });
  /** Annonce d'un événement, et mode d'emploi de l'objet qu'on vient de ramasser. */
  private readonly alert = h("div", { class: "stick-alert", attrs: { hidden: true, role: "status" } });
  private readonly tip = h("p", { class: "stick-tip", attrs: { hidden: true } });
  private alerted = 0;
  private tipTimer = 0;
  private readonly endBox = h("div", { class: "podium wide", attrs: { hidden: true } });

  readonly tools: HTMLElement[] = [
    h("button", { class: "bar-btn", on: { click: () => this.showControls() } }, "Commandes"),
    h("button", { class: "bar-btn", on: { click: () => this.confirmQuit() } }, "Quitter"),
  ];

  constructor(private readonly deps: GameScreenDeps) {
    this.el = h("section", { class: "stick" }, this.host, this.timer, this.hud, this.alert, this.tip, this.help, this.endBox);
    this.renderHelp();
    // L'aide s'efface seule après quelques secondes de jeu ; « Commandes » la remplace.
    const hide = window.setTimeout(() => (this.help.hidden = true), 14_000);
    this.unsub.push(
      () => clearTimeout(hide),
      deps.client.onGame((v) => this.onView(v as StickView)),
      deps.client.onBinary((data) => this.net?.onSnapshot(data, performance.now())),
    );
    const g = deps.client.state.game;
    if (g) this.onView(g.view as StickView);
    this.controls.onPad = (name) => deps.toast(`Manette reconnue : ${name}. Bas pour sauter, gauche pour frapper, droite pour ramasser.`);
    void this.init();
  }

  private async init(): Promise<void> {
    const app = new Application();
    await Promise.all([
      app.init({ resizeTo: this.host, background: palette.ink, antialias: !FAST, autoDensity: true, resolution: FAST ? 0.25 : Math.min(window.devicePixelRatio || 1, 2), preference: "webgl", autoStart: false, sharedTicker: false }),
      document.fonts.load("800 40px 'Bricolage Grotesque Variable'"),
    ]);
    if (this.destroyed) return app.destroy({ removeView: true, releaseGlobalResources: true });
    this.app = app;
    const gl = app.canvas.getContext("webgl2");
    if (gl) this.countDraws(gl);
    this.host.appendChild(app.canvas);
    this.world.addChild(this.hazardLayer, this.itemLayer, this.figLayer, this.hazardFront, this.fxLayer);
    app.stage.addChild(this.world);
    this.makeFxPool(app);
    if (this.view) this.setArena(this.view.arena);
    this.raf = requestAnimationFrame(this.frame);
    // Inputs échantillonnés à 60 Hz sur une minuterie dédiée : indépendants de la fréquence d'affichage.
    this.inputTimer = window.setInterval(this.inputTick, 4);
  }

  private readonly inputTick = () => {
    const now = performance.now();
    const dt = Math.min(250, now - this.lastInput);
    this.lastInput = now;
    const paused = this.deps.client.state.room?.paused;
    if (!this.net || paused || this.view?.ended) return;
    this.acc += dt;
    while (this.acc >= TICK_MS) {
      this.acc -= TICK_MS;
      if (this.meSlot >= 0) this.deps.client.sendBinary(this.net.tickInput(this.controls.read(), now));
    }
  };

  private get meSlot(): number {
    return this.view?.players.find((p) => p.id === this.deps.client.state.playerId)?.slot ?? -1;
  }

  private onView(v: StickView): void {
    const first = !this.view || this.view.arena !== v.arena;
    this.view = v;
    if (!this.net) this.net = new BrClient(this.meSlot >= 0 ? this.meSlot : 99, v.arena);
    if (first && this.app) this.setArena(v.arena);
    this.renderEnd();
    if (location.search.includes("debug")) {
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
        pending: () => this.net?.pendingCount ?? 0,
        corrections: () => this.net?.corrections.slice(-50) ?? [],
      };
    }
  }

  // --- Boucle ---------------------------------------------------------------------------

  private readonly frame = (now: number) => {
    if (this.destroyed || !this.app) return;
    const started = performance.now();
    const dt = Math.min(250, now - this.last);
    this.last = now;
    this.net?.decay(dt);
    const rs = this.net?.render(now) ?? null;
    if (rs) {
      this.latest = rs;
      for (const e of this.net!.events.splice(0)) this.onEvent(e, rs);
      this.draw(rs, now, dt);
      this.renderHud(rs);
      this.drawn.calls = this.drawn.triangles = 0;
      this.app.render();
      reportFrame("arène", started, { ...this.drawn, geometries: this.figs.size + FX_POOL + 1, textures: 6 + this.words.size + this.figs.size });
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  // --- Dessin ----------------------------------------------------------------------------

  private setArena(id: string): void {
    this.art?.destroy();
    this.art = new ArenaArt(id);
    this.world.addChildAt(this.art.back, 0);
    this.world.addChild(this.art.front);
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

  private draw(rs: RenderState, now: number, dt: number): void {
    const app = this.app;
    if (!app) return;
    // Caméra : cadre tous les bonhommes vivants, zoom borné, mouvements amortis.
    const alive = rs.fighters.filter((f) => f.act !== Act.Dead && f.lives > 0);
    const xs = alive.map((f) => f.x);
    const ys = alive.map((f) => f.y - 40);
    const minX = Math.min(...xs, 400) - 260;
    const maxX = Math.max(...xs, 1200) + 260;
    const minY = Math.min(...ys, 250) - 220;
    const maxY = Math.max(...ys, 700) + 160;
    const { width, height } = app.screen;
    const targetZ = Math.max(0.45, Math.min(1.25, Math.min(width / (maxX - minX), height / (maxY - minY))));
    const k = 1 - Math.pow(0.02, dt / 1000);
    this.cam.x += ((minX + maxX) / 2 - this.cam.x) * k;
    this.cam.y += ((minY + maxY) / 2 - this.cam.y) * k;
    this.cam.z += (targetZ - this.cam.z) * k;
    this.shake *= Math.pow(0.002, dt / 1000);
    const sx = (Math.random() - 0.5) * this.shake;
    const sy = (Math.random() - 0.5) * this.shake;
    this.world.scale.set(this.cam.z);
    this.art?.parallax(this.cam.x, this.cam.y);
    this.world.position.set(width / 2 - this.cam.x * this.cam.z + sx, height / 2 - this.cam.y * this.cam.z + sy);

    // Décor mobile et événement, au tick où je joue.
    const tick = this.net!.stageTick(now);
    const env = this.net!.env(Math.round(tick));
    this.art?.update(env, rs.hazard, tick);
    drawHazard(this.hazardLayer, this.hazardFront, this.view!.arena, rs.hazard, tick, env);
    const dark = darkness(rs.hazard, tick);
    if (this.art) this.art.back.tint = this.art.front.tint = dark ? (dark < 1 ? 0x6b5a70 : 0x120b16) : 0xffffff;
    this.itemLayer.alpha = dark ? 1 - dark * 0.93 : 1;
    this.announce(rs, tick);

    // Objets et projectiles.
    const ig = this.itemLayer.clear();
    for (const it of rs.items) drawObject(ig, it.kind, it.sub, it.x, it.y, it.a / 40, now);

    // Bonhommes.
    const seen = new Set<number>();
    for (const f of rs.fighters) {
      seen.add(f.slot);
      let fig = this.figs.get(f.slot);
      if (!fig) {
        const p = this.view?.players.find((x) => x.slot === f.slot);
        const label = new Text({ text: p?.name ?? "?", style: { fontFamily: "Bricolage Grotesque Variable, sans-serif", fontSize: 20, fontWeight: "700", fill: 0xfff6e6, stroke: { color: 0x22142a, width: 6, join: "round" } } });
        label.anchor.set(0.5, 1);
        fig = { g: new Graphics(), label };
        this.figLayer.addChild(fig.g, label);
        this.figs.set(f.slot, fig);
      }
      const color = this.view?.players.find((x) => x.slot === f.slot)?.color ?? palette.text;
      const visible = f.act !== Act.Dead && f.lives > 0;
      fig.g.visible = fig.label.visible = visible;
      if (!visible) continue;
      drawStickman(fig.g, f, color, now, dark);
      fig.g.alpha = f.inv > 0 && Math.floor(now / 90) % 2 ? 0.45 : 1;
      fig.label.position.set(f.x, f.y - 106);
      if (dark === 1) fig.label.visible = false;
    }
    for (const [slot, fig] of this.figs) if (!seen.has(slot)) fig.g.visible = fig.label.visible = false;

    // Effets.
    this.fx = this.fx.filter((e) => {
      e.life -= dt;
      e.update(1 - Math.max(0, e.life) / e.max);
      if (e.life > 0) return true;
      e.node.visible = false;
      return false;
    });
  }

  /** Effets : un stock fixe d'étincelles et de mots, réutilisés à tour de rôle. */
  private makeFxPool(app: Application): void {
    for (const w of new Set(WORDS)) {
      const t = new Text({ text: w, style: { fontFamily: "Bricolage Grotesque Variable, sans-serif", fontSize: 64, fontWeight: "800", fill: 0xffffff, stroke: { color: 0x22142a, width: 14, join: "round" }, padding: 8 } });
      this.words.set(w, app.renderer.generateTexture({ target: t, resolution: 1 }));
      t.destroy(true);
    }
    for (let k = 0; k < FX_POOL; k++) {
      const g = new Graphics();
      const sprite = new Sprite();
      sprite.anchor.set(0.5);
      g.visible = sprite.visible = false;
      this.sparks.push(g);
      this.wordSprites.push(sprite);
      this.fxLayer.addChild(g, sprite);
    }
  }

  private play(node: Container, ms: number, update: (k: number) => void): void {
    this.fx = this.fx.filter((e) => e.node !== node);
    node.visible = true;
    this.fx.push({ node, life: ms, max: ms, update });
  }

  private pop(text: string, x: number, y: number, color: number, size = 34): void {
    const t = this.wordSprites.shift();
    const texture = this.words.get(text);
    if (!t || !texture) return;
    this.wordSprites.push(t);
    t.texture = texture;
    t.tint = color;
    t.rotation = (Math.random() - 0.5) * 0.4;
    const s = size / 64;
    this.play(t, 700, (k) => {
      t.scale.set(s * (k < 0.2 ? 0.4 + (k / 0.2) * 0.9 : 1.3 - (k - 0.2) * 0.3));
      t.position.set(x, y - k * 40);
      t.alpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
    });
  }

  private spark(x: number, y: number, color: number, n = 10, len = 40): void {
    const g = this.sparks.shift();
    if (!g) return;
    this.sparks.push(g);
    const dirs = Array.from({ length: n }, () => Math.random() * Math.PI * 2);
    this.play(g, 300, (k) => {
      g.clear();
      for (const a of dirs) {
        const r0 = 8 + k * len;
        const r1 = r0 + 18 * (1 - k);
        g.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0).lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
      }
      g.stroke({ width: 4, color, cap: "round" });
    });
  }

  private onEvent(e: BrEvent, rs: RenderState): void {
    const colorOf = (slot: number) => this.view?.players.find((p) => p.slot === slot)?.color ?? palette.text;
    switch (e.e) {
      case "hit":
        this.spark(e.x, e.y, palette.amber, 12, 50 + e.kb / 20);
        // Un mot seulement pour les coups qui comptent : en mêlée, ils cacheraient les bonshommes.
        if (e.kb > 430) this.pop(ONOMATO[Math.floor(Math.random() * ONOMATO.length)]!, e.x, e.y - 74, e.kb > 700 ? palette.orange : palette.text, e.kb > 700 ? 40 : 27);
        this.shake = Math.min(24, 3 + e.kb / 55);
        sfx.punch(e.kb);
        break;
      case "ko": {
        this.spark(e.x, e.y, colorOf(e.v), 24, 160);
        this.pop("KO !", Math.max(120, Math.min(ARENA_W - 120, e.x)), Math.max(120, Math.min(ARENA_H - 120, e.y)), palette.orange, 72);
        this.shake = 34;
        sfx.ko();
        break;
      }
      case "pick": {
        const f = rs.fighters.find((x) => x.slot === e.p);
        if (f) this.pop(`+ ${ITEM_NAMES[e.kind] ?? "?"}`, f.x, f.y - 120, palette.mauveLight, 22);
        if (f?.local) this.explain(e.kind);
        sfx.coin();
        break;
      }
      case "jump": {
        const f = rs.fighters.find((x) => x.slot === e.p);
        if (f && f.ground) this.spark(f.x, f.y, palette.muted, 6, 20);
        if (f?.local) sfx.step();
        break;
      }
      case "fire":
        sfx.bow(e.power);
        break;
      case "boom":
        this.spark(e.x, e.y, palette.orange, 20, 120);
        this.pop("BOUM !", e.x, e.y - 20, palette.amber, 60);
        this.shake = 30;
        sfx.boom();
        break;
      case "slip": {
        const f = rs.fighters.find((x) => x.slot === e.p);
        if (f) this.pop("GLIIISSE", f.x, f.y - 90, palette.amber, 26);
        sfx.slip();
        break;
      }
      case "clang":
        this.spark(e.x, e.y, palette.mauveLight, 8, 30);
        this.pop("DING !", e.x, e.y - 22, palette.mauveLight, 24);
        sfx.clang();
        break;
      case "disarm": {
        const f = rs.fighters.find((x) => x.slot === e.v);
        if (f) this.pop("COUIC !", f.x, f.y - 110, palette.amber, 34);
        sfx.squeak();
        break;
      }
      case "swap":
        for (const slot of [e.a, e.v]) {
          const f = rs.fighters.find((x) => x.slot === slot);
          if (f) this.spark(f.x, f.y - 40, palette.mauveLight, 16, 70);
        }
        this.pop("À TA PLACE !", ARENA_W / 2, 220, palette.mauveLight, 40);
        sfx.swap();
        break;
      case "bounce":
        if (rs.fighters.find((x) => x.slot === e.p)?.local) sfx.bounce();
        break;
      case "respawn":
        break;
      case "end":
        sfx.win();
        break;
    }
  }

  // --- Interface DOM ------------------------------------------------------------------------

  private renderHud(rs: RenderState): void {
    const v = this.view;
    if (!v) return;
    const sec = Math.max(0, Math.ceil(rs.ticksLeft / 60));
    const clock = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    if (this.timer.textContent !== clock) this.timer.textContent = clock;
    for (const f of rs.fighters) {
      const p = v.players.find((x) => x.slot === f.slot);
      if (!p) continue;
      let c = this.cards.get(f.slot);
      if (!c) {
        c = { el: h("div", { class: "stick-card" }), dmg: h("span", { class: "stick-dmg" }), lives: h("span", { class: "stick-lives" }), item: h("span", { class: "stick-item" }), key: "" };
        c.el.append(c.dmg, h("div", {}, h("p", { class: "stick-name" }, dot(p.color), `${p.name}${v.mode === "teams" ? `, équipe ${p.team + 1}` : ""}`), c.lives, c.item));
        this.hud.append(c.el);
        this.cards.set(f.slot, c);
      }
      const dmg = Math.round(f.dmg);
      const item = f.item ? `${ITEM_NAMES[f.item]}${f.item === Item.Arc ? `, ${f.uses} flèches` : f.item === Item.Extincteur ? `, ${Math.ceil((f.uses / ITEMS[f.item]!.uses) * 10) * 10} %` : ""}${f.charge ? `, tendu à ${Math.round((f.charge / BOW_MAX) * 10) * 10} %` : ""}` : "";
      const key = `${dmg}|${f.lives}|${item}`;
      if (key === c.key) continue;
      c.key = key;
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
    this.help.hidden = true;
    clearTimeout(this.tipTimer);
    this.tipTimer = window.setTimeout(() => (this.tip.hidden = true), 3600);
  }

  private renderHelp(): void {
    const c = this.controls;
    const row = (k: string, what: string) => h("span", {}, h("strong", {}, k), ` ${what}`);
    clear(this.help);
    this.help.append(row(`${c.label("left")}, ${c.label("right")}`, "bouger"), row(c.label("jump"), "sauter, deux fois en l'air"), row(c.label("down"), "descendre"), row(c.label("hit"), "frapper"), row(c.label("use"), "ramasser, lancer"), h("span", {}, "Plus ton chiffre monte, plus tu voles loin."));
  }

  private showControls(): void {
    const close = modal(this.el, "wide", [
      h("h2", {}, "Commandes"),
      h("p", { class: "muted" }, "Clique une case, puis presse la touche voulue. Une manette marche dès qu'elle est branchée."),
      this.controls.editor(() => this.renderHelp()),
      h("div", { class: "row end" }, h("button", { class: "btn primary", on: { click: () => close() } }, "C'est bon")),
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
    clear(this.endBox);
    if (!v?.ended) {
      this.endBox.hidden = true;
      return;
    }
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
    this.controls.destroy();
    for (const u of this.unsub) u();
    this.art?.destroy();
    for (const t of this.words.values()) t.destroy(true);
    // Pixi laisse le contexte WebGL au ramasse-miettes : on le rend tout de suite, il y en a peu par onglet.
    const gl = this.app?.canvas.getContext("webgl2");
    this.app?.destroy({ removeView: true, releaseGlobalResources: true }, { children: true, texture: true, textureSource: true });
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    this.app = null;
    stopReporting("arène");
  }
}
