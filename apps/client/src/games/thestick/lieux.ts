import { ARENA_W, type ArenaDef, type Solid } from "@tripot/shared";
import { BOTTOM, FRAME, hash, oval, poly, skyline, type Layer, type Look, type NewSheet, type Sheet } from "./sheet.js";

/*
 * Cinq lieux aux ambiances franchement différentes : midi dans le désert, matin de neige, pluie sur un
 * chantier, hall d'hôtel à la lampe, lever de soleil au-dessus des nuages. Pour chacun, les plans de
 * fond, puis la scène de jeu, seule calée sur les collisions.
 */

const W = FRAME.w;
/** Répète un motif pour que le paysage se raccorde à lui-même en défilant. */
const tiled = (sheet: Sheet, x: number, paint: (x: number, s: Sheet) => void): void => {
  for (const d of [-W, 0, W]) if (x + d > FRAME.x - 500 && x + d < FRAME.x + W + 500) paint(x + d, sheet);
};
/** Relief qui se raccorde d'un bord à l'autre. */
const wave = (x: number, n: number, p = 0): number => Math.sin(((x - FRAME.x) / W) * Math.PI * 2 * n + p);
const NONE = { shadow: 0, rim: "" } as const;

// --- Le Train : midi, buttes ocre, poteaux qui filent ------------------------------------------------------

export function train(l: Look, sheet: NewSheet, out: Layer[]): void {
  const sun = sheet(0.12, { x: 760, y: -300, w: 980, h: 980 });
  sun.glow(1250, 190, 480, "#fff3cf", 0.8).cut("#fffbe8", (g) => oval(g, 1250, 190, 62, 62), NONE);
  sun.finish(0.06, out);
  const far = sheet(0.36, { y: 130 });
  for (let k = 0; k < 7; k++)
    tiled(far, FRAME.x + k * 430 + hash(k) * 120, (x, s) => {
      // Une butte : sommet plat, éboulis, strates.
      const w = 230 + hash(k + 4) * 170;
      const y = 330 + hash(k + 8) * 150;
      s.cut(k % 2 ? l.far : "#c98a5c", poly(x - 70, 760, x - 18, y + 90, x, y + 74, x + 6, y, x + w, y + 8, x + w + 10, y + 82, x + w + 34, y + 100, x + w + 96, 760), { shadow: 8 });
      for (let q = 0; q < 3; q++) s.cut("rgba(150, 82, 52, 0.28)", poly(x + 2, y + 30 + q * 26, x + w + 6, y + 36 + q * 26, x + w + 8, y + 43 + q * 26, x + 1, y + 38 + q * 26), NONE);
    });
  far.cut("#e2b27c", skyline((x) => 640 + wave(x, 3) * 16 + wave(x, 7, 1) * 8), { shadow: 6, rim: "" });
  far.finish(0.22, out, 0.7);

  const mid = sheet(0.5, { y: 380 });
  mid.cut(l.mid, skyline((x) => 748 + wave(x, 4, 2) * 20 + wave(x, 9) * 7), { rim: "" });
  for (let k = 0; k < 6; k++)
    tiled(mid, FRAME.x + 60 + k * 500, (x, s) => {
      s.cut("#6e4a3a", (g) => g.rect(x, 440, 13, 380), { shadow: 4 }).cut("#6e4a3a", (g) => g.rect(x - 42, 466, 97, 9), { shadow: 3 });
      for (const [a, sag] of [[-36, 40], [48, 46]] as const) s.line("rgba(80, 48, 40, 0.75)", 3, (g) => (g.moveTo(x + a, 462), g.quadraticCurveTo(x + a + 250, 462 + sag, x + a + 500, 462)));
    });
  for (let k = 0; k < 8; k++)
    tiled(mid, FRAME.x + 190 + k * 371 + hash(k + 40) * 90, (x, s) => {
      // Cactus et rochers, à l'ombre courte de midi.
      const y = 770 + hash(k + 6) * 30;
      if (k % 3 === 0) return void s.cut("#a8674a", poly(x - 46, y + 14, x - 30, y - 22, x + 8, y - 36, x + 44, y - 12, x + 56, y + 14));
      const h = 84 + hash(k) * 46;
      s.cut("#8b8453", (g) => {
        g.roundRect(x - 11, y - h, 22, h + 16, 11);
        g.roundRect(x - 40, y - h * 0.72, 15, h * 0.34, 7);
        g.roundRect(x - 38, y - h * 0.46, 30, 14, 7);
        g.roundRect(x + 24, y - h * 0.86, 15, h * 0.42, 7);
        g.roundRect(x + 6, y - h * 0.54, 32, 14, 7);
      }, { shadow: 5 });
    });
  mid.finish(0.5, out, 3.1);
}

function trainStage(s: Sheet, a: ArenaDef): void {
  const g = s.g;
  s.cut("#8d6a4f", (c) => c.rect(FRAME.x, 850, FRAME.w, 400), { shadow: 6 });
  s.cut("#6d4e3d", (c) => c.rect(FRAME.x, 852, FRAME.w, 9), NONE);
  const wheels = (x: number, w: number) => {
    s.cut("#3a2a30", (c) => c.rect(x + 12, 772, w - 24, 34), { shadow: 4 });
    for (const cx of [x + 52, x + 116, x + w - 116, x + w - 52]) {
      s.cut("#33262c", (c) => oval(c, cx, 822, 29, 29), { shadow: 6 });
      s.cut("#b98a4a", (c) => (oval(c, cx, 822, 18, 18), oval(c, cx, 822, 7, 7)), { shadow: 0 });
    }
  };
  for (const r of [a.solids[0]!, a.solids[1]!]) {
    wheels(r.x, r.w);
    // Voiture : tôle rouge, bandeau crème, fenêtres où passe le ciel.
    s.cut("#a83c30", (c) => c.roundRect(r.x, r.y + 6, r.w, 218, [10, 10, 4, 4]), { shadow: 12 });
    s.cut("#efd9ae", (c) => c.rect(r.x, r.y + 122, r.w, 13), NONE);
    s.cut("#7f2b27", (c) => c.rect(r.x, r.y + 196, r.w, 28), NONE);
    for (let k = 0; k < 5; k++) {
      const x = r.x + 22 + k * ((r.w - 44) / 5);
      s.cut("#efd9ae", (c) => c.roundRect(x, r.y + 38, 54, 70, 7), { shadow: 3 });
      s.cut("#4f7296", (c) => c.roundRect(x + 6, r.y + 44, 42, 58, 4), { shadow: 0 });
      s.cut("rgba(255,255,255,0.35)", poly(x + 12, r.y + 98, x + 30, r.y + 46, x + 40, r.y + 46, x + 22, r.y + 98), NONE);
    }
    s.cut("#d9b98a", (c) => c.roundRect(r.x - 9, r.y, r.w + 18, 22, 9), { shadow: 9 });
    s.cut("#fbeccb", (c) => c.rect(r.x - 4, r.y, r.w + 8, 4), NONE);
    for (let k = 0; k < 3; k++) s.cut("#8a6a55", (c) => c.roundRect(r.x + 60 + k * 112, r.y + 8, 26, 9, 3), NONE);
  }
  const flat = a.solids[2]!;
  wheels(flat.x, flat.w);
  s.cut("#7d4f34", (c) => c.rect(flat.x, flat.y + 8, flat.w, 118), { shadow: 10 });
  for (let k = 0; k < 9; k++) s.cut(k % 2 ? "#8d5a3a" : "#744831", (c) => c.rect(flat.x + 4 + k * 35, flat.y + 18, 32, 104), { shadow: 0 });
  s.cut("#c08a55", (c) => c.rect(flat.x - 6, flat.y, flat.w + 12, 15), { shadow: 7 });
  s.cut("#f0d2a0", (c) => c.rect(flat.x - 6, flat.y, flat.w + 12, 3), NONE);
  // Attelages, et ce qui porte les plateformes hautes.
  for (const x of [560, 960]) s.cut("#3a2a30", (c) => c.rect(x, 792, 80, 14), { shadow: 3 });
  const [tarp, left, right] = a.solids.filter((x) => x.thin) as [Solid, Solid, Solid];
  for (const x of [tarp.x + 10, tarp.x + tarp.w - 18]) s.cut("#5d4336", (c) => c.rect(x, tarp.y + 6, 8, flat.y - tarp.y - 4), { shadow: 4 });
  s.cut("#e8d3a4", (c) => c.roundRect(tarp.x, tarp.y, tarp.w, 14, 5), { shadow: 10 });
  s.cut("#c9573e", (c) => { for (let k = 0; k < 11; k++) if (k % 2) c.rect(tarp.x + k * 20, tarp.y + 6, 20, 14); }, { shadow: 2, rim: "" });
  for (const r of [left, right]) {
    for (const x of [r.x + 12, r.x + r.w - 20]) s.cut("#5d4336", (c) => c.rect(x, r.y + 6, 8, 560 - r.y - 4), { shadow: 4 });
    // Valises sanglées sous la galerie.
    s.cut("#9a5a3a", (c) => c.roundRect(r.x + 34, 520, 62, 38, 5), { shadow: 5 }).cut("#c99a52", (c) => c.roundRect(r.x + 102, 508, 48, 50, 5), { shadow: 5 });
    s.cut("#b27a4a", (c) => c.roundRect(r.x, r.y, r.w, 14, 4), { shadow: 10 }).cut("#f0d2a0", (c) => c.rect(r.x, r.y, r.w, 3), NONE);
  }
  g.globalAlpha = 1;
}

// --- Les Pistes : matin froid, sommets bleus, un chalet allumé --------------------------------------------------

export function pistes(l: Look, sheet: NewSheet, out: Layer[]): void {
  const far = sheet(0.38, { y: 0 });
  for (let k = 0; k < 8; k++) {
    const x = -620 + k * 400 + hash(k + 3) * 130;
    const y = 130 + hash(k + 1) * 170;
    const w = 300 + hash(k + 7) * 120;
    far.cut(k % 2 ? l.far : "#8ea6c4", poly(x - w, 860, x - w * 0.36, y + 170, x, y, x + w * 0.42, y + 190, x + w, 860), { shadow: 10 });
    // Neige au sommet, et la face à l'ombre.
    far.cut("#f3f7fb", poly(x - w * 0.27, y + 128, x, y, x + w * 0.3, y + 136, x + w * 0.14, y + 112, x + w * 0.03, y + 168, x - w * 0.11, y + 116), { shadow: 0 });
    far.cut("rgba(70, 92, 130, 0.22)", poly(x, y, x + w * 0.42, y + 190, x + w, 860, x + w * 0.2, 860), NONE);
  }
  far.finish(0.2, out);
  const mid = sheet(0.52, { y: 300 });
  mid.cut("#dfe9f3", skyline((x) => 660 + Math.sin(x * 0.0042) * 46 + Math.sin(x * 0.011) * 14), { rim: "rgba(255,255,255,0.8)" });
  for (let k = 0; k < 26; k++) {
    const x = -680 + k * 118 + hash(k) * 60;
    if (x > 960 && x < 1330) continue;
    const y = 690 + Math.sin(x * 0.0042) * 46 + hash(k + 5) * 60;
    const h = 120 + hash(k + 9) * 90;
    for (let q = 0; q < 3; q++) {
      const top = y - h + q * h * 0.25;
      const r = h * (0.17 + q * 0.09);
      mid.cut(k % 2 ? l.mid : "#5a7187", poly(x - r, top + h * 0.42, x, top, x + r, top + h * 0.42), { shadow: 4 });
      mid.cut("rgba(247, 251, 255, 0.92)", poly(x - r * 0.42, top + h * 0.18, x, top, x + r * 0.4, top + h * 0.17, x + r * 0.1, top + h * 0.13), NONE);
    }
  }
  // Le chalet : la seule chaleur du tableau.
  mid.cut("#6b4634", (g) => g.rect(1030, 560, 220, 150)).cut("#8a5c40", (g) => { for (let k = 0; k < 6; k++) g.rect(1030, 566 + k * 24, 220, 14); }, { shadow: 0, rim: "" });
  mid.cut("#55382c", poly(990, 574, 1140, 470, 1290, 574, 1270, 588, 1140, 498, 1010, 588)).cut("#f7fbff", poly(984, 566, 1140, 452, 1296, 566, 1282, 574, 1140, 474, 998, 574), { shadow: 5 });
  for (const x of [1060, 1122, 1184]) mid.cut("#ffcf7a", (g) => g.roundRect(x, 612, 36, 42, 3), { shadow: 3 }).glow(x + 18, 632, 74, "#ffb050", 0.4);
  for (let k = 0; k < 4; k++) mid.cut(`rgba(236, 242, 248, ${0.6 - k * 0.12})`, (g) => oval(g, 1216 + k * 16 + Math.sin(k) * 9, 446 - k * 36, 17 + k * 8, 13 + k * 6), NONE);
  mid.finish(0.5, out);
}

/** Bloc de neige : dessus arrondi qui déborde, flanc de glace, glaçons. */
function snow(s: Sheet, r: Solid, deep: number): void {
  const shade = s.g.createLinearGradient(0, r.y, 0, r.y + r.h + deep);
  shade.addColorStop(0, "#cfe0f0");
  shade.addColorStop(0.35, "#9db9d6");
  shade.addColorStop(1, "#5a7296");
  s.cut(shade, (c) => {
    c.moveTo(r.x + 4, r.y + 8);
    c.lineTo(r.x + r.w - 4, r.y + 8);
    c.lineTo(r.x + r.w - 22, r.y + r.h + deep * 0.6);
    c.lineTo(r.x + r.w * 0.62, r.y + r.h + deep);
    c.lineTo(r.x + r.w * 0.3, r.y + r.h + deep * 0.8);
    c.lineTo(r.x + 20, r.y + r.h + deep * 0.5);
    c.closePath();
  }, { shadow: 14, rim: "rgba(255,255,255,0.4)" });
  for (let k = 0; k < r.w / 70; k++) {
    const x = r.x + 26 + k * 70 + hash(k + r.x) * 24;
    s.cut("rgba(255,255,255,0.28)", poly(x, r.y + 26, x + 22, r.y + 26, x + 6, r.y + r.h + 30, x - 4, r.y + r.h + 20), NONE);
  }
  s.cut("#fbfdff", (c) => {
    c.moveTo(r.x - 7, r.y + 9);
    c.quadraticCurveTo(r.x - 8, r.y, r.x + 4, r.y);
    c.lineTo(r.x + r.w - 4, r.y);
    c.quadraticCurveTo(r.x + r.w + 8, r.y, r.x + r.w + 7, r.y + 9);
    for (let x = r.x + r.w; x > r.x; x -= 38) c.quadraticCurveTo(x - 9, r.y + 24 + hash(x) * 12, x - 38, r.y + 13);
    c.closePath();
  }, { shadow: 6, rim: "rgba(190, 212, 236, 0.7)" });
  for (let k = 0; k < r.w / 58; k++) s.cut("#dcebf8", poly(r.x + 20 + k * 58, r.y + 18, r.x + 32 + k * 58, r.y + 18, r.x + 27 + k * 58, r.y + 34 + hash(k * 3 + r.x) * 22), { shadow: 3 });
}

function pistesStage(s: Sheet, a: ArenaDef): void {
  for (const r of a.solids.filter((x) => !x.thin)) snow(s, r, 170);
  const gate = a.solids.find((x) => x.thin)!;
  // Portique de départ : deux poteaux, une banderole.
  for (const x of [gate.x + 14, gate.x + gate.w - 26]) s.cut("#7a4f38", (c) => c.rect(x, gate.y + 6, 12, 720 - gate.y), { shadow: 5 });
  s.cut("#c8503a", (c) => c.rect(gate.x + 26, gate.y + 22, gate.w - 52, 44), { shadow: 5 });
  for (let k = 0; k < 14; k++) if (k % 2) s.cut("#f7f3ea", (c) => c.rect(gate.x + 26 + k * 12, gate.y + 22 + (k % 4 === 1 ? 0 : 11), 12, 11), NONE);
  s.cut("#9c6a48", (c) => c.roundRect(gate.x, gate.y, gate.w, 14, 4), { shadow: 9 });
  s.cut("#fbfdff", (c) => { c.roundRect(gate.x - 3, gate.y, gate.w + 6, 6, 3); for (let k = 0; k < 5; k++) oval(c, gate.x + 20 + k * 45, gate.y + 5, 17, 5); }, { shadow: 0, rim: "" });
}

// --- Le Chantier : ciel de pluie, béton mouillé, machines jaunes --------------------------------------------------------

export function chantier(l: Look, sheet: NewSheet, out: Layer[]): void {
  const far = sheet(0.38, { y: 40 });
  for (let k = 0; k < 13; k++) {
    // Immeubles gris, à demi mangés par la pluie.
    const x = -680 + k * 240 + hash(k) * 60;
    const w = 150 + hash(k + 2) * 90;
    const y = 300 + hash(k + 6) * 230;
    far.cut(k % 2 ? l.far : "#858c92", (g) => g.rect(x, y, w, 900), { shadow: 8 });
    for (let q = 0; q < 22; q++) if (hash(k * 31 + q) > 0.55) far.cut(hash(k + q * 7) > 0.8 ? "#d9c08a" : "rgba(90, 98, 108, 0.7)", (g) => g.rect(x + 16 + (q % 4) * ((w - 24) / 4), y + 26 + Math.floor(q / 4) * 46, 17, 24), NONE);
  }
  far.finish(0.2, out);
  const mid = sheet(0.55, { y: -200 });
  // Carcasse de béton, étage par étage, et ses fers à l'air.
  for (const [x, w, floors, y0] of [[-300, 420, 5, 330], [1330, 470, 4, 420]] as const) {
    for (let f = 0; f < floors; f++) {
      const y = y0 + f * 118;
      for (let q = 0; q < 5; q++) mid.cut("#5f666e", (g) => g.rect(x + 14 + q * ((w - 46) / 4), y, 20, 118), { shadow: 3 });
      mid.cut(l.mid, (g) => g.rect(x, y, w, 17), { shadow: 6 });
    }
    for (let q = 0; q < 9; q++) mid.line("#8a5a48", 3, (g) => (g.moveTo(x + 20 + q * (w / 9), y0), g.lineTo(x + 20 + q * (w / 9) + (q % 3) * 3, y0 - 34 - hash(q) * 16)));
  }
  // La grue, dont le câble porte la poutrelle.
  const crane = "#d9a02c";
  mid.cut(crane, (g) => (g.rect(1216, -120, 13, 1100), g.rect(1270, -120, 13, 1100)), { shadow: 6 });
  for (let k = 0; k < 17; k++) mid.line(crane, 6, (g) => (g.moveTo(1222, -110 + k * 62), g.lineTo(1276, -48 + k * 62), g.moveTo(1276, -110 + k * 62), g.lineTo(1222, -48 + k * 62)));
  mid.finish(0.55, out);
}

function chantierStage(s: Sheet, a: ArenaDef): void {
  const [slab, left, right, plank] = a.solids as [Solid, Solid, Solid, Solid];
  const concrete = s.g.createLinearGradient(0, slab.y, 0, slab.y + 330);
  concrete.addColorStop(0, "#a7a39c");
  concrete.addColorStop(1, "#4b4d55");
  for (let k = 0; k < 5; k++) s.cut("#5c5f66", (c) => c.rect(slab.x + 40 + k * 146, slab.y + 60, 34, 300), { shadow: 5 });
  s.cut(concrete, (c) => c.rect(slab.x, slab.y, slab.w, 74), { shadow: 14 });
  // Fers qui dépassent, joints de coffrage, flaques.
  for (const [x, d] of [[slab.x, -1], [slab.x + slab.w, 1]] as const) for (let k = 0; k < 4; k++) s.line("#8f5a44", 5, (g) => (g.moveTo(x, slab.y + 20 + k * 14), g.lineTo(x + d * (16 + (k % 2) * 9), slab.y + 20 + k * 14)));
  for (let k = 1; k < 6; k++) s.line("rgba(70, 68, 70, 0.5)", 2.5, (g) => (g.moveTo(slab.x + k * 113, slab.y + 12), g.lineTo(slab.x + k * 113, slab.y + 72)));
  s.cut("#d6d3cb", (c) => c.rect(slab.x, slab.y, slab.w, 7), NONE);
  for (const [x, w] of [[540, 96], [760, 130], [990, 84]] as const) s.cut("#7f93a8", (c) => c.ellipse(x + w / 2, slab.y + 5, w / 2, 5, 0, 0, Math.PI * 2), { shadow: 0, rim: "rgba(235,244,250,0.8)" });
  for (const [r, color, dark] of [[left, "#b5533a", "#8f3f2e"], [right, "#4f6f92", "#3d5876"]] as const) {
    // Conteneurs posés sur un échafaudage.
    for (const x of [r.x + 10, r.x + r.w / 2 - 5, r.x + r.w - 20]) s.cut("#8d9298", (c) => c.rect(x, r.y + r.h - 6, 10, 400), { shadow: 4 });
    for (let k = 0; k < 3; k++) s.line("#8d9298", 6, (g) => (g.moveTo(r.x + 15, r.y + 90 + k * 110), g.lineTo(r.x + r.w - 15, r.y + 190 + k * 110)));
    s.cut(color, (c) => c.roundRect(r.x, r.y, r.w, r.h + 26, 4), { shadow: 13 });
    for (let k = 0; k < 9; k++) s.cut(dark, (c) => c.rect(r.x + 12 + k * ((r.w - 20) / 9), r.y + 16, 9, r.h), NONE);
    s.cut("rgba(255,255,255,0.4)", (c) => c.rect(r.x, r.y, r.w, 5), NONE);
  }
  for (const x of [plank.x + 12, plank.x + plank.w - 20]) s.cut("#8d9298", (c) => c.rect(x, plank.y - 46, 8, slab.y - plank.y + 46), { shadow: 4 });
  s.line("#8d9298", 6, (g) => (g.moveTo(plank.x + 16, slab.y - 8), g.lineTo(plank.x + plank.w - 16, plank.y + 20)));
  s.cut("#b98a52", (c) => c.rect(plank.x, plank.y, plank.w, 14), { shadow: 8 }).cut("#e0c08a", (c) => c.rect(plank.x, plank.y, plank.w, 4), NONE);
}

// --- L'Hôtel : boiseries, papier peint, lampes ---------------------------------------------------------------------------------

export function hotel(l: Look, sheet: NewSheet, out: Layer[]): void {
  const wall = sheet(0.5);
  wall.cut(l.far, (g) => g.rect(FRAME.x, FRAME.y, FRAME.w, FRAME.h), NONE);
  // Papier peint : bandes et médaillons ton sur ton.
  for (let k = 0; k < 26; k++) wall.cut("rgba(60, 14, 24, 0.30)", (g) => g.rect(FRAME.x + k * 118, FRAME.y, 58, 1160), NONE);
  for (let row = 0; row < 9; row++)
    for (let k = 0; k < 26; k++) {
      const x = FRAME.x + 88 + k * 118;
      const y = -420 + row * 124 + (k % 2) * 62;
      wall.cut("rgba(214, 150, 96, 0.20)", (g) => (oval(g, x, y, 11, 19), oval(g, x - 17, y + 7, 6, 11), oval(g, x + 17, y + 7, 6, 11), oval(g, x, y + 27, 5, 7)), NONE);
    }
  // Lambris, corniche, et le sol qu'on devine au fond.
  wall.cut(l.mid, (g) => g.rect(FRAME.x, 560, FRAME.w, 900), { shadow: 14 });
  for (let k = 0; k < 20; k++) wall.cut("#6e3f2a", (g) => g.roundRect(FRAME.x + 24 + k * 154, 596, 118, 150, 5), { shadow: 4 });
  wall.cut("#8a5536", (g) => g.rect(FRAME.x, 552, FRAME.w, 16), { shadow: 6 });
  // Tableaux : une colline, un bateau, un ancêtre bâton très digne.
  for (const [x, y, w, h, k] of [[330, 170, 190, 140, 0], [1090, 150, 170, 210, 2], [-160, 220, 180, 130, 1], [1690, 200, 190, 140, 0]] as const) {
    wall.cut("#c9973f", (g) => g.roundRect(x - 13, y - 13, w + 26, h + 26, 5), { shadow: 12 }).cut(k === 2 ? "#54363a" : "#d8c49a", (g) => g.rect(x, y, w, h), { shadow: 0 });
    if (k === 2) {
      wall.line("#e9d9bc", 9, (g) => (g.moveTo(x + 85, y + 100), g.lineTo(x + 85, y + 172), g.moveTo(x + 52, y + 150), g.lineTo(x + 85, y + 118), g.lineTo(x + 118, y + 150)));
      wall.cut("#e9d9bc", (g) => oval(g, x + 85, y + 74, 25, 25), NONE).cut("#2c1d22", (g) => (g.rect(x + 62, y + 24, 46, 30), g.rect(x + 50, y + 51, 70, 7)), NONE);
    } else if (k === 1) wall.cut("#6f8aa0", (g) => g.rect(x, y + 80, w, 50), NONE).cut("#a8483a", poly(x + 60, y + 88, x + 130, y + 88, x + 116, y + 104, x + 72, y + 104), NONE).cut("#f3ead6", poly(x + 92, y + 26, x + 92, y + 82, x + 128, y + 82), NONE);
    else wall.cut("#b98a5a", poly(x, y + 140, x, y + 84, x + 70, y + 46, x + 120, y + 90, x + 190, y + 66, x + 190, y + 140), NONE).cut("#e8b04a", (g) => oval(g, x + 140, y + 38, 15, 15), NONE);
  }
  // Appliques : chacune fait son rond de lumière.
  for (const x of [-20, 226, 640, 960, 1374, 1600]) {
    wall.glow(x, 396, 200, "#ffa850", 0.30);
    wall.cut("#b8842e", (g) => (g.rect(x - 4, 420, 8, 40), oval(g, x, 462, 12, 8)), { shadow: 5 }).cut("#ffe6b0", poly(x - 24, 424, x - 14, 380, x + 14, 380, x + 24, 424), { shadow: 6 });
  }
  wall.finish(0.72, out);
}

function hotelStage(s: Sheet, a: ArenaDef): void {
  const floors = a.solids.slice(0, 3) as Solid[];
  for (const r of floors) {
    // Parquet, tapis rouge bordé d'or, et l'étage du dessous dans l'ombre.
    const under = s.g.createLinearGradient(0, r.y, 0, r.y + 330);
    under.addColorStop(0, "#8a5434");
    under.addColorStop(1, "#2a1620");
    s.cut(under, (c) => c.rect(r.x, r.y, r.w, 330), { shadow: 14 });
    for (let k = 0; k < r.w / 58; k++) s.line("rgba(60, 28, 24, 0.45)", 2.5, (g) => (g.moveTo(r.x + k * 58, r.y + 30), g.lineTo(r.x + k * 58, r.y + 72)));
    s.cut("#a03034", (c) => c.rect(r.x, r.y, r.w, 15), NONE).cut("#e0b254", (c) => c.rect(r.x, r.y + 15, r.w, 4), NONE).cut("#cf5a52", (c) => c.rect(r.x, r.y, r.w, 3), NONE);
    s.cut("#6a3a28", (c) => c.rect(r.x, r.y + 70, r.w, 13), { shadow: 4 });
  }
  // Entre les planchers, la cage d'escalier : du noir, qu'on ne prend pas pour une boiserie.
  for (const x of [490, 970]) {
    const pit = s.g.createLinearGradient(0, 690, 0, 860);
    pit.addColorStop(0, "rgba(16, 7, 14, 0)");
    pit.addColorStop(0.25, "#12070f");
    pit.addColorStop(1, "#0b0409");
    s.cut(pit, (c) => c.rect(x, 690, 140, 380), NONE);
    for (const e of [x, x + 134]) s.cut("#f0c667", (c) => c.rect(e, 720, 6, 50), NONE);
  }
  for (const [side, x] of [[1, 40], [-1, 1500]] as const) {
    // Pilier de marbre au-dessus de la porte ; la porte, elle, laisse voir la lumière d'à côté.
    const marble = s.g.createLinearGradient(x, 0, x + 60, 0);
    marble.addColorStop(0, side > 0 ? "#b08a72" : "#ead2b4");
    marble.addColorStop(1, side > 0 ? "#ead2b4" : "#b08a72");
    s.cut(marble, (c) => c.rect(x, -420, 60, 930), { shadow: 16 });
    s.cut("#c9973f", (c) => (c.rect(x - 7, 486, 74, 24), c.rect(x - 4, 0, 68, 12)), { shadow: 6 });
    const beyond = side > 0 ? x - 150 : x + 60;
    s.cut("#4a2620", (c) => c.rect(beyond, 505, 150, 216), { shadow: 0 }).glow(beyond + 75, 610, 150, "#ffbe6a", 0.75);
    s.cut("rgba(255, 206, 130, 0.45)", (c) => c.rect(x, 510, 60, 211), NONE);
    s.cut("#7a4630", (c) => (c.rect(x - 4, 510, 9, 211), c.rect(x + 55, 510, 9, 211)), { shadow: 5 });
    // Battant ouvert, poignée de laiton.
    s.cut("#93573a", side > 0 ? poly(x - 4, 512, x - 62, 530, x - 62, 735, x - 4, 720) : poly(x + 64, 512, x + 122, 530, x + 122, 735, x + 64, 720), { shadow: 8 });
    s.cut("#e8c066", (c) => oval(c, side > 0 ? x - 50 : x + 110, 630, 6, 6), { shadow: 2 });
  }
  for (const r of a.solids.filter((x) => x.thin)) {
    if (r.y < 500) {
      // Mezzanine : console et balustrade basse, derrière les joueurs.
      for (let k = 0; k < r.w / 23; k++) s.cut("#d8a94c", (c) => c.roundRect(r.x + 6 + k * 23, r.y - 34, 6, 36, 3), { shadow: 2 });
      s.cut("#8a5134", (c) => c.roundRect(r.x, r.y - 41, r.w, 9, 4), { shadow: 4 });
    }
    s.cut("#2b1520", (c) => c.roundRect(r.x - 3, r.y - 3, r.w + 6, 20, 5), { shadow: 10, rim: "" }).cut("#9c5f3c", (c) => c.roundRect(r.x, r.y, r.w, 14, 3), { shadow: 0 }).cut(r.y > 500 ? "#ffd98a" : "#c24a48", (c) => c.rect(r.x, r.y, r.w, 5), NONE).cut("#e0b254", (c) => c.rect(r.x, r.y + 11, r.w, 3), NONE);
  }
}

// --- Les Nuages : lever de soleil, dirigeable, mer de coton ------------------------------------------------------------------------

export function nuages(l: Look, sheet: NewSheet, out: Layer[]): void {
  const far = sheet(0.36, { y: 60 });
  far.glow(420, 560, 720, "#fff0c0", 0.8).cut("#fff6d8", (g) => oval(g, 420, 560, 92, 92), { shadow: 0, rim: "" });
  const bank = (s: Sheet, y: number, color: string, seed: number, r: number) =>
    s.cut(color, (g) => {
      for (let k = 0; k < 24; k++) oval(g, -700 + k * 132 + hash(k + seed) * 60, y + hash(k + seed + 9) * 44, r * (0.8 + hash(k + seed + 3) * 0.7), r * 0.62);
      g.rect(FRAME.x, y + r * 0.2, FRAME.w, 1200);
    }, { shadow: 14, rim: "" });
  bank(far, 690, "#f3b79a", 1, 90);
  bank(far, 770, "#f7cbb0", 2, 104);
  far.finish(0.16, out);
  const mid = sheet(0.5, { y: 120 });
  for (const [x, y, r, c1] of [[90, 330, 46, "#c9573e"], [1500, 260, 62, "#5f7fb0"], [1250, 500, 34, "#e0a040"]] as const) {
    // D'autres ballons, au loin.
    mid.cut(c1, (g) => oval(g, x, y, r, r * 1.12), { shadow: 5 }).cut("rgba(255,240,214,0.75)", (g) => oval(g, x, y, r * 0.36, r * 1.1), NONE);
    mid.cut("#7a4f38", (g) => g.rect(x - r * 0.18, y + r * 1.42, r * 0.36, r * 0.26), { shadow: 2 });
    mid.line("rgba(110, 72, 60, 0.7)", 2, (g) => (g.moveTo(x - r * 0.5, y + r), g.lineTo(x - r * 0.16, y + r * 1.42), g.moveTo(x + r * 0.5, y + r), g.lineTo(x + r * 0.16, y + r * 1.42)));
  }
  bank(mid, 880, l.mid, 5, 118);
  bank(mid, 980, "#fff3e6", 8, 124);
  mid.finish(0.45, out);
  // Le dirigeable qui porte le pont : à la même profondeur que la scène.
  const ship = sheet(0.4, { x: 60, y: -520, w: 1480, h: 520 });
  ship.cut("#e9d3a6", (g) => oval(g, 800, -250, 690, 205), { shadow: 14 });
  for (let k = -3; k <= 3; k++) ship.cut(k % 2 ? "#c9573e" : "rgba(255, 246, 224, 0.55)", (g) => g.ellipse(800, -250 + k * 6, 690 * Math.cos(k * 0.2), Math.max(8, 26 - Math.abs(k) * 4), 0, 0, Math.PI * 2), NONE);
  ship.cut("rgba(120, 60, 60, 0.22)", (g) => { g.ellipse(800, -250, 690, 205, 0, 0.12, Math.PI - 0.12); g.ellipse(800, -300, 640, 170, 0, Math.PI - 0.2, 0.2, true); }, NONE);
  ship.finish(1, out);
}

function nuagesStage(s: Sheet, a: ArenaDef): void {
  const r = a.solids[0]!;
  for (const x of [r.x + 24, r.x + 190, r.x + r.w - 190, r.x + r.w - 24]) s.line("#8a6450", 4, (g) => (g.moveTo(x, r.y), g.lineTo(800 + (x - 800) * 1.45, -90)));
  // Coque de bois, comme une barque.
  s.cut("#8a5a3c", (c) => {
    c.moveTo(r.x - 8, r.y + 6);
    c.lineTo(r.x + r.w + 8, r.y + 6);
    c.quadraticCurveTo(r.x + r.w - 30, r.y + 120, r.x + r.w - 130, r.y + 138);
    c.lineTo(r.x + 130, r.y + 138);
    c.quadraticCurveTo(r.x + 30, r.y + 120, r.x - 8, r.y + 6);
    c.closePath();
  }, { shadow: 16 });
  for (let k = 0; k < 4; k++) s.line("rgba(74, 40, 34, 0.5)", 3, (g) => (g.moveTo(r.x + 8 + k * 14, r.y + 34 + k * 25), g.lineTo(r.x + r.w - 8 - k * 14, r.y + 34 + k * 25)));
  for (let k = 0; k < 5; k++) s.cut("#e8c066", (c) => oval(c, r.x + 100 + k * 100, r.y + 72, 17, 17), { shadow: 4 }).cut("#6f93b8", (c) => oval(c, r.x + 100 + k * 100, r.y + 72, 11, 11), { shadow: 0 });
  s.cut("#c08a55", (c) => c.roundRect(r.x - 12, r.y, r.w + 24, 16, 5), { shadow: 8 }).cut("#f4d9a8", (c) => c.rect(r.x - 10, r.y, r.w + 20, 4), NONE);
}

export const STAGES: Record<string, (s: Sheet, a: ArenaDef) => void> = { train: trainStage, pistes: pistesStage, chantier: chantierStage, hotel: hotelStage, nuages: nuagesStage };

/** Premier plan, hors de la zone de jeu : chaque lieu a le sien. */
export const FRONTS: Record<string, (sheet: NewSheet, out: Layer[]) => void> = {
  train: () => {},
  pistes: (sheet, out) => {
    // Branches chargées de neige, sur les bords.
    for (const side of [-1, 1]) {
      const s = sheet(0.5, side < 0 ? { x: -700, y: -200, w: 520, h: 1100 } : { x: 1780, y: -200, w: 520, h: 1100 });
      const edge = side < 0 ? -640 : ARENA_W + 640;
      for (let k = 0; k < 6; k++) {
        const y = -120 + k * 170;
        const reach = 250 + hash(k + side) * 130;
        s.cut("#3f5468", poly(edge, y, edge - side * reach, y + 104, edge - side * reach * 0.7, y + 112, edge, y + 190), { shadow: 14 });
        s.cut("#eef5fb", poly(edge, y - 10, edge - side * reach * 0.98, y + 98, edge - side * reach * 0.6, y + 72, edge, y + 34), { shadow: 4 });
      }
      s.finish(1.14, out);
    }
  },
  chantier: (sheet, out) => {
    for (const side of [-1, 1]) {
      const s = sheet(0.5, side < 0 ? { x: -700, w: 420, y: -520, h: 1900 } : { x: 1880, w: 420, y: -520, h: 1900 });
      const x = side < 0 ? -420 : ARENA_W + 390;
      s.cut("#4f555d", (g) => (g.rect(x, -520, 26, 1900), g.rect(x - side * -150, -520, 26, 1900)), { shadow: 16 });
      for (let k = 0; k < 7; k++) s.line("#4f555d", 13, (g) => (g.moveTo(x + 12, -480 + k * 260), g.lineTo(x + 12 + side * 150, -260 + k * 260)));
      s.finish(1.14, out);
    }
  },
  hotel: (sheet, out) => {
    for (const side of [-1, 1]) {
      const s = sheet(0.5, side < 0 ? { x: -700, w: 460 } : { x: 1840, w: 460 });
      const edge = side < 0 ? -360 : ARENA_W + 360;
      for (let k = 0; k < 4; k++) {
        const x = edge + side * (k * 78);
        s.cut(k % 2 ? "#6e2026" : "#84282c", (g) => {
          g.moveTo(x - side * 20, FRAME.y);
          g.bezierCurveTo(x - side * 46, 100, x + side * 26, 420, x - side * 8, BOTTOM);
          g.lineTo(x + side * 120, BOTTOM);
          g.lineTo(x + side * 120, FRAME.y);
          g.closePath();
        }, { shadow: 22 });
      }
      s.finish(1.12, out);
    }
  },
  nuages: (sheet, out) => {
    const s = sheet(0.42, { y: 960 });
    s.cut("#fffaf2", (g) => {
      for (let k = 0; k < 19; k++) oval(g, -680 + k * 168 + hash(k + 3) * 60, 1075 + hash(k) * 40, 120 + hash(k + 8) * 60, 66);
      g.rect(FRAME.x, 1110, FRAME.w, 400);
    }, { shadow: 20, rim: "" });
    s.finish(1.12, out);
  },
};

