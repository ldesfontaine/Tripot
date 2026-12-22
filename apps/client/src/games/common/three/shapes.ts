import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/*
 * Petit atelier de modelage : chaque objet est assemblé en code à partir de volumes biseautés,
 * tournés ou lissés, peints par sommet, puis fondus en une seule géométrie (un seul appel de rendu).
 */

type V3 = [number, number, number];

/** Peint une géométrie (couleur par sommet) et la prépare pour l'assemblage. */
export function paint(geo: THREE.BufferGeometry, color: number, at?: V3, rot?: V3, scale?: V3 | number): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  g.deleteAttribute("uv");
  if (scale !== undefined) typeof scale === "number" ? g.scale(scale, scale, scale) : g.scale(...scale);
  if (rot) g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)));
  if (at) g.translate(...at);
  const c = new THREE.Color(color);
  const n = g.attributes.position!.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < colors.length; i += 3) {
    colors[i] = c.r;
    colors[i + 1] = c.g;
    colors[i + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return g;
}

/** Fond des pièces peintes en une géométrie ; les pièces sont libérées. */
export function assemble(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return out;
}

export const box = (w: number, h: number, d: number, r = Math.min(w, h, d) * 0.18): THREE.BufferGeometry => new RoundedBoxGeometry(w, h, d, 2, r);
export const ball = (r: number, seg = 24): THREE.BufferGeometry => new THREE.SphereGeometry(r, seg, Math.ceil(seg * 0.7));
export const rod = (r: number, h: number, seg = 10, top = r): THREE.BufferGeometry => new THREE.CylinderGeometry(top, r, h, seg);

/** Pièce tournée : profil [rayon, hauteur], lissé entre les points. */
export function turned(profile: [number, number][], seg = 40, smooth = true): THREE.BufferGeometry {
  const pts = profile.map(([x, y]) => new THREE.Vector2(x, y));
  return new THREE.LatheGeometry(smooth ? new THREE.SplineCurve(pts).getPoints(profile.length * 5).map((p) => p.setX(Math.max(0, p.x))) : pts, seg);
}

/** Dalle biseautée posée à plat (épaisseur vers le haut), à partir d'un contour dans le plan XZ. */
export function slab(shape: THREE.Shape, height: number, bevel: number, segments = 3): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, height - bevel * 2), bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: segments, curveSegments: 20 });
  g.rotateX(-Math.PI / 2);
  g.translate(0, bevel, 0);
  return g;
}

/** Tube à rayon variable le long d'une courbe lissée. */
export function tube(points: V3[], radius: (t: number) => number, seg = 24, around = 12): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, seg, 1, around);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const c = curve.getPointAt(i / seg);
    const r = Math.max(0.0005, radius(i / seg));
    for (let j = 0; j <= around; j++) {
      const k = i * (around + 1) + j;
      p.fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, p.x, p.y, p.z);
    }
  }
  g.computeVertexNormals();
  return g;
}

/** Contour superelliptique : entre l'ovale (n = 2) et le rectangle arrondi (n grand). */
export function superellipse(a: number, b: number, n: number, steps = 72): THREE.Vector2[] {
  return Array.from({ length: steps }, (_, i) => {
    const t = (i / steps) * Math.PI * 2;
    const c = Math.cos(t);
    const s = Math.sin(t);
    return new THREE.Vector2(Math.sign(c) * Math.abs(c) ** (2 / n) * a, Math.sign(s) * Math.abs(s) ** (2 / n) * b);
  });
}
