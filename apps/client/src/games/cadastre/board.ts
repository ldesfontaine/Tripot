import "pixi.js/unsafe-eval";
import { Application, Container, Graphics, Text, type Ticker } from "pixi.js";
import { BOARD, QUARTIERS, type CView } from "@tripot/shared";
import { palette } from "../../theme.js";
import { sfx } from "../../sound.js";

/*
 * Plateau de Cadastre en PixiJS. Purement visuel : l'état vient du serveur ; ce module ne
 * fait qu'animer (pions qui sautent case par case, dés, pièces, constructions).
 */

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
  /** Côté du plateau : 0 bas, 1 gauche, 2 haut, 3 droite ; -1 coin. */
  side: number;
}

interface Tween {
  t: number;
  dur: number;
  step: (k: number) => void;
  done: () => void;
}

const ease = {
  outCubic: (t: number) => 1 - (1 - t) ** 3,
  outBack: (t: number) => 1 + 2.70158 * (t - 1) ** 3 + 1.70158 * (t - 1) ** 2,
  inOut: (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
};

const FONT = "DM Sans Variable, ui-sans-serif, sans-serif";

/** Plateau « carton » : crème chaud, encre prune. Aucun vert ni teal. */
const CARTON = {
  board: 0xe6d6bc,
  edge: 0xb79c78,
  tile: 0xf4ead8,
  corner: 0xeee0c8,
  line: 0x9c8463,
  ink: 0x2a1f33,
  soft: 0x6e5a4c,
  note: 0xf1dcae,
  ivory: 0xfbf7ef,
  shadow: 0x0d0a12,
};
const DISPLAY = "Bricolage Grotesque Variable, ui-sans-serif, sans-serif";

export class BoardView {
  private readonly root = new Container();
  private readonly base = new Graphics();
  private readonly tilesLayer = new Container();
  private readonly overlay = new Container();
  private readonly tokensLayer = new Container();
  private readonly fx = new Container();
  private readonly tileGfx: Graphics[] = [];
  private readonly ownerGfx: Graphics[] = [];
  private readonly buildGfx: Container[] = [];
  private readonly tokens = new Map<string, Container>();
  private readonly tokenPos = new Map<string, number>();
  private readonly dice: Container[] = [];
  private readonly centerTitle: Text;
  private readonly centerSub: Text;
  private readonly potText: Text;
  private tweens: Tween[] = [];
  private rects: Rect[] = [];
  private size = 600;
  private shaking = false;
  private shakeClock = 0;
  private view: CView | null = null;
  private highlight = -1;
  speed = 1;
  onTileClick: (i: number) => void = () => {};

  private constructor(
    private readonly app: Application,
    private readonly host: HTMLElement,
  ) {
    this.centerTitle = new Text({ text: "CADASTRE", style: { fontFamily: DISPLAY, fontSize: 40, fontWeight: "800", fill: palette.mauve, letterSpacing: 4 } });
    this.centerSub = new Text({ text: "Bourg-les-Bizarres · cadastre officieux · édition carton", style: { fontFamily: FONT, fontSize: 13, fill: CARTON.soft } });
    this.potText = new Text({ text: "", style: { fontFamily: FONT, fontSize: 13, fill: palette.orange, fontWeight: "700" } });
    for (const t of [this.centerTitle, this.centerSub, this.potText]) t.anchor.set(0.5);
  }

  static async create(host: HTMLElement): Promise<BoardView> {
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
    const b = new BoardView(app, host);
    // Mode test : on économise le CPU du navigateur headless (rendu logiciel).
    if (location.search.includes("fast")) app.ticker.maxFPS = 4;
    b.build();
    return b;
  }

  private build(): void {
    this.root.addChild(this.base, this.tilesLayer, this.overlay, this.centerTitle, this.centerSub, this.potText, this.tokensLayer, this.fx);
    for (let k = 0; k < 2; k++) {
      const d = new Container();
      d.addChild(new Graphics());
      this.dice.push(d);
      this.root.addChild(d);
    }
    this.app.stage.addChild(this.root);
    this.app.renderer.on("resize", () => this.layout());
    this.app.ticker.add(this.update);
    this.layout();
  }

  // --- Géométrie ---------------------------------------------------------------

  private computeRects(): Rect[] {
    const S = this.size;
    const c = S * 0.135;
    const w = (S - 2 * c) / 9;
    const r: Rect[] = [];
    for (let i = 0; i < 40; i++) {
      const side = Math.floor(i / 10);
      const k = i % 10;
      if (k === 0) {
        const corners = [
          { x: S - c, y: S - c },
          { x: 0, y: S - c },
          { x: 0, y: 0 },
          { x: S - c, y: 0 },
        ];
        r.push({ ...corners[side]!, w: c, h: c, side: -1 });
        continue;
      }
      if (side === 0) r.push({ x: S - c - k * w, y: S - c, w, h: c, side });
      else if (side === 1) r.push({ x: 0, y: S - c - k * w, w: c, h: w, side });
      else if (side === 2) r.push({ x: c + (k - 1) * w, y: 0, w, h: c, side });
      else r.push({ x: S - c, y: c + (k - 1) * w, w: c, h: w, side });
    }
    return r;
  }

  center(i: number): { x: number; y: number } {
    const r = this.rects[i]!;
    return { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  }

  private layout(): void {
    const { width, height } = this.app.screen;
    this.size = Math.max(360, Math.min(width, height) - 24);
    this.root.position.set((width - this.size) / 2, (height - this.size) / 2);
    this.rects = this.computeRects();
    this.drawBase();
    this.drawTiles();
    const mid = this.size / 2;
    this.centerTitle.style.fontSize = Math.round(this.size * 0.065);
    this.centerTitle.position.set(mid, mid - this.size * 0.17);
    this.centerSub.position.set(mid, mid - this.size * 0.11);
    this.potText.position.set(mid, mid + this.size * 0.1);
    this.dice.forEach((d, k) => d.position.set(mid + (k ? 1 : -1) * this.size * 0.06, mid + this.size * 0.02));
    this.drawDie(0, this.lastDice[0]);
    this.drawDie(1, this.lastDice[1]);
    if (this.view) this.sync(this.view, true);
  }

  /** Le carton du plateau : ombre franche, bord, cœur imprimé, deux piles de cartes. */
  private drawBase(): void {
    const S = this.size;
    const g = this.base.clear();
    g.roundRect(8, 10, S, S, 14).fill(CARTON.shadow);
    g.roundRect(-6, -6, S + 12, S + 12, 14).fill(CARTON.edge);
    g.roundRect(0, 0, S, S, 10).fill(CARTON.board);
    const c = S * 0.135;
    // Motif imprimé discret au centre.
    for (let k = c + 12; k < S - c; k += 14) g.moveTo(c + 6, k).lineTo(S - c - 6, k);
    g.stroke({ width: 1, color: CARTON.line, alpha: 0.12 });
    g.rect(S / 2 - S * 0.16, S / 2 - S * 0.135, S * 0.32, 4).fill(palette.orange);
    // Piles de cartes (décor), légèrement de travers comme sur une vraie table.
    const pile = (x: number, y: number, rot: number, color: number, label: string) => {
      const w = S * 0.17;
      const hgt = S * 0.105;
      const card = new Graphics();
      for (let k = 2; k >= 0; k--) {
        card.roundRect(-w / 2 + k * 2, -hgt / 2 + k * 2, w, hgt, 8).fill(k ? CARTON.edge : color).stroke({ width: 1.5, color: CARTON.ink, alpha: 0.5 });
      }
      const t = new Text({ text: label, style: { fontFamily: DISPLAY, fontSize: S * 0.019, fontWeight: "800", fill: CARTON.ivory, align: "center" } });
      t.anchor.set(0.5);
      card.addChild(t);
      card.position.set(x, y);
      card.rotation = rot;
      this.base.addChild(card);
    };
    this.base.removeChildren().forEach((x) => x.destroy({ children: true }));
    pile(S * 0.32, S * 0.71, -0.12, palette.mauve, "RUMEUR");
    pile(S * 0.68, S * 0.71, 0.1, palette.orange, "ARRÊTÉ\nMUNICIPAL");
  }

  private drawTiles(): void {
    this.tilesLayer.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.tileGfx.length = 0;
    this.ownerGfx.length = 0;
    this.buildGfx.length = 0;
    const S = this.size;
    const fs = Math.max(7.5, S * 0.0125);
    BOARD.forEach((t, i) => {
      const r = this.rects[i]!;
      const g = new Graphics();
      g.rect(r.x, r.y, r.w, r.h).fill(r.side === -1 ? CARTON.corner : CARTON.tile);
      g.rect(r.x, r.y, r.w, r.h).stroke({ width: 1, color: CARTON.line, alpha: 0.7 });
      // Bandeau de quartier, côté intérieur du plateau.
      if (t.group !== undefined) {
        const color = QUARTIERS[t.group]!.color;
        const band = Math.min(r.w, r.h) * 0.22;
        if (r.side === 0) g.rect(r.x + 2, r.y + 2, r.w - 4, band).fill(color);
        if (r.side === 1) g.rect(r.x + r.w - band - 2, r.y + 2, band, r.h - 4).fill(color);
        if (r.side === 2) g.rect(r.x + 2, r.y + r.h - band - 2, r.w - 4, band).fill(color);
        if (r.side === 3) g.rect(r.x + 2, r.y + 2, band, r.h - 4).fill(color);
      }
      g.eventMode = "static";
      g.cursor = "pointer";
      g.on("pointertap", () => this.onTileClick(i));
      this.tilesLayer.addChild(g);
      this.tileGfx.push(g);

      const corner = r.side === -1;
      const label = new Text({
        text: t.name,
        style: {
          fontFamily: corner ? DISPLAY : FONT,
          fontSize: corner ? fs * 1.25 : fs,
          fontWeight: corner ? "700" : "500",
          fill: CARTON.ink,
          wordWrap: true,
          wordWrapWidth: (r.side === 1 || r.side === 3 ? r.w * 0.68 : r.w) - 6,
          align: "center",
          breakWords: false,
          lineHeight: (corner ? fs * 1.25 : fs) * 1.12,
        },
      });
      label.anchor.set(0.5);
      // Un mot trop long pour la case : on réduit le texte plutôt que de le couper.
      const maxW = (r.side === 1 || r.side === 3 ? r.w * 0.7 : r.w) - 4;
      const maxH = (corner ? r.h : Math.max(r.w, r.h) * 0.55) - 4;
      const k = Math.min(1, maxW / label.width, maxH / label.height);
      label.scale.set(k);
      const { x, y } = this.center(i);
      const shift = Math.min(r.w, r.h) * 0.11;
      const off = [
        { x: 0, y: shift },
        { x: -shift, y: 0 },
        { x: 0, y: -shift },
        { x: shift, y: 0 },
      ][r.side] ?? { x: 0, y: 0 };
      label.position.set(x + off.x, y + off.y - (t.price ? fs * 0.6 : 0));
      label.eventMode = "none";
      this.tilesLayer.addChild(label);
      if (t.price) {
        const price = new Text({ text: `${t.price} ¤`, style: { fontFamily: FONT, fontSize: fs * 0.95, fill: CARTON.soft, fontWeight: "600" } });
        price.anchor.set(0.5);
        price.position.set(x + off.x, label.y + label.height / 2 + fs * 0.8);
        price.eventMode = "none";
        this.tilesLayer.addChild(price);
      }
      const owner = new Graphics();
      owner.eventMode = "none";
      this.tilesLayer.addChild(owner);
      this.ownerGfx.push(owner);
      const builds = new Container();
      this.tilesLayer.addChild(builds);
      this.buildGfx.push(builds);
    });
  }

  // --- État statique -------------------------------------------------------------

  /** Aligne l'affichage sur l'état (sans animation, sauf pour ce qui a changé). */
  sync(view: CView, instant = false): void {
    this.view = view;
    view.tiles.forEach((o, i) => {
      this.drawOwner(i, o.owner ? (view.players.find((p) => p.id === o.owner)?.color ?? null) : null, o.mortgaged);
      this.drawBuildings(i, o.houses, false);
    });
    for (const p of view.players) {
      let tok = this.tokens.get(p.id);
      if (!tok) {
        tok = this.makeToken(p.name, p.color);
        this.tokens.set(p.id, tok);
        this.tokensLayer.addChild(tok);
      }
      tok.alpha = p.bankrupt ? 0 : 1;
      if (instant || this.tokenPos.get(p.id) !== p.pos) {
        this.tokenPos.set(p.id, p.pos);
        const at = this.tokenSpot(p.id, p.pos);
        tok.position.set(at.x, at.y);
      }
    }
    this.restack();
    this.potText.text = view.settings.squareJackpot ? `Cagnotte du Square : ${view.pot} ¤` : "";
    if (view.dice && !this.shaking) {
      this.lastDice = view.dice;
      this.drawDie(0, view.dice[0]);
      this.drawDie(1, view.dice[1]);
    }
  }

  setHighlight(i: number): void {
    this.highlight = i;
  }

  private drawOwner(i: number, color: number | null, mortgaged: boolean): void {
    const g = this.ownerGfx[i];
    const r = this.rects[i];
    if (!g || !r) return;
    g.clear();
    if (color === null) return;
    const th = 6;
    if (r.side === 0) g.rect(r.x + 3, r.y + r.h - th - 2, r.w - 6, th);
    if (r.side === 1) g.rect(r.x + 2, r.y + 3, th, r.h - 6);
    if (r.side === 2) g.rect(r.x + 3, r.y + 2, r.w - 6, th);
    if (r.side === 3) g.rect(r.x + r.w - th - 2, r.y + 3, th, r.h - 6);
    g.fill(color);
    if (mortgaged) {
      // Hypothéqué : case « retournée », grisée et barrée.
      g.rect(r.x + 1, r.y + 1, r.w - 2, r.h - 2).fill({ color: CARTON.ink, alpha: 0.45 });
      g.moveTo(r.x + 5, r.y + 5).lineTo(r.x + r.w - 5, r.y + r.h - 5).stroke({ width: 2, color: palette.danger, alpha: 0.8 });
    }
  }

  /** Change le propriétaire affiché d'une case (pendant l'animation des événements). */
  setOwner(i: number, color: number | null, mortgaged: boolean): void {
    this.drawOwner(i, color, mortgaged);
  }

  private drawBuildings(i: number, houses: number, animate: boolean): void {
    const c = this.buildGfx[i];
    const r = this.rects[i];
    if (!c || !r || r.side === -1) return;
    if (c.children.length === houses && !animate) return;
    c.removeChildren().forEach((x) => x.destroy());
    if (houses === 0) return;
    const horizontal = r.side === 0 || r.side === 2;
    const band = Math.min(r.w, r.h) * 0.22;
    const bx = r.side === 1 ? r.x + r.w - band - 2 : r.side === 3 ? r.x + 2 : r.x + 2;
    const by = r.side === 2 ? r.y + r.h - band - 2 : r.y + 2;
    const n = houses === 5 ? 1 : houses;
    for (let k = 0; k < n; k++) {
      const g = new Graphics();
      const s = band * 0.62;
      // Petite maison (cabane) ou tour, vues de face, avec toit.
      if (houses === 5) g.poly([-s * 0.7, s / 2, -s * 0.7, -s * 0.5, 0, -s * 1.1, s * 0.7, -s * 0.5, s * 0.7, s / 2]).fill(palette.orange).stroke({ width: 1.5, color: CARTON.ink });
      else g.poly([-s / 2, s / 2, -s / 2, -s * 0.1, 0, -s * 0.6, s / 2, -s * 0.1, s / 2, s / 2]).fill(CARTON.ivory).stroke({ width: 1.5, color: CARTON.ink });
      const len = horizontal ? r.w - 4 : r.h - 4;
      const pos = houses === 5 ? len / 2 : (len / (n + 1)) * (k + 1);
      if (horizontal) g.position.set(bx + pos, by + band / 2);
      else g.position.set(bx + band / 2, by + pos);
      c.addChild(g);
      if (animate && k === n - 1) {
        g.scale.set(0);
        this.tween(320, (t) => g.scale.set(ease.outBack(t)));
      }
    }
  }

  /** Pion « de jeu de société » : socle, corps, tête. */
  private makeToken(_name: string, color: number): Container {
    const c = new Container();
    const r = Math.max(9, this.size * 0.017);
    const g = new Graphics();
    g.ellipse(2, r * 0.95, r * 0.95, r * 0.32).fill({ color: CARTON.shadow, alpha: 0.35 });
    g.ellipse(0, r * 0.75, r * 0.85, r * 0.32).fill(color).stroke({ width: 2, color: CARTON.ink });
    g.moveTo(-r * 0.55, r * 0.7)
      .quadraticCurveTo(-r * 0.2, -r * 0.1, -r * 0.28, -r * 0.45)
      .lineTo(r * 0.28, -r * 0.45)
      .quadraticCurveTo(r * 0.2, -r * 0.1, r * 0.55, r * 0.7)
      .closePath()
      .fill(color)
      .stroke({ width: 2, color: CARTON.ink });
    g.circle(0, -r * 0.82, r * 0.48).fill(color).stroke({ width: 2, color: CARTON.ink });
    g.circle(-r * 0.15, -r * 0.95, r * 0.12).fill({ color: 0xffffff, alpha: 0.55 });
    c.addChild(g);
    return c;
  }

  private tokenSpot(pid: string, pos: number): { x: number; y: number } {
    const others = [...this.tokenPos.entries()].filter(([id, p]) => p === pos && this.view?.players.find((x) => x.id === id && !x.bankrupt));
    const idx = Math.max(0, others.findIndex(([id]) => id === pid));
    const n = Math.max(1, others.length);
    const c = this.center(pos);
    if (n === 1) return c;
    const a = (idx / n) * Math.PI * 2;
    const rad = Math.max(8, this.size * 0.018);
    return { x: c.x + Math.cos(a) * rad, y: c.y + Math.sin(a) * rad };
  }

  private restack(): void {
    for (const [id, pos] of this.tokenPos) {
      const t = this.tokens.get(id);
      if (!t || this.moving.has(id)) continue;
      const s = this.tokenSpot(id, pos);
      t.position.set(s.x, s.y);
    }
  }

  // --- Animations ----------------------------------------------------------------

  private tween(ms: number, step: (k: number) => void): Promise<void> {
    // Mode test (?fast) : pas d'attente de frame, l'animation saute à la fin.
    if (this.speed >= 50) {
      step(1);
      return Promise.resolve();
    }
    return new Promise((done) => this.tweens.push({ t: 0, dur: Math.max(1, ms / this.speed), step, done }));
  }

  private wait(ms: number): Promise<void> {
    return this.tween(ms, () => {});
  }

  private readonly moving = new Set<string>();

  /** Fait sauter un pion case par case (ou glisser directement si steps = 0). */
  async moveToken(pid: string, from: number, to: number, steps: number): Promise<void> {
    const tok = this.tokens.get(pid);
    if (!tok) return;
    this.moving.add(pid);
    this.tokensLayer.addChild(tok); // au-dessus des autres
    if (steps === 0) {
      const a = { x: tok.x, y: tok.y };
      const b = this.center(to);
      await this.tween(650, (k) => {
        const e = ease.inOut(k);
        tok.position.set(a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e - Math.sin(k * Math.PI) * this.size * 0.12);
        tok.rotation = k * Math.PI * 2;
      });
      tok.rotation = 0;
    } else {
      const dir = Math.sign(steps);
      let cur = from;
      for (let k = 0; k < Math.abs(steps); k++) {
        const next = (cur + dir + 40) % 40;
        const a = { x: tok.x, y: tok.y };
        const b = this.center(next);
        await this.tween(150, (t) => {
          const e = ease.outCubic(t);
          tok.position.set(a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e - Math.sin(t * Math.PI) * this.size * 0.025);
          tok.scale.set(1 + Math.sin(t * Math.PI) * 0.15, 1 - Math.sin(t * Math.PI) * 0.08);
        });
        sfx.step();
        cur = next;
      }
      tok.scale.set(1);
      // Petit rebond d'arrivée.
      await this.tween(180, (t) => tok.scale.set(1 + Math.sin(t * Math.PI) * 0.25, 1 - Math.sin(t * Math.PI) * 0.18));
    }
    this.tokenPos.set(pid, to);
    this.moving.delete(pid);
    this.restack();
  }

  private lastDice: [number, number] = [5, 2];

  /** Lancer optimiste : les dés s'agitent dès le clic, en attendant le résultat serveur. */
  startShake(): void {
    if (this.shaking) return;
    this.shaking = true;
    sfx.dice();
  }

  async showDice(d: [number, number]): Promise<void> {
    if (!this.shaking) {
      this.shaking = true;
      sfx.dice();
      await this.wait(380);
    } else {
      await this.wait(220);
    }
    this.shaking = false;
    this.lastDice = d;
    // Les dés roulent sur le carton : ils partent du coin, rebondissent et se posent.
    const mid = this.size / 2;
    const home = this.dice.map((_, k) => ({ x: mid + (k ? 1 : -1) * this.size * 0.06, y: mid + this.size * 0.02 }));
    const start = home.map((p, k) => ({ x: p.x + this.size * (0.16 + k * 0.04), y: p.y + this.size * 0.12 }));
    let flip = 0;
    await this.tween(620, (t) => {
      const e = ease.outCubic(t);
      flip++;
      this.dice.forEach((die, k) => {
        const hop = Math.abs(Math.sin(t * Math.PI * 3)) * (1 - t) * this.size * 0.05;
        die.position.set(start[k]!.x + (home[k]!.x - start[k]!.x) * e, start[k]!.y + (home[k]!.y - start[k]!.y) * e - hop);
        die.rotation = (1 - e) * Math.PI * 3 * (k ? -1 : 1);
        if (t < 0.75 && flip % 3 === 0) this.drawDie(k, 1 + Math.floor(Math.random() * 6));
        else if (t >= 0.75) this.drawDie(k, d[k]!);
      });
    });
    this.dice.forEach((die, k) => {
      die.position.set(home[k]!.x, home[k]!.y);
      die.rotation = 0;
      this.drawDie(k, d[k]!);
    });
  }

  private drawDie(k: number, v: number): void {
    const die = this.dice[k];
    if (!die) return;
    const g = die.children[0] as Graphics;
    const s = this.size * 0.07;
    g.clear()
      .roundRect(-s / 2 + 3, -s / 2 + 4, s, s, s * 0.2)
      .fill({ color: CARTON.shadow, alpha: 0.35 })
      .roundRect(-s / 2, -s / 2, s, s, s * 0.2)
      .fill(CARTON.ivory)
      .stroke({ width: 2, color: CARTON.ink });
    const pip = (x: number, y: number) => g.circle(x * s * 0.27, y * s * 0.27, s * 0.085).fill(x === 0 && y === 0 && v === 1 ? palette.orange : CARTON.ink);
    const P: Record<number, [number, number][]> = {
      1: [[0, 0]],
      2: [[-1, -1], [1, 1]],
      3: [[-1, -1], [0, 0], [1, 1]],
      4: [[-1, -1], [1, -1], [-1, 1], [1, 1]],
      5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]],
      6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]],
    };
    for (const [x, y] of P[v] ?? []) pip(x, y);
  }

  /** Pièces qui volent d'une case à l'autre (null = banque, au centre). */
  async coins(fromTile: number | null, toTile: number | null, amount: number): Promise<void> {
    const mid = { x: this.size / 2, y: this.size / 2 };
    const a = fromTile === null ? mid : this.center(fromTile);
    const b = toTile === null ? mid : this.center(toTile);
    const n = Math.min(7, 1 + Math.floor(amount / 100));
    const w = Math.max(16, this.size * 0.034);
    const coins = Array.from({ length: n }, () => {
      // Billet de banque de Bourg-les-Bizarres.
      const g = new Graphics()
        .rect(-w / 2, -w * 0.28, w, w * 0.56)
        .fill(CARTON.note)
        .stroke({ width: 1.5, color: CARTON.ink })
        .rect(-w / 2 + 3, -w * 0.28 + 3, w - 6, w * 0.56 - 6)
        .stroke({ width: 1, color: palette.mauve, alpha: 0.8 })
        .circle(0, 0, w * 0.12)
        .fill(palette.orange);
      g.position.set(a.x, a.y);
      this.fx.addChild(g);
      return g;
    });
    const lift = this.size * 0.08;
    await this.tween(560 + n * 30, (t) => {
      coins.forEach((g, k) => {
        const tt = Math.min(1, Math.max(0, t * 1.4 - k * 0.05));
        const e = ease.inOut(tt);
        g.position.set(a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e - Math.sin(tt * Math.PI) * lift);
        g.rotation = Math.sin(tt * Math.PI * 3 + k) * 0.5;
        g.alpha = tt >= 1 ? 0 : 1;
      });
    });
    coins.forEach((g) => g.destroy());
  }

  async pulseTile(i: number, color: number = palette.orange): Promise<void> {
    const r = this.rects[i];
    if (!r) return;
    const g = new Graphics().roundRect(r.x, r.y, r.w, r.h, 5).stroke({ width: 3, color });
    this.fx.addChild(g);
    await this.tween(520, (t) => {
      g.alpha = 1 - t;
      g.scale.set(1);
    });
    g.destroy();
  }

  async buildAnim(i: number, houses: number): Promise<void> {
    this.drawBuildings(i, houses, true);
    await this.dust(i);
  }

  private async dust(i: number): Promise<void> {
    const c = this.center(i);
    const parts = Array.from({ length: 10 }, () => {
      const g = new Graphics().circle(0, 0, 2.5).fill({ color: palette.textSoft, alpha: 0.8 });
      g.position.set(c.x, c.y);
      this.fx.addChild(g);
      return { g, a: Math.random() * Math.PI * 2, v: 10 + Math.random() * 18 };
    });
    await this.tween(420, (t) => parts.forEach((p) => {
      p.g.position.set(c.x + Math.cos(p.a) * p.v * t, c.y + Math.sin(p.a) * p.v * t);
      p.g.alpha = 1 - t;
    }));
    parts.forEach((p) => p.g.destroy());
  }

  tokenTile(pid: string): number | null {
    return this.tokenPos.get(pid) ?? null;
  }

  private readonly update = (ticker: Ticker): void => {
    const dt = ticker.deltaMS;
    const list = this.tweens;
    this.tweens = [];
    const keep: Tween[] = [];
    for (const tw of list) {
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      tw.step(k);
      if (k >= 1) tw.done();
      else keep.push(tw);
    }
    this.tweens.push(...keep);
    if (this.shaking) {
      this.shakeClock += dt;
      if (this.shakeClock > 70) {
        this.shakeClock = 0;
        this.dice.forEach((d, k) => {
          this.drawDie(k, 1 + Math.floor(Math.random() * 6));
          d.rotation = (Math.random() - 0.5) * 0.9;
        });
      }
    }
  };

  destroy(): void {
    this.app.ticker.remove(this.update);
    this.app.destroy({ removeView: true }, { children: true });
    this.host.replaceChildren();
  }
}
