import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Text } from "pixi.js";
import { Act, ARENAS, ARENA_H, ARENA_W, BOW_MAX, Btn, BrClient, ITEM_NAMES, Item, Proj, TICK_MS, type BrEvent, type RenderFighter, type RenderState, type StickView } from "@tripot/shared";
import type { ClientState } from "../../net/client.js";
import { palette } from "../../theme.js";
import { sfx } from "../../sound.js";
import { clear, h, hex } from "../../ui/dom.js";
import type { GameScreen, GameScreenDeps } from "../registry.js";

/*
 * Écran TheStick. Boucle d'input à pas fixe (60 Hz) : chaque tick lit le clavier, prédit son
 * bonhomme (BrClient.tickInput) et envoie le paquet binaire. Le rendu (requestAnimationFrame)
 * affiche son bonhomme prédit et les autres interpolés dans le passé ; aucune attente réseau.
 */

const KEYS: Record<string, number> = {
  KeyA: Btn.Left,
  ArrowLeft: Btn.Left,
  KeyD: Btn.Right,
  ArrowRight: Btn.Right,
  Space: Btn.Jump,
  KeyW: Btn.Up,
  ArrowUp: Btn.Up,
  KeyS: Btn.Down,
  ArrowDown: Btn.Down,
  KeyJ: Btn.Attack,
  KeyK: Btn.Use,
};

const ONOMATO = ["PAF !", "BIM !", "VLAN !", "POUF !", "BONK !", "SBAM !", "TCHAC !"];
const ARENA_BG: Record<string, { sky: number; far: number; near: number; plat: number; edge: number }> = {
  toits: { sky: 0x231a2c, far: 0x2f2438, near: 0x3a2c45, plat: 0x5a3e66, edge: 0xb999c7 },
  usine: { sky: 0x1f1a24, far: 0x2c2530, near: 0x3b3040, plat: 0x6b4a3a, edge: 0xe8b04a },
  volcan: { sky: 0x2a1720, far: 0x3d1d26, near: 0x55232b, plat: 0x4a2a35, edge: 0xd96542 },
};

interface Fx {
  g: Container;
  life: number;
  max: number;
  update: (k: number) => void;
}

export class TheStickScreen implements GameScreen {
  readonly el: HTMLElement;
  private app: Application | null = null;
  private readonly world = new Container();
  private readonly arenaLayer = new Container();
  private readonly itemLayer = new Graphics();
  private readonly figLayer = new Container();
  private readonly fxLayer = new Container();
  private readonly figs = new Map<number, { g: Graphics; label: Text }>();
  private fx: Fx[] = [];
  private net: BrClient | null = null;
  private view: StickView | null = null;
  private keys = 0;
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
  private readonly endBox = h("div", { class: "cad-end", attrs: { hidden: true } });

  constructor(private readonly deps: GameScreenDeps) {
    this.el = h("section", { class: "stick" }, this.host, this.timer, this.hud, this.help, this.endBox);
    this.renderHelp();
    this.unsub.push(
      deps.client.onGame((v) => this.onView(v as StickView)),
      deps.client.onBinary((data) => this.net?.onSnapshot(data, performance.now())),
    );
    const g = deps.client.state.game;
    if (g) this.onView(g.view as StickView);
    window.addEventListener("keydown", this.onKey);
    window.addEventListener("keyup", this.onKey);
    window.addEventListener("blur", this.onBlur);
    void this.init();
  }

  private async init(): Promise<void> {
    const app = new Application();
    await app.init({ resizeTo: this.host, background: palette.ink, antialias: true, autoDensity: true, resolution: Math.min(window.devicePixelRatio || 1, 2), preference: "webgl" });
    if (this.destroyed) {
      app.destroy(true);
      return;
    }
    this.app = app;
    this.host.appendChild(app.canvas);
    this.world.addChild(this.arenaLayer, this.itemLayer, this.figLayer, this.fxLayer);
    app.stage.addChild(this.world);
    if (this.view) this.drawArena(this.view.arena);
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
      if (this.meSlot >= 0) this.deps.client.sendBinary(this.net.tickInput(this.keys, now));
    }
  };

  private get meSlot(): number {
    return this.view?.players.find((p) => p.id === this.deps.client.state.playerId)?.slot ?? -1;
  }

  private onView(v: StickView): void {
    const first = !this.view || this.view.arena !== v.arena;
    this.view = v;
    if (!this.net) this.net = new BrClient(this.meSlot >= 0 ? this.meSlot : 99, v.arena);
    if (first && this.app) this.drawArena(v.arena);
    this.renderEnd();
    if (location.search.includes("debug")) {
      (window as unknown as { __thestick: unknown }).__thestick = {
        local: () => (this.net?.local ? { x: this.net.local.x, y: this.net.local.y, dmg: this.net.local.dmg } : null),
        server: () => {
          const q = this.latest?.fighters.find((f) => !f.local && f.slot === this.meSlot);
          return q ? { x: q.x } : null;
        },
        fighters: () => this.net?.render(performance.now())?.fighters.map((f) => ({ slot: f.slot, x: f.x, y: f.y, dmg: f.dmg, lives: f.lives, act: f.act, actT: f.actT, face: f.face, inv: f.inv })) ?? [],
        pending: () => this.net?.pendingCount ?? 0,
        corrections: () => this.net?.corrections.slice(-50) ?? [],
      };
    }
  }

  // --- Entrées -----------------------------------------------------------------------

  private readonly onKey = (e: KeyboardEvent) => {
    const bit = KEYS[e.code];
    if (e.code === "KeyH" && e.type === "keydown") {
      this.help.hidden = !this.help.hidden;
      return;
    }
    if (!bit || e.target instanceof HTMLInputElement) return;
    e.preventDefault();
    if (e.type === "keydown") this.keys |= bit;
    else this.keys &= ~bit;
  };

  private readonly onBlur = () => {
    this.keys = 0;
  };

  // --- Boucle ---------------------------------------------------------------------------

  private readonly frame = (now: number) => {
    if (this.destroyed) return;
    const dt = Math.min(250, now - this.last);
    this.last = now;
    this.net?.decay(dt);
    const rs = this.net?.render(now) ?? null;
    if (rs) {
      this.latest = rs;
      for (const e of this.net!.events.splice(0)) this.onEvent(e, rs);
      this.draw(rs, now, dt);
      this.renderHud(rs);
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  // --- Dessin ----------------------------------------------------------------------------

  private drawArena(id: string): void {
    const a = ARENAS[id] ?? ARENAS.toits!;
    const c = ARENA_BG[id] ?? ARENA_BG.toits!;
    this.arenaLayer.removeChildren().forEach((x) => x.destroy({ children: true }));
    const g = new Graphics();
    g.rect(-1200, -900, ARENA_W + 2400, ARENA_H + 1800).fill(c.sky);
    // Silhouettes de fond (aplats, sans flou).
    for (let k = 0; k < 14; k++) {
      const w = 90 + ((k * 53) % 120);
      const hgt = 160 + ((k * 97) % 260);
      g.rect(-400 + k * 180, ARENA_H - hgt + 60, w, hgt + 400).fill(c.far);
    }
    for (let k = 0; k < 10; k++) {
      const w = 140 + ((k * 31) % 90);
      const hgt = 90 + ((k * 71) % 160);
      g.rect(-300 + k * 240, ARENA_H - hgt + 160, w, hgt + 400).fill(c.near);
    }
    if (id === "volcan") g.rect(-1200, ARENA_H + 120, ARENA_W + 2400, 900).fill(0xd96542);
    if (id === "toits") g.circle(1320, 150, 60).fill(0xf2e6d8);
    for (const s of a.solids) {
      if (s.thin) {
        g.roundRect(s.x, s.y, s.w, s.h, 4).fill(c.plat);
        g.rect(s.x, s.y, s.w, 3).fill(c.edge);
        for (let x = s.x + 20; x < s.x + s.w; x += 40) g.rect(x, s.y + 4, 2, s.h - 6).fill({ color: palette.ink, alpha: 0.4 });
      } else {
        g.rect(s.x, s.y, s.w, s.h + (s.y > 600 ? 400 : 0)).fill(c.plat);
        g.rect(s.x, s.y, s.w, 5).fill(c.edge);
      }
    }
    this.arenaLayer.addChild(g);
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
    this.world.position.set(width / 2 - this.cam.x * this.cam.z + sx, height / 2 - this.cam.y * this.cam.z + sy);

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
        const label = new Text({ text: p?.name ?? "?", style: { fontFamily: "DM Sans Variable, sans-serif", fontSize: 18, fontWeight: "700", fill: p?.color ?? palette.text } });
        label.anchor.set(0.5, 1);
        fig = { g: new Graphics(), label };
        this.figLayer.addChild(fig.g, label);
        this.figs.set(f.slot, fig);
      }
      const color = this.view?.players.find((x) => x.slot === f.slot)?.color ?? palette.text;
      const visible = f.act !== Act.Dead && f.lives > 0;
      fig.g.visible = fig.label.visible = visible;
      if (!visible) continue;
      drawStickman(fig.g, f, color, now);
      fig.g.alpha = f.inv > 0 && Math.floor(now / 90) % 2 ? 0.45 : 1;
      fig.label.position.set(f.x, f.y - 106);
      fig.label.text = `${this.view?.players.find((x) => x.slot === f.slot)?.name ?? "?"}${f.local ? " ▾" : ""}`;
    }
    for (const [slot, fig] of this.figs) if (!seen.has(slot)) fig.g.visible = fig.label.visible = false;

    // Effets.
    this.fx = this.fx.filter((e) => {
      e.life -= dt;
      e.update(1 - Math.max(0, e.life) / e.max);
      if (e.life <= 0) {
        e.g.destroy({ children: true });
        return false;
      }
      return true;
    });
  }

  private addFx(g: Container, ms: number, update: (k: number) => void): void {
    this.fxLayer.addChild(g);
    this.fx.push({ g, life: ms, max: ms, update });
  }

  private pop(text: string, x: number, y: number, color: number, size = 34): void {
    const t = new Text({ text, style: { fontFamily: "Bricolage Grotesque Variable, sans-serif", fontSize: size, fontWeight: "800", fill: color, stroke: { color: palette.ink, width: 6 } } });
    t.anchor.set(0.5);
    t.position.set(x, y);
    t.rotation = (Math.random() - 0.5) * 0.4;
    this.addFx(t, 700, (k) => {
      t.scale.set(k < 0.2 ? 0.4 + (k / 0.2) * 0.9 : 1.3 - (k - 0.2) * 0.3);
      t.y = y - k * 40;
      t.alpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
    });
  }

  private spark(x: number, y: number, color: number, n = 10, len = 40): void {
    const g = new Graphics();
    const dirs = Array.from({ length: n }, () => Math.random() * Math.PI * 2);
    this.addFx(g, 300, (k) => {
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
        this.pop(ONOMATO[Math.floor(Math.random() * ONOMATO.length)]!, e.x, e.y - 30, e.kb > 600 ? palette.orange : palette.text, e.kb > 600 ? 46 : 32);
        this.shake = Math.min(28, 4 + e.kb / 50);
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
    this.timer.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
    clear(this.hud);
    for (const f of rs.fighters) {
      const p = v.players.find((x) => x.slot === f.slot);
      if (!p) continue;
      const pct = Math.round(f.dmg);
      const card = h(
        "div",
        { class: `stick-card${f.lives <= 0 ? " out" : ""}${f.local ? " me" : ""}`, attrs: { "data-color": hex(p.color) } },
        h("span", { class: "stick-name" }, `${p.name}${v.mode === "teams" ? ` · équipe ${p.team + 1}` : ""}`),
        h("span", { class: `stick-dmg${pct > 120 ? " hot" : pct > 60 ? " warm" : ""}` }, `${pct} %`),
        h("span", { class: "stick-lives" }, f.lives > 0 ? "●".repeat(f.lives) : "éliminé"),
        h("span", { class: "stick-item" }, f.item ? `${ITEM_NAMES[f.item]}${f.item === Item.Arc ? ` ×${f.uses}` : ""}${f.charge ? ` · charge ${Math.round((f.charge / BOW_MAX) * 100)} %` : ""}` : "mains nues"),
      );
      this.hud.append(card);
    }
    this.hud.querySelectorAll<HTMLElement>("[data-color]").forEach((el) => (el.style.borderTopColor = el.dataset.color ?? ""));
  }

  private renderHelp(): void {
    clear(this.help);
    this.help.append(
      h("strong", {}, "Commandes"),
      h("span", {}, "← → ou Q D : bouger · Espace : sauter (double saut)"),
      h("span", {}, "J : frapper devant · Z/↑ + J : frapper vers le haut"),
      h("span", {}, "S/↓ : descendre d'une plateforme · K : ramasser / lancer un objet"),
      h("span", {}, "Arc : garder J enfoncé pour charger, relâcher pour tirer"),
      h("em", {}, "H : masquer / afficher cette aide"),
    );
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
      { class: "cad-ranking" },
      ...v.ended.ranking.map((slot) => h("li", {}, h("span", { class: "pname" }, name(slot)), h("span", {}, `${v.ended!.lives[slot]} vie(s) · ${v.ended!.kos[slot]} KO`))),
    );
    this.endBox.append(
      h(
        "div",
        { class: "card center" },
        h("p", { class: "eyebrow" }, "Fin de la manche"),
        h("h1", { class: "display" }, title),
        list,
        this.deps.isHost()
          ? h("button", { class: "btn primary", on: { click: () => this.deps.client.act({ t: "room.end" }) } }, "Retour au salon")
          : h("p", { class: "muted" }, "L'hôte peut relancer depuis le salon."),
      ),
    );
    this.endBox.hidden = false;
  }

  update(_s: ClientState): void {}

  destroy(): void {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    clearInterval(this.inputTimer);
    window.removeEventListener("keydown", this.onKey);
    window.removeEventListener("keyup", this.onKey);
    window.removeEventListener("blur", this.onBlur);
    for (const u of this.unsub) u();
    this.app?.destroy(true, { children: true });
  }
}

// --- Dessin des bonshommes et objets -----------------------------------------------------------

type P = { x: number; y: number };

function drawStickman(g: Graphics, f: RenderFighter, color: number, now: number): void {
  const dir = f.face;
  const t = now / 1000;
  let hip: P = { x: f.x, y: f.y - 36 };
  let neck: P = { x: f.x, y: f.y - 66 };
  const run = f.ground && Math.abs(f.vx) > 30;
  const phase = f.x * 0.045;
  const sw = run ? Math.sin(phase) * 0.9 : f.ground ? Math.sin(t * 2) * 0.05 : 0.5;
  let legA = sw;
  let legB = -sw;
  let armA = run ? -sw * 0.8 : 0.35;
  let armB = run ? sw * 0.8 : -0.35;
  let rot = 0;
  const air = !f.ground;
  if (air && f.act === Act.Free) {
    legA = 0.9;
    legB = -0.3;
    armA = -2.2;
    armB = -2.6;
  }
  // Frappe : le bras avant part vers la cible (ou vers le haut).
  let reach = 0;
  if (f.act === Act.Attack) {
    reach = Math.min(1, f.actT / 6);
    if (f.actDir === 1) armA = Math.PI - 0.1 * (1 - reach);
    else armA = Math.PI / 2 + (1 - reach) * 0.6;
  }
  if (f.act === Act.Charge) {
    armA = f.actDir === 1 ? Math.PI - 0.3 : Math.PI / 2;
    armB = f.actDir === 1 ? Math.PI - 0.5 : Math.PI / 2 - 0.4 + (f.charge / BOW_MAX) * 0.5;
  }
  if (f.act === Act.Stun) {
    // Étourdi : il tournoie et ses membres battent l'air (une « ragdoll » de dessin animé).
    rot = f.actT * 0.35 * (f.vx >= 0 ? 1 : -1);
    legA = Math.sin(t * 25) * 1.2;
    legB = Math.cos(t * 23) * 1.2;
    armA = Math.sin(t * 27) * 2;
    armB = Math.cos(t * 21) * 2;
  }
  const center = { x: f.x, y: f.y - 46 };
  const R = (p: P): P => {
    if (!rot) return p;
    const dx = p.x - center.x;
    const dy = p.y - center.y;
    return { x: center.x + dx * Math.cos(rot) - dy * Math.sin(rot), y: center.y + dx * Math.sin(rot) + dy * Math.cos(rot) };
  };
  hip = R(hip);
  neck = R(neck);
  const limb = (o: P, len: number, ang: number): P => R({ x: (rot ? center.x + (o.x - center.x) : o.x) + Math.sin(ang) * len * dir, y: o.y + Math.cos(ang) * len });
  const footA = limb({ x: f.x, y: f.y - 36 }, 36, legA);
  const footB = limb({ x: f.x, y: f.y - 36 }, 36, legB);
  const shoulder = { x: f.x, y: f.y - 62 };
  const handA = limb(shoulder, 30 + reach * 8, armA);
  const handB = limb(shoulder, 28, armB);
  const sh = R(shoulder);
  g.clear()
    .ellipse(f.x, f.y + 2, 20, 4)
    .fill({ color: 0x000000, alpha: f.ground ? 0.3 : 0.12 })
    .moveTo(hip.x, hip.y)
    .lineTo(neck.x, neck.y)
    .moveTo(hip.x, hip.y)
    .lineTo(footA.x, footA.y)
    .moveTo(hip.x, hip.y)
    .lineTo(footB.x, footB.y)
    .moveTo(sh.x, sh.y)
    .lineTo(handA.x, handA.y)
    .moveTo(sh.x, sh.y)
    .lineTo(handB.x, handB.y)
    .stroke({ width: 6, color, cap: "round", join: "round" });
  const head = R({ x: f.x + dir * 1, y: f.y - 80 });
  g.circle(head.x, head.y, 12).fill(palette.ink).circle(head.x, head.y, 12).stroke({ width: 5, color });
  // Œil (regarde devant) : un point suffit pour lire l'orientation.
  g.circle(head.x + dir * 5, head.y - 2, 2.4).fill(color);
  if (f.item) drawHeld(g, f, handA, dir);
}

function drawHeld(g: Graphics, f: RenderFighter, hand: P, dir: number): void {
  switch (f.item) {
    case Item.Epee: {
      const ang = f.act === Act.Attack ? (f.actDir === 1 ? -Math.PI / 2 : 0) : -Math.PI / 3;
      const ex = hand.x + Math.cos(ang) * 58 * (f.actDir === 1 ? 1 : dir);
      const ey = hand.y + Math.sin(ang) * 58;
      g.moveTo(hand.x, hand.y).lineTo(ex, ey).stroke({ width: 5, color: 0xded6e0, cap: "round" });
      g.moveTo(hand.x - 8, hand.y - 2).lineTo(hand.x + 8, hand.y + 2).stroke({ width: 4, color: 0x8a5a44 });
      break;
    }
    case Item.Poele:
      g.moveTo(hand.x, hand.y).lineTo(hand.x + dir * 18, hand.y - 6).stroke({ width: 4, color: 0x2a2132 });
      g.circle(hand.x + dir * 32, hand.y - 10, 15).fill(0x3a2c45).circle(hand.x + dir * 32, hand.y - 10, 15).stroke({ width: 3, color: 0x6b6170 });
      break;
    case Item.Gant: {
      // Ressort qui se détend pendant la frappe.
      const out = f.act === Act.Attack ? Math.min(1, f.actT / 8) * 90 : 0;
      g.moveTo(hand.x, hand.y);
      for (let k = 1; k <= 6; k++) g.lineTo(hand.x + (dir * (k * out)) / 6, hand.y + (k % 2 ? -6 : 6));
      g.stroke({ width: 2, color: 0xaaa1ae });
      g.circle(hand.x + dir * (out + 10), hand.y, 13).fill(0xe0607e);
      break;
    }
    case Item.Arc: {
      const pull = (f.charge / BOW_MAX) * 16;
      const ang = f.actDir === 1 ? -Math.PI / 2 : 0;
      const cx = hand.x;
      const cy = hand.y;
      arcAt(g, cx, cy, 26, ang - 1.2, ang + 1.2).stroke({ width: 4, color: 0x8a5a44 });
      const ax = cx + Math.cos(ang - 1.2) * 26;
      const ay = cy + Math.sin(ang - 1.2) * 26;
      const bx = cx + Math.cos(ang + 1.2) * 26;
      const by = cy + Math.sin(ang + 1.2) * 26;
      const mx = cx - Math.cos(ang) * pull;
      const my = cy - Math.sin(ang) * pull;
      g.moveTo(ax, ay).lineTo(mx, my).lineTo(bx, by).stroke({ width: 1.5, color: 0xf2e6d8 });
      break;
    }
    case Item.Banane:
      arcAt(g, hand.x + dir * 6, hand.y - 6, 12, 0.3, 2.6).stroke({ width: 6, color: 0xe8b04a, cap: "round" });
      break;
    case Item.Petard:
      g.rect(hand.x - 4, hand.y - 22, 8, 22).fill(0xb8323a).moveTo(hand.x, hand.y - 22).lineTo(hand.x + 4, hand.y - 32).stroke({ width: 2, color: 0xf2e6d8 });
      break;
  }
}

function drawObject(g: Graphics, kind: number, sub: number, x: number, y: number, a: number, now: number): void {
  if (kind < 100) {
    // Objet au sol : petit socle + icône qui flotte.
    const bob = Math.sin(now / 250 + x) * 4;
    g.ellipse(x, y, 18, 4).fill({ color: 0x000000, alpha: 0.3 });
    drawIcon(g, kind, x, y - 22 + bob, now);
    return;
  }
  const p = kind - 100;
  if (p === Proj.Fleche) {
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    g.moveTo(x - dx * 26, y - dy * 26).lineTo(x + dx * 10, y + dy * 10).stroke({ width: 3, color: 0xded6e0 });
    g.poly([x + dx * 14, y + dy * 14, x + dx * 4 - dy * 5, y + dy * 4 + dx * 5, x + dx * 4 + dy * 5, y + dy * 4 - dx * 5]).fill(0xd96542);
  } else if (p === Proj.Pelure) {
    arcAt(g, x, y - 4, 12, Math.PI + 0.3, -0.3).stroke({ width: 5, color: 0xe8b04a, cap: "round" });
  } else drawIcon(g, p === Proj.Banane ? Item.Banane : p === Proj.Petard ? Item.Petard : sub, x, y, now, now / 80);
}

function drawIcon(g: Graphics, item: number, x: number, y: number, now: number, spin = 0): void {
  const c = Math.cos(spin);
  const s = Math.sin(spin);
  const L = (dx: number, dy: number) => ({ x: x + dx * c - dy * s, y: y + dx * s + dy * c });
  switch (item) {
    case Item.Arc: {
      arcAt(g, x, y, 16, -1.2 + spin, 1.2 + spin).stroke({ width: 4, color: 0x8a5a44 });
      break;
    }
    case Item.Epee: {
      const a = L(-18, 14);
      const b = L(18, -14);
      g.moveTo(a.x, a.y).lineTo(b.x, b.y).stroke({ width: 5, color: 0xded6e0, cap: "round" });
      break;
    }
    case Item.Poele: {
      const hnd = L(-20, 0);
      g.moveTo(hnd.x, hnd.y).lineTo(x, y).stroke({ width: 4, color: 0x2a2132 });
      g.circle(x + 8 * c, y + 8 * s, 13).fill(0x3a2c45).circle(x + 8 * c, y + 8 * s, 13).stroke({ width: 3, color: 0x6b6170 });
      break;
    }
    case Item.Gant:
      g.circle(x, y, 13).fill(0xe0607e).circle(x, y, 13).stroke({ width: 3, color: palette.ink });
      break;
    case Item.Banane:
      arcAt(g, x, y, 13, 0.3 + spin, 2.6 + spin).stroke({ width: 7, color: 0xe8b04a, cap: "round" });
      break;
    case Item.Petard: {
      const top = L(0, -14);
      const fuse = L(6, -24);
      g.rect(x - 5, y - 14, 10, 26).fill(0xb8323a);
      g.moveTo(top.x, top.y).lineTo(fuse.x, fuse.y).stroke({ width: 2, color: 0xf2e6d8 });
      if (Math.floor(now / 80) % 2) g.circle(fuse.x, fuse.y, 4).fill(0xe8b04a);
      break;
    }
  }
}

/** Arc de cercle qui démarre son propre tracé (sinon Pixi le relie au point précédent). */
function arcAt(g: Graphics, x: number, y: number, r: number, a0: number, a1: number): Graphics {
  return g.moveTo(x + Math.cos(a0) * r, y + Math.sin(a0) * r).arc(x, y, r, a0, a1);
}
