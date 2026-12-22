import { Container, Rectangle, Sprite, type Renderer } from "pixi.js";
import { ARENAS, ARENA_H, ARENA_W, Hz, LUSTRE, WARN, cloudAt, envAt, fallingSolid, hazardPhase, type ArenaDef, type Env, type Hazard, type Solid } from "@tripot/shared";
import { INK, mixed, type Brush } from "./brush.js";
import { FRONTS, STAGES, chantier, hotel, nuages, pistes, train } from "./lieux.js";
import { cave, cirque, roue, toits, usine, volcan } from "./scenes.js";
import { BOTTOM, FRAME, Sheet, paperGrain, skyline, type Layer, type Look, type NewSheet } from "./sheet.js";

/*
 * Un lieu assemblé : des plans peints une fois, qui glissent selon la caméra, et tout ce qui y bouge
 * (nacelles, sièges, monte-charges, nuages, pluie…), tracé au pinceau là où la simulation le place. Le
 * fond reste sourd et peu contrasté : les bonshommes, cernés d'encre, passent devant.
 */

const LOOKS: Record<string, Look> = {
  toits: { sky: ["#1e2f57", "#5f6b9c", "#e6a586"], far: "#4d5f8a", mid: "#38476f", near: "#28345a", board: "#a87850", boardTop: "#d9824f", string: "#2b1a33" },
  usine: { sky: ["#4a3140", "#b0824f"], far: "#7d5a4f", mid: "#614248", near: "#48303f", board: "#8f6b58", boardTop: "#e0a944", string: "#2b1a33" },
  roue: { sky: ["#e59a5c", "#f6cf8e", "#fbe9bf"], far: "#c9806a", mid: "#a3585a", near: "#7a3b4a", board: "#a5735a", boardTop: "#e8b04a", string: "#2b1a33" },
  cave: { sky: ["#241626", "#5a3a3c"], far: "#4d3237", mid: "#3f2730", near: "#2c1a26", board: "#7d5b50", boardTop: "#c98a5a", string: "#1d1019" },
  cirque: { sky: ["#4a2038", "#c07050"], far: "#7a3448", mid: "#612a42", near: "#45203a", board: "#b07a58", boardTop: "#e8b04a", string: "#2b1426" },
  volcan: { sky: ["#3a1f33", "#9c4a45"], far: "#74384a", mid: "#592a40", near: "#411d33", board: "#7a4f55", boardTop: "#c9503a", string: "#2b1426" },
  train: { sky: ["#6fa9d8", "#bcd6e2", "#f7e6c4"], far: "#d39866", mid: "#dcae74", near: "#8d6a4f", board: "#a83c30", boardTop: "#efd9ae", string: "#5d4336" },
  pistes: { sky: ["#8fb2d6", "#c9dcec", "#f4f3ee"], far: "#9db4cf", mid: "#4d6478", near: "#3f5468", board: "#cfe0f0", boardTop: "#ffffff", string: "#46505e" },
  chantier: { sky: ["#5d646e", "#868d94", "#a9adae"], far: "#777e86", mid: "#6b7279", near: "#4f555d", board: "#a7a39c", boardTop: "#d6d3cb", string: "#33363d" },
  hotel: { sky: ["#4a1c22", "#6a2a2a"], far: "#74302e", mid: "#54301f", near: "#4a2620", board: "#8a5434", boardTop: "#a03034", string: "#c9973f" },
  nuages: { sky: ["#6c94cc", "#b9c4dc", "#ffd9ae", "#ffc09a"], far: "#f3b79a", mid: "#fbe0cb", near: "#fffaf2", board: "#8a5a3c", boardTop: "#c08a55", string: "#8a6450" },
};
const SCENES: Record<string, (l: Look, sheet: NewSheet, out: Layer[]) => void> = { toits, usine, volcan, roue, cave, cirque, train, pistes, chantier, hotel, nuages };
/** Arènes dont les plateformes fines sont des planches suspendues, donc mobiles. */
const HUNG = new Set(["toits"]);
const css = (c: string): number => Number.parseInt(c.slice(1), 16);

/** Scène de jeu des lieux d'origine : carton ondulé posé ou suspendu par des fils. */
function cardboard(a: ArenaDef, l: Look, s: Sheet): void {
  const g = s.g;
  for (const r of a.solids.filter((x) => !(x.thin && HUNG.has(a.id)))) {
    if (r.bounce) {
      trampoline(r, l, s);
      continue;
    }
    const deep = depth(r);
    s.cut(l.board, (c) => c.roundRect(r.x, r.y, r.w, r.h + deep, r.thin ? 4 : 7), { shadow: 14 });
    // Tranche du carton : la cannelure.
    g.save();
    g.beginPath();
    g.roundRect(r.x, r.y, r.w, r.h + deep, r.thin ? 4 : 7);
    g.clip();
    g.strokeStyle = "rgba(50, 24, 30, 0.34)";
    g.lineWidth = 2;
    const y0 = r.y + (r.thin ? 9.5 : 26);
    const amp = r.thin ? 2.4 : 6;
    g.beginPath();
    for (let x = r.x; x <= r.x + r.w; x += 3) g.lineTo(x, y0 + Math.sin(x * (r.thin ? 0.6 : 0.36)) * amp);
    g.stroke();
    if (deep) {
      const shade = g.createLinearGradient(0, r.y + 40, 0, r.y + r.h + deep);
      shade.addColorStop(0, "rgba(40, 16, 34, 0)");
      shade.addColorStop(1, "rgba(40, 16, 34, 0.75)");
      g.fillStyle = shade;
      g.fillRect(r.x, r.y + 40, r.w, r.h + deep);
    }
    g.fillStyle = l.boardTop;
    g.fillRect(r.x, r.y, r.w, r.thin ? 5 : 11);
    g.fillStyle = "rgba(255, 240, 214, 0.5)";
    g.fillRect(r.x, r.y, r.w, 2);
    g.restore();
  }
}
const depth = (r: Solid): number => (!r.thin && !r.bounce && r.y > 600 && r.w > 100 ? 260 : 0);

function trampoline(r: Solid, l: Look, s: Sheet): void {
  for (const x of [r.x + 16, r.x + r.w - 34]) s.cut(l.near, (g) => g.rect(x, r.y + 8, 18, 220), { shadow: 6 });
  s.cut("#e0607e", (g) => g.roundRect(r.x, r.y - 2, r.w, 13, 6), { shadow: 12, rim: "rgba(255,240,220,0.55)" });
  // Les ressorts, entre la toile et le cadre.
  for (let x = r.x + 26; x < r.x + r.w - 16; x += 26) s.line("rgba(245, 230, 210, 0.75)", 3, (g) => { for (let q = 0; q < 6; q++) g.lineTo(x + (q % 2 ? 5 : -5), r.y + 14 + q * 5); });
}

/** Rideau et rampe : le cadre du petit théâtre, hors de la zone de jeu. */
function curtains(l: Look, sheet: NewSheet, out: Layer[]): void {
  for (const side of [-1, 1]) {
    const s = sheet(0.5, side < 0 ? { x: -700, w: 460 } : { x: 1840, w: 460 });
    const edge = side < 0 ? -330 : ARENA_W + 330;
    for (let k = 0; k < 5; k++) {
      const x = edge + side * (k * 74);
      s.cut(k % 2 ? "#6a2a40" : "#7c3249", (g) => {
        g.moveTo(x - side * 20, FRAME.y);
        g.bezierCurveTo(x - side * 46, 100, x + side * 26, 420, x - side * 8, BOTTOM);
        g.lineTo(x + side * 120, BOTTOM);
        g.lineTo(x + side * 120, FRAME.y);
        g.closePath();
      }, { shadow: 22 });
    }
    s.finish(1.12, out);
  }
  const ramp = sheet(0.5, { y: 960 });
  ramp.cut(l.near, skyline((x) => 1010 + Math.sin(x * 0.012) * 18 + (Math.floor(x / 96) % 2) * 10), { shadow: 26 });
  ramp.finish(1.12, out);
}

/** Zone peinte de la scène : ce qui entoure les plateformes, et leur ombre. */
function stageRegion(a: ArenaDef): { x: number; y: number; w: number; h: number } {
  const wide = STAGES[a.id] ? 170 : 30;
  const x = Math.max(FRAME.x, Math.min(...a.solids.map((s) => s.x)) - wide);
  const x1 = Math.min(FRAME.x + FRAME.w, Math.max(...a.solids.map((s) => s.x + s.w)) + wide);
  const tall = a.id === "nuages" ? 780 : a.id === "chantier" ? 90 : 50;
  const y = Math.max(FRAME.y, Math.min(...a.solids.map((s) => s.y)) - tall);
  const y1 = Math.min(BOTTOM, Math.max(...a.solids.map((s) => s.y + s.h + (STAGES[a.id] ? 270 : s.bounce ? 230 : depth(s)))) + 24);
  return { x, y, w: x1 - x, h: y1 - y };
}

interface Placed {
  sprite: Sprite;
  /** Copie mise bout à bout, pour les plans qui défilent. */
  twin: Sprite | null;
  layer: Layer;
}

export class ArenaArt {
  readonly back = new Container();
  readonly front = new Container();
  private readonly placed: Placed[] = [];
  private readonly arena: ArenaDef;
  private readonly look: Look;
  private camX = ARENA_W / 2;
  private camY = ARENA_H / 2;
  private tick = 0;
  /** Tous les fonds en une image, au cran bas. */
  private merged: Sprite | null = null;

  /** `low` : cran bas. Un seul fond opaque, sans premier plan, des textures plus petites. */
  constructor(id: string, low = false) {
    const arena = ARENAS[id] ?? ARENAS.toits!;
    this.arena = arena;
    const look = (this.look = LOOKS[arena.id] ?? LOOKS.toits!);
    const grain = paperGrain();
    const sheet: NewSheet = (scale, region) => new Sheet(low ? scale * 0.72 : scale, grain, region);

    const layers: Layer[] = [];
    const sky = sheet(0.12);
    const fade = sky.g.createLinearGradient(0, -120, 0, 800);
    look.sky.forEach((c, k) => fade.addColorStop(k / (look.sky.length - 1), c));
    sky.g.fillStyle = fade;
    sky.g.fillRect(FRAME.x, FRAME.y, FRAME.w, FRAME.h);
    layers.push({ sheet: sky, factor: 0, scroll: 0 });
    SCENES[arena.id]!(look, sheet, layers);
    const board = sheet(1, stageRegion(arena));
    (STAGES[arena.id] ?? ((s: Sheet, a: ArenaDef) => cardboard(a, look, s)))(board, arena);
    board.finish(1, layers);
    for (const l of low ? flatten(layers) : layers) this.add(l, this.back);
    if (!low) {
      const front: Layer[] = [];
      (FRONTS[arena.id] ?? ((s: NewSheet, out: Layer[]) => curtains(look, s, out)))(sheet, front);
      for (const l of front) this.add(l, this.front);
    }
    this.move();
  }

  private add(layer: Layer, into: Container): void {
    const sprite = layer.sheet.sprite();
    const twin = layer.scroll ? new Sprite(sprite.texture) : null;
    twin?.scale.copyFrom(sprite.scale);
    into.addChild(sprite);
    if (twin) into.addChild(twin);
    this.placed.push({ sprite, twin, layer });
  }

  /** Décale chaque plan selon la caméra (centre de l'arène = repos), et fait défiler le paysage. */
  parallax(camX: number, camY: number, tick: number): void {
    this.camX = camX;
    this.camY = camY;
    this.tick = tick;
    this.move();
  }

  private move(): void {
    const dx = this.camX - ARENA_W / 2;
    const dy = this.camY - ARENA_H / 2;
    this.merged?.position.set(FRAME.x + dx * 0.75, FRAME.y + dy * 0.6);
    for (const { sprite, twin, layer } of this.placed) {
      const { x, y, w } = layer.sheet.region;
      const k = 1 - layer.factor;
      const slide = layer.scroll ? (this.tick * layer.scroll) % w : 0;
      sprite.position.set(x + dx * k - slide, y + dy * k * 0.8);
      twin?.position.set(x + dx * k - slide + w, y + dy * k * 0.8);
    }
  }

  /** Tout ce qui bouge dans le décor, derrière les bonshommes. `rich` : effets d'ambiance en plus. */
  draw(b: Brush, env: Env, hz: Hazard | null, tick: number, rich: boolean): void {
    const a = this.arena;
    b.home();
    const first = a.solids.length;
    const string = css(this.look.string);
    switch (a.id) {
      case "train":
        ballast(b, tick, hz);
        break;
      case "pistes":
        lines(b, env.solids, first, a.movers!.length, string);
        break;
      case "chantier":
        works(b, env.solids, first, rich, tick);
        break;
      case "hotel":
        chandelier(b, env.solids[first]!, hz, tick, rich);
        break;
      case "nuages":
        for (let k = 0; k < 2; k++) balloon(b, env.solids[first + k]!, k, tick);
        for (const c of a.clouds!) cloud(b, c.x, c.y, c.w, cloudAt(c, tick), tick);
        break;
      case "toits":
        this.planks(b, hz, tick);
        break;
      default:
        if (a.wheel) wheel(b, a, env.solids, first);
        else for (const r of a.solids) if (r.thin) for (let q = 0; q < 2; q++) b.move(q ? r.x + r.w - 22 : r.x + 22, FRAME.y).line(q ? r.x + r.w - 22 : r.x + 22, r.y + 2).stroke(2.5, string);
    }
  }

  /** Météo et poussières, devant les bonshommes. */
  weather(b: Brush, tick: number, rich: boolean): void {
    b.home();
    const n = rich ? 1 : 0.4;
    if (this.arena.id === "pistes")
      for (let k = 0; k < 170 * n; k++) {
        const near = 1 + (k % 3) * 0.6;
        const x = mod(k * 337.3 + tick * (0.9 + (k % 5) * 0.16) * near + Math.sin(tick / 40 + k) * 24, 2500) - 450;
        const y = mod(k * 211.7 + tick * (1.5 + (k % 4) * 0.32) * near, 1300) - 260;
        b.disc(x, y, 1.9 * near, 0xffffff, 0.8);
      }
    else if (this.arena.id === "chantier")
      for (let k = 0; k < 150 * n; k++) {
        const x = mod(k * 283.1 - tick * 7.5, 2500) - 450;
        const y = mod(k * 157.9 + tick * (25 + (k % 5) * 2), 1400) - 340;
        b.move(x, y).line(x - 11, y + 40).stroke(2.2, 0xdfe8ee, 0.36);
      }
    else if (this.arena.id === "train" && rich)
      for (let k = 0; k < 16; k++) {
        const x = 2300 - mod(k * 341 + tick * (15 + (k % 4) * 3), 3000);
        const y = 120 + ((k * 97) % 680);
        b.move(x, y).line(x + 60 + (k % 3) * 40, y - 2).stroke(2.4, 0xfff4da, 0.24);
      }
    else if (this.arena.id === "hotel" && rich)
      for (let k = 0; k < 22; k++) b.disc(150 + mod(k * 191 + tick * 0.12 * (1 + (k % 3)), 1300), 150 + mod(k * 83 - tick * 0.1, 540) + Math.sin(tick / 70 + k) * 9, 1.7, 0xffd9a0, 0.4);
  }

  /** Planches des Toits : celle dont le fil lâche tremble, puis tombe. */
  private planks(b: Brush, hz: Hazard | null, tick: number): void {
    const { t, on } = hazardPhase(hz, tick);
    const loose = hz?.kind === Hz.Fil && t >= 0 ? fallingSolid(this.arena, hz) : -1;
    for (const [i, s] of this.arena.solids.entries()) {
      if (!s.thin) continue;
      let y = s.y;
      let tilt = 0;
      const shaking = i === loose && !on;
      const fallen = i === loose && on ? t - WARN : -1;
      if (shaking) tilt = Math.sin(t * 1.3) * 0.02 * (0.3 + t / WARN);
      if (fallen >= 0) {
        y += fallen * fallen * 0.42;
        tilt = Math.min(1.2, fallen * 0.05);
      }
      b.home();
      for (let side = -1; side < 2; side += 2) {
        const x = s.x + s.w / 2 + side * (s.w / 2 - 22);
        // Le fil lâché pend et se balance.
        if (fallen >= 0) b.move(x, FRAME.y).curve(x, s.y - 260, x + Math.sin(tick / 9) * 26, s.y - 70);
        else b.move(x, FRAME.y).line(x, s.y + 4 + (shaking ? Math.sin(t * 1.3) * side * 2 : 0));
        b.stroke(2.5, shaking && Math.floor(t / 8) % 2 ? 0xe8b04a : 0x2b1a33);
      }
      if (y < ARENA_H + 400) plank(b, s.x + s.w / 2, y, s.w, tilt, css(this.look.board), css(this.look.boardTop));
    }
    b.home();
  }

  /** Passage au cran bas en pleine partie (ou retour) : les fonds déjà peints sont fondus par la carte graphique. */
  simplify(renderer: Renderer, on: boolean): void {
    const plain = (l: Layer) => l.factor < 0.9 && l.scroll < 1;
    if (on && !this.merged && this.placed.filter((p) => plain(p.layer)).length > 1) {
      const group = new Container();
      for (const { sprite, layer } of this.placed) {
        if (!plain(layer)) continue;
        const copy = new Sprite(sprite.texture);
        copy.position.set(layer.sheet.region.x, layer.sheet.region.y);
        copy.scale.copyFrom(sprite.scale);
        group.addChild(copy);
      }
      const texture = renderer.generateTexture({ target: group, frame: new Rectangle(FRAME.x, FRAME.y, FRAME.w, FRAME.h), resolution: 0.4 });
      group.destroy({ children: true });
      this.merged = new Sprite(texture);
      this.back.addChildAt(this.merged, 0);
    }
    if (this.merged) this.merged.visible = on;
    for (const { sprite, twin, layer } of this.placed)
      if (plain(layer) && this.merged) {
        sprite.visible = !on;
        if (twin) twin.visible = !on;
      }
    this.front.visible = !on;
    this.move();
  }

  destroy(): void {
    this.merged?.destroy({ texture: true, textureSource: true });
    for (const { sprite, twin } of this.placed) {
      twin?.destroy();
      sprite.destroy({ texture: true, textureSource: true });
    }
    this.placed.length = 0;
    this.back.destroy();
    this.front.destroy();
  }
}

/** Cran bas : tous les plans de fond fondus en une seule image opaque ; ceux qui défilent restent à part. */
function flatten(layers: Layer[]): Layer[] {
  const flat = new Sheet(0.4, document.createElement("canvas"));
  const kept: Layer[] = [];
  for (const l of layers) {
    // Un lointain qui défile à peine peut s'arrêter ; seul le plan proche garde son mouvement.
    if (l.factor >= 0.9 || l.scroll >= 1) {
      kept.push(l);
      continue;
    }
    const { x, y, w, h } = l.sheet.region;
    flat.g.drawImage(l.sheet.canvas, x, y, w, h);
    l.sheet.canvas.width = l.sheet.canvas.height = 0;
  }
  return [{ sheet: flat, factor: 0.25, scroll: 0 }, ...kept];
}

const mod = (v: number, n: number): number => ((v % n) + n) % n;

// --- Ce qui bouge dans chaque lieu ----------------------------------------------------------------------------

/** Planche : dessus clair, cerne d'encre, ombre sous le bord. */
function plank(b: Brush, x: number, y: number, w: number, tilt: number, color: number, top: number): void {
  b.at(x, y, tilt).box(-w / 2, 0, w, 15, 4).fill(color).stroke(4, INK).rect(-w / 2 + 3, 1, w - 6, 5, top).rect(-w / 2 + 3, 1, w - 6, 2, mixed(top, 0xffffff, 0.5)).home();
}

function wheel(b: Brush, a: ArenaDef, solids: readonly Solid[], first: number): void {
  const w = a.wheel!;
  b.ring(w.x, w.y + 4, w.r, 14, INK).ring(w.x, w.y + 4, w.r, 6, 0xf3e2c0);
  for (let k = 0; k < w.count; k++) {
    const s = solids[first + k]!;
    b.move(w.x, w.y + 4).line(s.x + s.w / 2, s.y + 4).stroke(8, INK).move(w.x, w.y + 4).line(s.x + s.w / 2, s.y + 4).stroke(3.5, 0xd9c09a).inked(s.x + s.w / 2, s.y + 4, 11, 0xd9573f, 4);
  }
  b.inked(w.x, w.y + 4, 27, 0xd9573f, 5).disc(w.x, w.y + 4, 11, 0xf3e2c0);
  for (let k = 0; k < w.count; k++) {
    const s = solids[first + k]!;
    plank(b, s.x + s.w / 2, s.y, s.w, 0, 0xa5735a, 0xe8b04a);
  }
  for (const r of a.solids) {
    if (!r.thin) continue;
    for (let q = 0; q < 2; q++) b.move(q ? r.x + r.w - 22 : r.x + 22, FRAME.y).line(q ? r.x + r.w - 22 : r.x + 22, r.y + 2).stroke(2.5, 0x2b1a33);
    // La plateforme du milieu passe devant le moyeu.
    plank(b, r.x + r.w / 2, r.y, r.w, 0, 0xa5735a, 0xe8b04a);
  }
}

/** Traverses et cailloux qui filent sous le train. */
function ballast(b: Brush, tick: number, hz: Hazard | null): void {
  const braking = hz?.kind === Hz.Frein && hazardPhase(hz, tick).on;
  const run = tick * (braking ? 9 : 19);
  for (let k = 0; k < 24; k++) {
    const x = 2300 - mod(k * 125 + run, 3000);
    b.rect(x, 853, 44, 11, 0x54392f);
  }
  b.rect(FRAME.x, 846, FRAME.w, 6, 0xb9a89a).rect(FRAME.x, 846, FRAME.w, 2, 0xe6dace);
  for (let k = 0; k < 34; k++) {
    const x = 2300 - mod(k * 211 + run * 1.05, 3000);
    const y = 872 + ((k * 53) % 90);
    b.move(x, y).line(x + 34 + (k % 4) * 16, y).stroke(4, k % 3 ? 0xa98462 : 0x6d4e3d);
  }
}

/** Télésiège : le câble, puis chaque siège et sa perche. */
function lines(b: Brush, solids: readonly Solid[], first: number, count: number, ink: number): void {
  const y = solids[first]!.y - 186;
  b.move(FRAME.x, y - 30).line(FRAME.x + FRAME.w, y - 30).stroke(5, ink);
  for (let k = 0; k < count; k++) {
    const s = solids[first + k]!;
    const x = s.x + s.w / 2;
    if (x < -520 || x > 2120) continue;
    b.box(x - 15, y - 40, 30, 16, 5).fill(0xe0a030).stroke(3.5, INK);
    b.move(x, y - 26).line(x, y + 78).line(x - s.w / 2 + 8, y + 104).line(x - s.w / 2 + 8, s.y + 4).stroke(8, INK);
    b.move(x, y + 78).line(x + s.w / 2 - 8, y + 104).line(x + s.w / 2 - 8, s.y + 4).stroke(8, INK);
    b.move(x, y - 26).line(x, y + 78).line(x - s.w / 2 + 8, y + 104).line(x - s.w / 2 + 8, s.y + 4).stroke(3.5, 0x9aa7b8);
    b.move(x, y + 78).line(x + s.w / 2 - 8, y + 104).line(x + s.w / 2 - 8, s.y + 4).stroke(3.5, 0x9aa7b8);
    b.box(s.x + 8, s.y - 40, s.w - 16, 16, 4).fill(0xb8452f).stroke(3.5, INK);
    plank(b, x, s.y, s.w, 0, 0xb8452f, 0xf4f8fc);
  }
}

/** Monte-charges sur leurs rails, et la poutrelle au bout du câble de la grue. */
function works(b: Brush, solids: readonly Solid[], first: number, rich: boolean, tick: number): void {
  for (let k = 0; k < 2; k++) {
    const s = solids[first + k]!;
    for (let q = 0; q < 2; q++) b.rect(q ? s.x + s.w - 14 : s.x + 6, 300, 8, 1000, 0x7f858c).rect(q ? s.x + s.w - 14 : s.x + 6, 300, 3, 1000, 0xb3b9be);
    b.rect(s.x, 292, s.w, 14, 0xd9a02c).move(s.x + s.w / 2, 300).line(s.x + s.w / 2, s.y - 76).stroke(3, INK);
    b.move(s.x + 10, s.y).line(s.x + 10, s.y - 74).line(s.x + s.w - 10, s.y - 74).line(s.x + s.w - 10, s.y).stroke(8, INK);
    b.move(s.x + 10, s.y).line(s.x + 10, s.y - 74).line(s.x + s.w - 10, s.y - 74).line(s.x + s.w - 10, s.y).stroke(3.5, 0xe0a52e);
    b.box(s.x, s.y, s.w, 17, 3).fill(0xe0a52e).stroke(4, INK);
    for (let q = 0; q < s.w / 30 - 0.5; q++) b.move(s.x + 10 + q * 30, s.y + 14).line(s.x + 20 + q * 30, s.y + 4).stroke(5.5, 0x33363d);
  }
  const g = solids[first + 2]!;
  const x = g.x + g.w / 2;
  // Le câble monte jusqu'à la flèche, hors de l'écran même quand on recule.
  b.move(x + (800 - x) * 1.6, g.y - 1366).line(x, g.y - 104).stroke(5, INK).inked(x, g.y - 98, 9, 0xd9a02c, 4);
  b.move(g.x + 26, g.y).line(x, g.y - 90).line(g.x + g.w - 26, g.y).stroke(4, INK);
  b.box(g.x, g.y, g.w, 9, 2).fill(0xb0482f).stroke(4, INK).rect(g.x + 6, g.y + 9, g.w - 12, 13, 0x82342a).box(g.x, g.y + 20, g.w, 8, 2).fill(0xb0482f).stroke(4, INK);
  b.rect(g.x + 3, g.y + 1, g.w - 6, 3, 0xe08a6a);
  // Ronds de pluie dans les flaques.
  if (rich) for (let k = 0; k < 9; k++) {
    const p = mod(tick / 34 + k * 0.37, 1);
    b.oval(565 + ((k * 137) % 470), 714, 3 + p * 14, 1 + p * 2.6, 0xe6f0f6, 0.55 * (1 - p));
  }
}

/** Le lustre : plateau de laiton, bougies, pampilles, chaîne jusqu'au plafond. */
function chandelier(b: Brush, s: Solid, hz: Hazard | null, tick: number, rich: boolean): void {
  const x = s.x + s.w / 2;
  const { t, on } = hazardPhase(hz, tick);
  const warned = hz?.kind === Hz.Lustre && t >= 0 && !on;
  const sway = warned ? Math.sin(t * 0.8) * 5 * (t / WARN) : Math.sin(tick / 60) * 1.4;
  const broken = hz?.kind === Hz.Lustre && on && t < WARN + 130;
  if (broken) b.move(x + sway, FRAME.y).curve(x + 40, 60, x + Math.sin(tick / 8) * 22, 150).stroke(5, 0x7a5a28);
  else b.move(x, FRAME.y).line(x + sway * 0.4, s.y - 70).stroke(7, INK).move(x, FRAME.y).line(x + sway * 0.4, s.y - 70).stroke(3, 0xe0b254);
  const y = s.y;
  for (let k = -2; k <= 2; k++) b.move(x + sway * 0.4, y - 68).line(x + k * 50 + sway * 0.3, y).stroke(3.5, 0x9a7430);
  for (let k = 0; k < 13; k++) b.oval(s.x + 14 + k * 16, y + 22 + Math.sin((k / 12) * Math.PI) * 15 + Math.sin(tick / 19 + k) * 1.2, 4.5, 8, 0xfff2d6, 0.92);
  plank(b, x + sway * 0.2, y, s.w, 0, 0xc9973f, 0xf4d58a);
  for (let k = -2; k <= 2; k++) {
    // Les bougies sont sous le plateau : on marche dessus sans s'y brûler.
    const cx = x + k * 46 + sway * 0.3;
    const f = 1 + Math.sin(tick / 5 + k * 2) * 0.12;
    b.oval(cx, y - 5, 4.5 * f, 8 * f, 0xffd27a).oval(cx, y - 4, 2, 4, 0xfffaf0);
    if (rich) b.halo(cx, y - 6, 92 * f, 0xff9a3c, 0.17);
  }
  if (y > LUSTRE.y + 4 && on && t < WARN + 60) for (let k = 0; k < 8; k++) b.disc(s.x + 10 + k * 28, y + 40 + mod(t * 5 + k * 17, 50), 2.6, 0xfff2d6, 0.8);
}

/** Montgolfière : la nacelle sert de plateforme. */
function balloon(b: Brush, s: Solid, k: number, tick: number): void {
  const x = s.x + s.w / 2;
  const top = s.y - 330 + Math.sin(tick / 50 + k) * 3;
  const main = k ? 0x5f7fb0 : 0xc9573e;
  const r = 128;
  for (let q = 0; q < 4; q++) b.move(s.x + 12 + q * ((s.w - 24) / 3), s.y).line(x + (q - 1.5) * 34, top + 158).stroke(3, 0x7a5444);
  b.oval(x, top, r + 3.5, r * 1.08 + 3.5, INK).oval(x, top, r - 1, r * 1.08 - 1, main);
  b.start().line(x - 104, top + 80).line(x - 50, top + 172).line(x + 50, top + 172).line(x + 104, top + 80).close().fill(main);
  b.move(x - 108, top + 76).line(x - 50, top + 172).line(x + 50, top + 172).line(x + 108, top + 76).stroke(5, INK);
  b.oval(x - 62, top, 23, r * 0.92, 0xf6e3bd).oval(x + 62, top, 23, r * 0.92, 0xf6e3bd).oval(x, top, 24, r * 1.05, 0xf6e3bd);
  b.oval(x - 46, top - 62, 34, 24, 0xffffff, 0.22);
  const flame = 0.8 + Math.sin(tick / 4 + k * 3) * 0.2;
  b.halo(x, s.y - 128, 70, 0xffa040, 0.4 * flame).oval(x, s.y - 128, 6, 17 * flame, 0xffc860);
  // Panier d'osier sous le plancher.
  b.start().line(s.x + 14, s.y + 8).line(s.x + s.w - 14, s.y + 8).line(s.x + s.w - 30, s.y + 58).line(s.x + 30, s.y + 58).close().fill(0xa8713f).stroke(4.5, INK);
  for (let q = 0; q < 3; q++) b.move(s.x + 22 + q * 4, s.y + 22 + q * 13).line(s.x + s.w - 22 - q * 4, s.y + 22 + q * 13).stroke(3, 0x7d4f2c);
  plank(b, x, s.y, s.w, 0, 0xb98650, 0xf0cf96);
}

/** Nuage : plein, puis il s'effiloche ; absent, un voile montre où il va revenir. */
function cloud(b: Brush, x: number, y: number, w: number, k: number, tick: number): void {
  if (k <= 0) {
    // Absent : rien. Il se reforme en flocons épars, sans dessus plat qui ferait croire à un appui.
    if (k < -0.72) for (let q = 0; q < 4; q++) b.oval(x + (w * (q + 0.5)) / 4 + Math.sin(tick / 20 + q) * 9, y + 16 + (q % 2) * 13, w * 0.07, 7, 0xffffff, (-k - 0.72) * 1.6);
    return;
  }
  const n = 5;
  const shiver = k < 0.99 ? Math.sin(tick * 0.8) * 3 * (1 - k) : 0;
  for (let pass = 0; pass < 3; pass++)
    for (let q = 0; q < n; q++) {
      const px = x + (w * (q + 0.5)) / n + shiver + (1 - k) * (q - 2) * 13;
      const py = y + 17 + (q % 2 ? 0 : 5) + Math.sin(tick / 46 + q) * 1.6;
      const r = (w / n) * (0.78 + (q === 2 ? 0.16 : 0)) * (0.5 + 0.5 * k);
      if (pass === 0) b.oval(px, py + 10, r + 3, r * 0.62, 0xa8606c, 0.75 * k);
      else if (pass === 1) b.oval(px, py, r, r * 0.62, 0xffeedd, 0.4 + 0.6 * k);
      else b.oval(px - 4, py - 6, r * 0.66, r * 0.34, 0xffffff, 0.9 * k);
    }
  // Le dessus, net tant qu'il porte.
  if (k > 0.3) b.move(x + 8 + shiver, y + 3).line(x + w - 8 + shiver, y + 3).stroke(6, 0xffffff, Math.min(0.95, k * 1.2));
}

/** Pour l'affiche : le décor au repos. */
export const restEnv = (id: string): Env => envAt(ARENAS[id] ?? ARENAS.toits!, null, 0, 0);
