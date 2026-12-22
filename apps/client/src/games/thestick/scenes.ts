import { BOTTOM, FRAME, hash, oval, poly, skyline, type G, type Layer, type Look, type NewSheet } from "./sheet.js";

/* Les six premiers lieux : deux plans de fond chacun, volontairement sourds pour laisser passer les bonshommes. */

// --- Les Toits : une ville de tôle au-dessus du port, linge aux fenêtres, lune en lampion ----------

export function toits(l: Look, sheet: NewSheet, out: Layer[]): void {
  const far = sheet(0.4, { y: -60 });
  far.cut("#f0cf9a", (g) => g.arc(1180, 120, 120, 0, Math.PI * 2), { shadow: 40, rim: "rgba(255,250,235,0.7)" });
  far.cut("rgba(214, 150, 110, 0.55)", (g) => {
    oval(g, 1150, 92, 26, 20);
    g.closePath();
    oval(g, 1216, 160, 18, 13);
  }, { shadow: 0 });
  for (let k = 0; k < 17; k++) {
    const x = -640 + k * 190 + hash(k) * 60;
    const w = 150 + hash(k + 9) * 90;
    const y = 430 + hash(k + 3) * 170;
    far.cut(l.far, poly(x, BOTTOM, x, y, x + w * (0.3 + hash(k + 5) * 0.4), y - 60 - hash(k) * 50, x + w, y, x + w, BOTTOM));
  }
  far.finish(0.28, out);

  const mid = sheet(0.55, { y: 430 });
  for (let k = 0; k < 12; k++) {
    const x = -700 + k * 262 + hash(k + 31) * 70;
    const w = 210 + hash(k + 17) * 60;
    const y = 610 + hash(k + 23) * 130;
    // Toit de tôle à un pan, cheminée ou réservoir, fenêtres allumées.
    if (k % 3 === 0) {
      mid.cut(l.mid, (g) => g.roundRect(x + 38, y - 112, 82, 82, 12));
      mid.cut(l.mid, poly(x + 48, y, x + 56, y - 34, x + 104, y - 34, x + 112, y), { shadow: 4 });
    } else mid.cut(l.mid, poly(x + 40, y, x + 40, y - 84, x + 74, y - 84, x + 74, y), { shadow: 6 });
    mid.cut(l.mid, poly(x, BOTTOM, x, y + 20, x - 14, y + 20, x + w * 0.5, y - 36, x + w + 14, y + 20, x + w, y + 20, x + w, BOTTOM));
    for (let q = 0; q < 6; q++) if (hash(k * 7 + q) > 0.42) mid.cut(q % 4 ? "#dba25a" : "#b07a64", (g) => g.roundRect(x + 30 + (q % 3) * 58, y + 56 + Math.floor(q / 3) * 74, 32, 42, 3), { shadow: 2, rim: "rgba(255,240,200,0.5)" });
  }
  // Fils à linge entre les toits.
  for (const [x0, y0, x1, y1] of [[-120, 640, 330, 590], [1260, 580, 1730, 650]] as const) {
    mid.g.strokeStyle = l.string;
    mid.g.lineWidth = 3;
    mid.g.beginPath();
    mid.g.moveTo(x0, y0);
    mid.g.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + 60, x1, y1);
    mid.g.stroke();
    ["#c9a0a8", "#e3b06a", "#8f7bb0", "#d8c3b0"].forEach((c, k) => {
      const t = 0.18 + k * 0.2;
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t + 60 * 2 * t * (1 - t);
      mid.cut(c, k % 2 ? (g) => g.roundRect(x, y, 44, 56, 4) : poly(x, y, x + 58, y, x + 70, y + 24, x + 52, y + 28, x + 52, y + 62, x + 8, y + 62, x + 8, y + 28, x - 10, y + 24), { shadow: 5 });
    });
  }
  mid.finish(0.55, out);
}

// --- L'Usine : engrenages, cheminées, convoyeur ------------------------------------------------------

const gear = (cx: number, cy: number, r: number, teeth: number) => (g: G) => {
  for (let k = 0; k < teeth * 4; k++) {
    const a = (k / (teeth * 4)) * Math.PI * 2;
    const q = k % 4 < 2 ? r : r * 0.84;
    g.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q);
  }
  g.closePath();
  g.moveTo(cx + r * 0.3, cy);
  g.arc(cx, cy, r * 0.3, 0, Math.PI * 2, true);
};

export function usine(l: Look, sheet: NewSheet, out: Layer[]): void {
  const far = sheet(0.4, { y: 40 });
  for (let k = 0; k < 9; k++) {
    const x = -600 + k * 345;
    const h = 330 + hash(k + 2) * 210;
    far.cut(l.far, poly(x, BOTTOM, x + 14, h, x + 78, h, x + 92, BOTTOM));
    far.cut("rgba(238, 208, 160, 0.30)", (g) => {
      for (let q = 0; q < 4; q++) oval(g, x + 60 + q * 46, h - 34 - q * 42, 44 + q * 12, 30 + q * 7);
    }, { shadow: 0, rim: "rgba(0,0,0,0)" });
  }
  // Toits en dents de scie.
  far.cut(l.far, (g) => {
    g.moveTo(FRAME.x, BOTTOM);
    for (let x = FRAME.x; x < FRAME.x + FRAME.w; x += 180) {
      g.lineTo(x, 660);
      g.lineTo(x, 570);
      g.lineTo(x + 180, 660);
    }
    g.lineTo(FRAME.x + FRAME.w, BOTTOM);
    g.closePath();
  });
  far.finish(0.28, out);
  const mid = sheet(0.55, { y: 90 });
  for (const [x, y, r, t] of [[60, 420, 150, 14], [296, 556, 96, 10], [1420, 360, 176, 16], [1190, 520, 104, 11], [800, 200, 88, 10]] as const) mid.cut(l.mid, gear(x, y, r, t));
  mid.cut(l.mid, skyline((x) => 740 + (Math.floor(x / 210) % 2 ? 0 : 36)));
  for (let k = 0; k < 11; k++) mid.cut(k % 3 ? "#d99b48" : "#a8604f", (g) => g.roundRect(-560 + k * 260, 800, 74, 44, 5), { shadow: 3, rim: "rgba(255,240,200,0.5)" });
  mid.finish(0.55, out);
}

// --- Le Volcan : montagnes empilées, rubans de lave --------------------------------------------------

export function volcan(l: Look, sheet: NewSheet, out: Layer[]): void {
  const far = sheet(0.4);
  const cone = (x: number) => 230 + Math.abs(x - 800) ** 1.13 * 0.32 - (Math.abs(x - 800) < 120 ? (120 - Math.abs(x - 800)) * -0.38 : 0) + Math.sin(x * 0.021) * 13;
  far.cut("rgba(232, 150, 96, 0.55)", (g) => {
    for (let q = 0; q < 5; q++) oval(g, 800 + Math.sin(q * 1.9) * 60, 150 - q * 78, 92 + q * 26, 54 + q * 8);
  }, { shadow: 20, rim: "rgba(255,220,170,0.4)" });
  far.cut(l.far, skyline(cone, 10));
  for (const [s, w] of [[-1, 34], [0.35, 24], [1, 28]] as const)
    far.cut("#e07a3c", (g) => {
      const at = (t: number) => 800 + s * (60 + t * 330) + Math.sin(t * 9 + s) * 24;
      for (let t = 0; t <= 1.001; t += 0.05) g.lineTo(at(t) - w * (0.4 + t * 0.6), 262 + t * 520);
      for (let t = 1; t >= -0.001; t -= 0.05) g.lineTo(at(t) + w * (0.4 + t * 0.6), 262 + t * 520);
      g.closePath();
    }, { shadow: 6, rim: "rgba(255,226,150,0.6)" });
  far.finish(0.28, out);
  const mid = sheet(0.55, { y: 420 });
  mid.cut(l.mid, skyline((x) => 610 + Math.sin(x * 0.0061 + 1) * 80 + Math.sin(x * 0.019) * 30));
  for (let k = 0; k < 9; k++) {
    const x = -520 + k * 330 + hash(k) * 80;
    const y = 640 + Math.sin(x * 0.0061 + 1) * 80;
    mid.cut(l.near, poly(x - 40, y + 90, x - 14, y - 70 - hash(k + 4) * 70, x + 6, y - 40, x + 24, y - 96 - hash(k + 8) * 40, x + 54, y + 90));
  }
  mid.finish(0.55, out);
}

// --- La Grande Roue : une fête foraine à la tombée de la nuit ------------------------------------------

export function roue(l: Look, sheet: NewSheet, out: Layer[]): void {
  const far = sheet(0.4, { y: 380 });
  for (let k = 0; k < 9; k++) {
    // Chapiteaux rayés, fanion au sommet.
    const x = -620 + k * 330 + hash(k) * 80;
    const w = 210 + hash(k + 5) * 90;
    const y = 520 + hash(k + 2) * 90;
    far.cut(l.far, poly(x, BOTTOM, x, y + 70, x - 18, y + 70, x + w / 2, y - 70, x + w + 18, y + 70, x + w, y + 70, x + w, BOTTOM));
    far.cut("rgba(236, 196, 150, 0.28)", (g) => {
      for (let q = 0; q < 3; q++) {
        g.moveTo(x + w / 2, y - 66);
        g.lineTo(x + w * (0.12 + q * 0.32), y + 70);
        g.lineTo(x + w * (0.26 + q * 0.32), y + 70);
        g.closePath();
      }
    }, { shadow: 0, rim: "rgba(0,0,0,0)" });
    far.cut("#d9824f", poly(x + w / 2, y - 70, x + w / 2, y - 112, x + w / 2 + 34, y - 98, x + w / 2 + 3, y - 86), { shadow: 3 });
  }
  far.finish(0.28, out);
  const mid = sheet(0.55, { y: 270 });
  // Pieds de la roue, guirlandes d'ampoules.
  mid.cut(l.mid, poly(560, BOTTOM, 780, 462, 820, 462, 1040, BOTTOM, 990, BOTTOM, 800, 520, 610, BOTTOM));
  mid.cut(l.mid, skyline((x) => 780 + Math.sin(x * 0.011) * 22));
  for (const [x0, y0, x1, y1] of [[-300, 300, 420, 420], [1180, 420, 1900, 300]] as const) {
    mid.g.strokeStyle = l.string;
    mid.g.lineWidth = 3;
    mid.g.beginPath();
    mid.g.moveTo(x0, y0);
    mid.g.quadraticCurveTo((x0 + x1) / 2, Math.max(y0, y1) + 90, x1, y1);
    mid.g.stroke();
    for (let k = 1; k < 12; k++) {
      const t = k / 12;
      const cy = Math.max(y0, y1) + 90;
      mid.cut(k % 3 ? "#f0cf9a" : "#e0785a", (g) => oval(g, (1 - t) ** 2 * x0 + 2 * t * (1 - t) * ((x0 + x1) / 2) + t * t * x1, (1 - t) ** 2 * y0 + 2 * t * (1 - t) * cy + t * t * y1 + 11, 8, 10), { shadow: 10, rim: "rgba(255,246,214,0.8)" });
    }
  }
  mid.finish(0.55, out);
}

// --- La Cave : briques, tonneaux, bouteilles, une ampoule nue --------------------------------------------

export function cave(l: Look, sheet: NewSheet, out: Layer[]): void {
  const far = sheet(0.4);
  far.cut(l.far, (g) => g.rect(FRAME.x, FRAME.y, FRAME.w, FRAME.h), { shadow: 0 });
  for (let row = 0; row < 26; row++)
    for (let k = 0; k < 19; k++) {
      if (hash(row * 31 + k) > 0.44) continue;
      const x = FRAME.x + k * 160 + (row % 2) * 80;
      far.cut(hash(row + k * 7) > 0.5 ? "#573a3d" : "#452c32", (g) => g.roundRect(x, FRAME.y + row * 72, 148, 60, 5), { shadow: 2, rim: "rgba(255,226,190,0.08)" });
    }
  far.finish(0.28, out);
  const mid = sheet(0.55);
  // Voûte, puis étagère à bouteilles et tonneaux couchés.
  mid.cut(l.mid, (g) => {
    g.rect(FRAME.x, FRAME.y, FRAME.w, FRAME.h);
    for (const cx of [-60, 800, 1660]) {
      g.moveTo(cx + 370, BOTTOM);
      g.lineTo(cx + 370, 330);
      g.arc(cx, 330, 370, 0, Math.PI, true);
      g.lineTo(cx - 370, BOTTOM);
      g.closePath();
    }
  });
  for (const [x, y, r] of [[560, 760, 74], [716, 760, 74], [638, 634, 74], [1040, 770, 64]] as const) {
    mid.cut("#6b4438", (g) => oval(g, x, y, r, r));
    mid.cut("#4a2d30", (g) => oval(g, x, y, r * 0.78, r * 0.78), { shadow: 3 });
    mid.cut("#8a5f48", (g) => oval(g, x, y, r * 0.13, r * 0.13), { shadow: 2 });
  }
  for (let k = 0; k < 9; k++) mid.cut(k % 3 ? "#a8604f" : "#c99a52", (g) => {
    const x = 1010 + k * 26;
    g.roundRect(x, 420, 17, 50, 4);
    g.rect(x + 5, 398, 7, 26);
  }, { shadow: 3 });
  mid.cut(l.near, (g) => g.rect(990, 470, 262, 12), { shadow: 6 });
  mid.cut("#f0cf9a", (g) => oval(g, 800, 118, 16, 21), { shadow: 90, rim: "rgba(255,250,235,0.9)" });
  mid.finish(0.62, out);
}

// --- Le Cirque : la toile rayée vue de l'intérieur, et des gradins pleins -----------------------------------

export function cirque(l: Look, sheet: NewSheet, out: Layer[]): void {
  const far = sheet(0.4);
  for (let k = 0; k < 16; k += 1) {
    const x0 = FRAME.x + (k * FRAME.w) / 16;
    const x1 = FRAME.x + ((k + 1) * FRAME.w) / 16;
    far.cut(k % 2 ? "#8c3f4c" : "#6b2d44", poly(800, -330, x0, 560, x0, BOTTOM, x1, BOTTOM, x1, 560), { shadow: 5, rim: "rgba(255,226,190,0.1)" });
  }
  far.finish(0.28, out);
  const mid = sheet(0.55, { y: 110 });
  for (let row = 0; row < 3; row++) {
    // Le public : des têtes découpées, rang après rang.
    const y = 610 + row * 78;
    for (let k = 0; k < 34; k++) {
      const x = -690 + k * 90 + (row % 2) * 45 + hash(k + row * 40) * 20;
      const r = 20 + hash(k * 3 + row) * 7;
      mid.cut(row === 1 ? l.mid : l.near, (g) => {
        oval(g, x, y - 34 - hash(k + row) * 10, r, r + 2);
        g.roundRect(x - 34, y - 14, 68, 90, 22);
      }, { shadow: 7 });
    }
  }
  for (const x of [180, 1420]) {
    mid.cut("#d9a24a", (g) => {
      for (let q = 0; q < 10; q++) {
        const a = -Math.PI / 2 + (q * Math.PI) / 5;
        const r = q % 2 ? 26 : 60;
        g.lineTo(x + Math.cos(a) * r, 190 + Math.sin(a) * r);
      }
      g.closePath();
    }, { shadow: 10 });
  }
  mid.finish(0.55, out);
}
