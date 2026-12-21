import "pixi.js/unsafe-eval"; // Pixi sans eval() : compatible avec notre CSP stricte.
import { Application, Container, Graphics, Text, type Ticker } from "pixi.js";
import { palette } from "../theme.js";

/*
 * Écran de démo PixiJS (WebGL) : plateau circulaire qui tourne, pion qui saute de case en
 * case, bonshommes bâtons animés procéduralement, confettis au clic, compteur FPS.
 * Sert de banc d'essai du rendu et d'écran d'attente tant que les jeux ne sont pas prêts.
 */

export interface DemoPlayer {
  name: string;
  color: number;
}

const TILE_COUNT = 32;
const HOP_MS = 420;

interface Stick {
  root: Container;
  body: Graphics;
  label: Text;
  color: number;
  phase: number;
  speed: number;
  x: number;
  dir: number;
}

interface Confetti {
  g: Graphics;
  vx: number;
  vy: number;
  vr: number;
  life: number;
}

const easeOutBack = (t: number) => {
  const c = 1.70158;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
};

export class DemoScene {
  private readonly ring = new Container();
  private readonly tiles: Graphics[] = [];
  private readonly token = new Graphics();
  private readonly sticks: Stick[] = [];
  private readonly stickLayer = new Container();
  private readonly fxLayer = new Container();
  private readonly confetti: Confetti[] = [];
  private readonly fpsText: Text;
  private hopIndex = 0;
  private hopClock = 0;
  private time = 0;
  private fpsAcc = 0;
  private fpsFrames = 0;
  private radius = 200;

  private constructor(
    private readonly app: Application,
    private readonly host: HTMLElement,
  ) {
    this.fpsText = new Text({
      text: "— fps",
      style: { fontFamily: "JetBrains Mono, ui-monospace, monospace", fontSize: 13, fill: palette.muted },
    });
  }

  static async create(host: HTMLElement, players: DemoPlayer[]): Promise<DemoScene> {
    const app = new Application();
    await app.init({
      resizeTo: host,
      background: palette.ink,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      preference: "webgl",
    });
    host.appendChild(app.canvas);
    const scene = new DemoScene(app, host);
    scene.build();
    scene.setPlayers(players);
    return scene;
  }

  private build(): void {
    const { stage } = this.app;
    for (let i = 0; i < TILE_COUNT; i++) {
      const g = new Graphics();
      this.tiles.push(g);
      this.ring.addChild(g);
    }
    this.token.circle(0, 0, 11).fill(palette.orange).circle(0, 0, 11).stroke({ width: 3, color: palette.text });
    this.ring.addChild(this.token);
    stage.addChild(this.ring, this.stickLayer, this.fxLayer, this.fpsText);

    stage.eventMode = "static";
    stage.on("pointerdown", (e) => this.burst(e.global.x, e.global.y));

    this.layout();
    this.app.renderer.on("resize", () => this.layout());
    this.app.ticker.add(this.update);
  }

  private layout(): void {
    const { width, height } = this.app.screen;
    this.radius = Math.min(width, height) * 0.36;
    this.ring.position.set(width / 2, height / 2);
    this.stage.hitArea = this.app.screen;
    const tileW = ((2 * Math.PI * this.radius) / TILE_COUNT) * 0.82;
    this.tiles.forEach((g, i) => {
      const a = (i / TILE_COUNT) * Math.PI * 2;
      const corner = i % 8 === 0;
      const color = corner ? palette.mauve : i % 2 ? palette.inkHigh : palette.inkRaised;
      g.clear()
        .roundRect(-tileW / 2, -tileW * 0.7, tileW, tileW * 1.4, 5)
        .fill(color)
        .roundRect(-tileW / 2, -tileW * 0.7, tileW, tileW * 1.4, 5)
        .stroke({ width: 1, color: palette.mauveLight, alpha: 0.25 });
      g.position.set(Math.cos(a) * this.radius, Math.sin(a) * this.radius);
      g.rotation = a + Math.PI / 2;
    });
    this.fpsText.position.set(16, height - 30);
    this.placeSticks();
  }

  private get stage() {
    return this.app.stage;
  }

  setPlayers(players: DemoPlayer[]): void {
    for (const s of this.sticks) s.root.destroy({ children: true });
    this.sticks.length = 0;
    const list = players.length > 0 ? players : [{ name: "toi", color: palette.orange }];
    list.forEach((p, i) => {
      const root = new Container();
      const body = new Graphics();
      const label = new Text({
        text: p.name,
        style: { fontFamily: "DM Sans Variable, ui-sans-serif, sans-serif", fontSize: 14, fill: palette.text, fontWeight: "600" },
      });
      label.anchor.set(0.5, 0);
      label.position.set(0, 6);
      root.addChild(body, label);
      this.stickLayer.addChild(root);
      this.sticks.push({
        root,
        body,
        label,
        color: p.color,
        phase: i * 1.7,
        speed: 0.9 + (i % 3) * 0.25,
        x: 0,
        dir: i % 2 ? -1 : 1,
      });
    });
    this.placeSticks();
  }

  private placeSticks(): void {
    const n = this.sticks.length;
    const span = Math.min(this.radius * 1.2, 90 * n);
    this.sticks.forEach((s, i) => {
      s.x = n === 1 ? 0 : -span / 2 + (span * i) / (n - 1);
    });
  }

  private readonly update = (ticker: Ticker): void => {
    const dt = Math.min(ticker.deltaMS, 50);
    this.time += dt / 1000;

    // Plateau : rotation lente + pion qui saute de case en case.
    this.ring.rotation += dt * 0.00006;
    this.hopClock += dt;
    if (this.hopClock >= HOP_MS) {
      this.hopClock -= HOP_MS;
      this.hopIndex = (this.hopIndex + 1) % TILE_COUNT;
      const tile = this.tiles[this.hopIndex];
      if (tile) tile.scale.set(1.18);
    }
    for (const t of this.tiles) t.scale.set(t.scale.x + (1 - t.scale.x) * 0.12);
    const p = easeOutBack(Math.min(1, this.hopClock / (HOP_MS * 0.7)));
    const a0 = (this.hopIndex / TILE_COUNT) * Math.PI * 2;
    const a1 = ((this.hopIndex + 1) / TILE_COUNT) * Math.PI * 2;
    const a = a0 + (a1 - a0) * Math.min(1, p);
    const lift = Math.sin(Math.min(1, this.hopClock / (HOP_MS * 0.7)) * Math.PI) * 18;
    this.token.position.set(Math.cos(a) * (this.radius - lift), Math.sin(a) * (this.radius - lift));

    // Bonshommes bâtons au centre.
    const { width, height } = this.app.screen;
    const groundY = height / 2 + 40;
    for (const s of this.sticks) {
      const t = this.time * 6 * s.speed + s.phase;
      const bounce = Math.abs(Math.sin(t)) * 10;
      s.root.position.set(width / 2 + s.x + Math.sin(this.time * 0.8 + s.phase) * 14, groundY - bounce);
      this.drawStick(s.body, s.color, t, s.dir);
    }

    // Confettis.
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const c = this.confetti[i]!;
      c.vy += 0.0012 * dt;
      c.g.x += c.vx * dt;
      c.g.y += c.vy * dt;
      c.g.rotation += c.vr * dt;
      c.life -= dt;
      c.g.alpha = Math.max(0, Math.min(1, c.life / 400));
      if (c.life <= 0) {
        c.g.destroy();
        this.confetti.splice(i, 1);
      }
    }

    // FPS moyen sur 500 ms.
    this.fpsAcc += ticker.deltaMS;
    this.fpsFrames++;
    if (this.fpsAcc >= 500) {
      const fps = (this.fpsFrames * 1000) / this.fpsAcc;
      this.fpsText.text = `${fps.toFixed(0)} fps · ${(this.fpsAcc / this.fpsFrames).toFixed(1)} ms`;
      this.fpsAcc = 0;
      this.fpsFrames = 0;
    }
  };

  private drawStick(g: Graphics, color: number, t: number, dir: number): void {
    const swing = Math.sin(t) * 0.7;
    const hip = { x: 0, y: -34 };
    const neck = { x: Math.sin(t * 0.5) * 2, y: -64 };
    const limb = (ox: number, oy: number, len: number, ang: number) => ({
      x: ox + Math.sin(ang) * len * dir,
      y: oy + Math.cos(ang) * len,
    });
    const footL = limb(hip.x, hip.y, 34, swing);
    const footR = limb(hip.x, hip.y, 34, -swing);
    const handL = limb(neck.x, neck.y + 4, 28, -swing * 1.2 + 0.3);
    const handR = limb(neck.x, neck.y + 4, 28, swing * 1.2 - 0.3);
    g.clear()
      .moveTo(hip.x, hip.y)
      .lineTo(neck.x, neck.y)
      .moveTo(hip.x, hip.y)
      .lineTo(footL.x, footL.y)
      .moveTo(hip.x, hip.y)
      .lineTo(footR.x, footR.y)
      .moveTo(neck.x, neck.y + 4)
      .lineTo(handL.x, handL.y)
      .moveTo(neck.x, neck.y + 4)
      .lineTo(handR.x, handR.y)
      .stroke({ width: 5, color, cap: "round", join: "round" })
      .circle(neck.x, neck.y - 12, 11)
      .fill(palette.ink)
      .circle(neck.x, neck.y - 12, 11)
      .stroke({ width: 5, color });
  }

  private burst(x: number, y: number): void {
    const colors = [palette.orange, palette.mauveLight, palette.text, palette.amber];
    for (let i = 0; i < 28; i++) {
      const g = new Graphics().rect(-4, -2, 8, 4).fill(colors[i % colors.length]!);
      g.position.set(x, y);
      const ang = Math.random() * Math.PI * 2;
      const v = 0.15 + Math.random() * 0.35;
      this.fxLayer.addChild(g);
      this.confetti.push({ g, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v - 0.25, vr: (Math.random() - 0.5) * 0.02, life: 900 + Math.random() * 500 });
    }
  }

  destroy(): void {
    this.app.ticker.remove(this.update);
    this.app.destroy({ removeView: true }, { children: true });
    this.host.replaceChildren();
  }
}
