import * as THREE from "three";
import { GAME_TITLES } from "@tripot/shared";
import { lerp, smoothstep } from "../../common/three/ease.js";
import { assemble, ball, box, paint, rod, slab, superellipse, turned } from "../../common/three/shapes.js";
import { canvasTexture, fbm, makeCanvas, pixelTexture, rippleNormal, woodTextures } from "../../common/three/textures.js";
import { BARRIER, WIDEN, place } from "./caledonie.js";
import { DECK_SPOTS, WATER } from "./layout.js";
import { makeRoad } from "./road.js";
import { plantCountry, thinOut } from "./quarters.js";
import { groundMesh, heightAt, mix, shallowAt, type Rgb } from "./relief.js";

/*
 * Le Caillou : la Nouvelle-Calédonie posée dans un plateau de bois, au milieu de son lagon, en fin de
 * journée. Le relief et les fonds viennent de relief.ts ; ce fichier fait le bassin, l'eau et le cadre.
 */

const RIM = 0.42;
/** Bord extérieur du plateau : c'est lui que la caméra cadre. */
export const outline = (): THREE.Vector3[] => superellipse(WATER.a + RIM, WATER.b + RIM, WATER.n, 48).map((p) => new THREE.Vector3(p.x, 0.26, p.y));

/** Le sol en trois maillages sur les mêmes points : îles, pays du chemin, et le tout en deux fois plus grossier. */
function terrain(): { group: THREE.Group; detail(low: boolean): void } {
  const ground = groundMesh();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(ground.position, 3));
  g.setAttribute("color", new THREE.BufferAttribute(ground.color, 3));
  g.setIndex([...ground.isles, ...ground.country]);
  g.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const group = new THREE.Group();
  const part = (index: number[]) => {
    const geo = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) geo.setAttribute(name, a);
    geo.setIndex(index);
    const m = new THREE.Mesh(geo, material);
    m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const isles = part(ground.isles);
  const country = part(ground.country);
  const coarse = part(ground.coarse);
  // Le pays du chemin est presque plat : son ombre ne se verrait pas.
  isles.castShadow = true;
  const detail = (low: boolean) => {
    isles.visible = country.visible = !low;
    coarse.visible = low;
  };
  detail(false);
  return { group, detail };
}

/** Fonds marins : clairs dans le lagon et sur les plages, bleu profond passé la barrière ; l'écume est tracée par-dessus. */
function lagoonTexture(): THREE.CanvasTexture {
  const deep: Rgb = [26, 72, 146];
  const mid: Rgb = [52, 122, 200];
  const clear: Rgb = [126, 194, 234];
  const beach: Rgb = [232, 222, 206];
  const W = 1280;
  const H = Math.round((W * WATER.b) / WATER.a);
  const tex = pixelTexture(W, H, true, (u, v, out) => {
    const x = (u * 2 - 1) * WATER.a;
    const z = (v * 2 - 1) * WATER.b;
    const n = fbm(x * 1.4 + 3, z * 1.4 + 8, 3, 23) - 0.5;
    const k = shallowAt(x, z);
    let c = mix(deep, mid, smoothstep(0.05, 0.5, k + n * 0.3));
    c = mix(c, clear, smoothstep(0.42, 0.72, k + n * 0.16));
    c = mix(c, beach, smoothstep(0.86, 1, k) * 0.8);
    // Lumière qui danse sur le fond : un filet clair, peint une fois.
    const net = (1 - Math.abs(fbm(x * 2.6 + n, z * 2.6, 2, 91) * 2 - 1)) ** 9 * (10 + 22 * k);
    out[0] = c[0] + net;
    out[1] = c[1] + net;
    out[2] = c[2] + net;
  });
  const g = (tex.image as HTMLCanvasElement).getContext("2d")!;
  const trace = (line: { x: number; z: number }[], width: number, color: string, blur: number) => {
    g.beginPath();
    for (const p of line) g.lineTo((p.x / WATER.a / 2 + 0.5) * W, (p.z / WATER.b / 2 + 0.5) * H);
    g.filter = blur ? `blur(${blur}px)` : "none";
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke();
  };
  g.lineCap = g.lineJoin = "round";
  // L'écume se dessine à part, puis se floute d'un seul coup : un flou par goutte prenait des secondes à l'ouverture.
  const [foam, f] = makeCanvas(W, H);
  // La barrière : un ruban de corail pâle sous l'eau, l'écume où la houle casse.
  for (const reef of BARRIER) {
    // Sous le pays du chemin, pas de récif.
    const line = reef.filter((p) => heightAt(p.x, p.z) < -0.14);
    trace(line, 12, "rgba(170, 194, 230, 0.5)", 3.5);
    trace(line, 4, "rgba(214, 206, 208, 0.6)", 1.4);
    // L'écume n'est pas un trait : des paquets inégaux, un peu de part et d'autre du récif.
    line.slice(1).forEach((q, i) => {
      const p = line[i]!;
      const steps = Math.ceil(Math.hypot(q.x - p.x, q.z - p.z) / 0.03);
      for (let k = 0; k < steps; k++) {
        const x = lerp(p.x, q.x, k / steps);
        const z = lerp(p.z, q.z, k / steps);
        const n = fbm(x * 9, z * 9, 2, 77);
        const off = (fbm(x * 14, z * 14, 1, 31) - 0.5) * 0.09;
        f.beginPath();
        f.arc(((x + off) / WATER.a / 2 + 0.5) * W, ((z - off) / WATER.b / 2 + 0.5) * H, 0.5 + n * 2.3, 0, Math.PI * 2);
        f.fillStyle = `rgba(255, 253, 246, ${(0.25 + n * 0.8).toFixed(2)})`;
        f.fill();
      }
    });
  }
  g.filter = "blur(1.4px)";
  g.drawImage(foam, 0, 0);
  g.filter = "none";
  return tex;
}

function water(): { mesh: THREE.Mesh; ripple: THREE.Texture } {
  const shape = new THREE.Shape(superellipse(WATER.a, WATER.b, WATER.n, 96));
  const g = new THREE.ShapeGeometry(shape);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / WATER.a / 2 + 0.5, pos.getY(i) / WATER.b / 2 + 0.5);
  g.rotateX(-Math.PI / 2);
  const ripple = rippleNormal();
  ripple.repeat.set(7, 4.2);
  const m = new THREE.Mesh(
    g,
    new THREE.MeshPhysicalMaterial({ map: lagoonTexture(), normalMap: ripple, normalScale: new THREE.Vector2(0.42, 0.42), roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.08, clearcoatNormalMap: ripple, clearcoatNormalScale: new THREE.Vector2(0.3, 0.3) }),
  );
  m.receiveShadow = true;
  return { mesh: m, ripple };
}

/** Cadre du plateau : bois sombre biseauté, filet de laiton, plaque gravée. */
function tray(): THREE.Group {
  const g = new THREE.Group();
  const ring = (outer: number, inner: number, height: number, bevel: number) => {
    const s = new THREE.Shape(superellipse(WATER.a + outer, WATER.b + outer, WATER.n, 128));
    s.holes.push(new THREE.Path(superellipse(WATER.a + inner, WATER.b + inner, WATER.n, 128).reverse()));
    return slab(s, height, bevel, 5);
  };
  const wood = woodTextures(0x3a1d1a, 0x8a4c30);
  for (const t of [wood.map, wood.roughnessMap]) t.repeat.set(0.16, 0.16);
  const rim = new THREE.Mesh(ring(RIM, -0.06, 0.62, 0.09), new THREE.MeshPhysicalMaterial({ ...wood, roughness: 0.55, clearcoat: 0.5, clearcoatRoughness: 0.25 }));
  rim.position.y = -0.36;
  const brass = new THREE.MeshStandardMaterial({ color: 0xd8a65a, metalness: 0.55, roughness: 0.34 });
  const inlay = new THREE.Mesh(ring(RIM * 0.62, RIM * 0.4, 0.03, 0), brass);
  inlay.position.y = 0.24;
  const floor = new THREE.Mesh(slab(new THREE.Shape(superellipse(WATER.a + 0.1, WATER.b + 0.1, WATER.n, 96)), 0.2, 0.02), new THREE.MeshStandardMaterial({ color: 0x24141c, roughness: 0.9 }));
  floor.position.y = -0.36;
  const [c, k] = makeCanvas(1024, 128);
  k.fillStyle = "#d8a65a";
  k.fillRect(0, 0, 1024, 128);
  k.fillStyle = "#3b1f1c";
  k.textAlign = "center";
  k.textBaseline = "middle";
  k.font = "800 74px 'Bricolage Grotesque Variable', sans-serif";
  k.fillText(`${GAME_TITLES.monoflop}, le Tour du Caillou`, 512, 68, 990);
  const plaque = new THREE.Mesh(box(3.2, 0.04, 0.3, 0.015), [brass, brass, new THREE.MeshStandardMaterial({ map: canvasTexture(c), metalness: 0.35, roughness: 0.42 }), brass, brass, brass]);
  plaque.position.set(0, 0.265, WATER.b + RIM * 0.5);
  for (const m of [rim, inlay, floor, plaque]) {
    m.castShadow = m !== floor;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

/** Le phare Amédée, blanc, sur son îlot au bord de la barrière. */
function amedee(): THREE.Mesh {
  const at = place(100.4, -130.3, WIDEN);
  const m = new THREE.Mesh(
    assemble([
      paint(slab(new THREE.Shape(superellipse(0.2, 0.14, 2.2, 24)), 0.07, 0.03), 0xf0dcb0, [0, -0.03, 0]),
      paint(turned([[0.05, 0], [0.04, 0.05], [0.026, 0.3], [0.025, 0.4]], 14), 0xfffaf0, [0, 0.03, 0]),
      paint(rod(0.038, 0.012, 14), 0xfffaf0, [0, 0.435, 0]),
      paint(rod(0.02, 0.04, 10), 0xffd98a, [0, 0.46, 0]),
      paint(turned([[0.028, 0], [0.015, 0.02], [0, 0.03]], 14), 0xb8412c, [0, 0.48, 0]),
    ]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 }),
  );
  m.position.set(at.x, 0, at.z);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Banc de sable sous un paquet de cartes. */
function sandbank(at: THREE.Vector3): THREE.Mesh {
  const m = new THREE.Mesh(slab(new THREE.Shape(superellipse(0.78, 1.0, 2.6, 40)), 0.09, 0.04, 2), new THREE.MeshStandardMaterial({ color: 0xefd3a0, roughness: 0.95 }));
  m.position.set(at.x, -0.035, at.z);
  m.receiveShadow = m.castShadow = true;
  return m;
}

export interface Island {
  group: THREE.Group;
  /** Rides de l'eau et voilier : à appeler à chaque image. */
  live(now: number): void;
  /** Cran bas : sol plus grossier, décor clairsemé et sans ombre. */
  detail(low: boolean): void;
}

export function makeIsland(anisotropy: number): Island {
  const group = new THREE.Group();
  const sea = water();
  const land = terrain();
  const country = plantCountry();
  group.add(tray(), sea.mesh, land.group, makeRoad(anisotropy), country, amedee(), sandbank(DECK_SPOTS.event), sandbank(DECK_SPOTS.custom));

  const boat = new THREE.Mesh(
    assemble([
      paint(ball(0.1, 16), 0xfbf1de, [0, 0.02, 0], undefined, [0.5, 0.35, 1.3]),
      paint(rod(0.006, 0.34, 6), 0x5b3427, [0, 0.2, 0.01]),
      paint(slab(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.17, 0), new THREE.Vector2(0, 0.3)]), 0.008, 0.002), 0xfff6e6, [0.004, 0.06, 0.0], [0, 0, Math.PI / 2]),
    ]),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
  );
  boat.scale.setScalar(1.5);
  group.add(boat);

  return {
    group,
    detail(low) {
      land.detail(low);
      thinOut(country, low);
    },
    live(now) {
      const t = now / 1000;
      sea.ripple.offset.set((t * 0.006) % 1, (t * 0.0045) % 1);
      const a = t * 0.035;
      boat.position.set(Math.cos(a) * 1.5 - 0.2, Math.sin(t * 1.3) * 0.008, 3.35 + Math.sin(a) * 0.75);
      boat.rotation.set(Math.sin(t * 0.9) * 0.05, -a, Math.sin(t * 1.1) * 0.06);
    },
  };
}
