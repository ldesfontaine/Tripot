/* Lire une image PNG et y chercher des pixels noirs isolés, chacun au milieu d'un halo clair. Sans aucune dépendance. */
import { inflateSync } from "node:zlib";

/** Les pixels d'un PNG de navigateur : 8 bits, trois ou quatre canaux, non entrelacé. */
export function lirePng(b) {
  const l = b.readUInt32BE(16), h = b.readUInt32BE(20), n = b[25] === 6 ? 4 : 3;
  if (b[24] !== 8 || (b[25] !== 6 && b[25] !== 2) || b[28]) throw new Error("PNG inattendu");
  const morceaux = [];
  for (let i = 8; i < b.length; ) {
    const t = b.readUInt32BE(i);
    if (b.toString("latin1", i + 4, i + 8) === "IDAT") morceaux.push(b.subarray(i + 8, i + 8 + t));
    i += t + 12;
  }
  const brut = inflateSync(Buffer.concat(morceaux)), pas = l * n, px = new Uint8Array(pas * h);
  for (let y = 0; y < h; y++) {
    const filtre = brut[y * (pas + 1)], de = y * (pas + 1) + 1, a = y * pas;
    for (let x = 0; x < pas; x++) {
      const g = x >= n ? px[a + x - n] : 0, d = y ? px[a + x - pas] : 0, c = x >= n && y ? px[a + x - pas - n] : 0;
      let p = 0;
      if (filtre === 1) p = g;
      else if (filtre === 2) p = d;
      else if (filtre === 3) p = (g + d) >> 1;
      else if (filtre === 4) { const q = g + d - c, u = Math.abs(q - g), v = Math.abs(q - d), w = Math.abs(q - c); p = u <= v && u <= w ? g : v <= w ? d : c; }
      px[a + x] = brut[de + x] + p;
    }
  }
  return { l, h, n, px };
}

/**
 * Une tache : un petit trait noir, et tout autour un halo clair, lisse, qui baisse doucement. Trois signes à la fois, car chacun seul se trompe :
 *  - le noir est petit : une tige ou l'intérieur d'une lettre est un grand morceau noir ;
 *  - autour, la clarté baisse en s'éloignant ;
 *  - elle est lisse : d'un point à son voisin, le halo ne saute pas, quand un cristal ou un vitrail, si.
 */
export function fautifs({ l, h, n, px }) {
  const fort = (x, y) => { const i = (y * l + x) * n; return Math.max(px[i], px[i + 1], px[i + 2]); };
  const k = l / 1400; // La largeur du halo suit celle de l'image.
  const [pres, loin] = [Math.round(5 * k), Math.round(22 * k)];
  // D'un point au suivant, le plus grand écart d'un halo : il est plus raide sur une petite image.
  const pas = Math.max(1, Math.round(k)), saut = (20 * pas) / k;
  /** Taille du morceau noir où tombe ce point, arrêtée dès qu'elle est trop grande. */
  const vus = new Map();
  const morceau = (x0, y0) => {
    const pile = [[x0, y0]], pris = new Set([y0 * l + x0]);
    for (let i = 0; i < pile.length; i++) {
      if (vus.has(pile[i][1] * l + pile[i][0])) return vus.get(pile[i][1] * l + pile[i][0]);
      if (pris.size > 160 * k * k) break;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const x = pile[i][0] + a, y = pile[i][1] + b;
        if (x >= 0 && y >= 0 && x < l && y < h && !pris.has(y * l + x) && fort(x, y) <= 24) pris.add(y * l + x), pile.push([x, y]);
      }
    }
    for (const c of pris) vus.set(c, pris.size);
    return pris.size;
  };
  const cases = new Map();
  for (let y = loin; y < h - loin; y++) for (let x = loin; x < l - loin; x++) {
    if (fort(x, y) > 10) continue;
    let [clair, baisse, lisse] = [0, 0, 0];
    for (let a = 0; a < 12; a++) {
      const c = Math.cos(a * 0.5236), s = Math.sin(a * 0.5236);
      const en = (d) => fort(Math.round(x + c * d), Math.round(y + s * d));
      const v = en(pres);
      if (v > 120) clair++;
      if (v > en(loin) + 25) baisse++;
      if (Math.abs(v - en(pres + pas)) < saut && Math.abs(en(pres + pas) - en(pres + 2 * pas)) < saut) lisse++;
    }
    if (clair < 9 || baisse < 7 || lisse < 9 || morceau(x, y) > 160 * k * k) continue;
    const ou = `${Math.floor(x / (30 * k))};${Math.floor(y / (30 * k))}`;
    if (!cases.has(ou)) cases.set(ou, [x, y]);
  }
  return { nombre: cases.size, ou: [...cases.values()].slice(0, 6) };
}
