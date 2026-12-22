import * as THREE from "three";
import { assemble, ball, box, paint, rod, slab, superellipse, tube, turned } from "../../common/three/shapes.js";
import { canvasTexture, fbm, makeCanvas, pixelTexture } from "../../common/three/textures.js";
import { PAD } from "./layout.js";

/*
 * Le lieu : la table de la cuisine, un matin de semaine. Toile cirée à carreaux bleus, soleil par la
 * fenêtre, café qui refroidit, clés, lunettes, stylo, ticket de caisse.
 */

const plastic = (o: THREE.MeshPhysicalMaterialParameters = {}) => new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.4, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide, ...o });

/** Toile cirée : grands carreaux bleu lavé sur fond crème, liseré plus soutenu, trame légère. */
function oilcloth(): THREE.Mesh {
  const map = pixelTexture(512, 512, true, (u, v, out) => {
    const cell = 2;
    const cu = (u * cell) % 1;
    const cv = (v * cell) % 1;
    const a = cu < 0.5 ? 1 : 0;
    const b = cv < 0.5 ? 1 : 0;
    const thin = Math.abs(cu - 0.75) < 0.018 || Math.abs(cv - 0.75) < 0.018 ? 1 : 0;
    const weave = 0.94 + 0.06 * Math.sin(u * 512 * 1.6) * Math.sin(v * 512 * 1.6);
    const wear = 0.9 + fbm(u * 6, v * 6, 3, 3, 6) * 0.2;
    const t = (a + b) / 2;
    const k = weave * wear;
    out[0] = (238 - t * 112 - thin * 46) * k;
    out[1] = (228 - t * 82 - thin * 34) * k;
    out[2] = (210 - t * 26 - thin * 6) * k;
  });
  map.repeat.set(13, 9);
  map.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(66.4, 46.5), new THREE.MeshPhysicalMaterial({ map, roughness: 0.52, clearcoat: 0.3, clearcoatRoughness: 0.35 }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

/** Soleil du matin par la fenêtre : la table est dans l'ombre de la pièce, sauf six carreaux de lumière étirés. */
function windowShade(opacity: number): THREE.Mesh {
  const W = 640;
  const H = 512;
  const [c, g] = makeCanvas(W, H);
  g.fillStyle = "#fff";
  g.fillRect(0, 0, W, H);
  g.filter = "blur(8px)";
  g.fillStyle = "#000";
  g.transform(1, 0.1, -0.42, 1, 180, 0);
  for (let x = 0; x < 3; x++) for (let y = 0; y < 2; y++) g.fillRect(70 + x * 128, 60 + y * 178, 112, 160);
  // Un brin de plante sur le rebord, qui mord dans la lumière.
  g.fillStyle = "#fff";
  for (let k = 0; k < 7; k++) {
    g.beginPath();
    g.ellipse(110 + k * 11, 384 - k * 23, 44 - k * 3, 11, k % 2 ? 0.7 : -0.9, 0, Math.PI * 2);
    g.fill();
  }
  // Le dessin tient au milieu ; tout autour, son bord se prolonge : l'ombre couvre la table entière.
  const geo = new THREE.PlaneGeometry(66, 46);
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) - 0.5) * (66 / 25) + 0.5, (uv.getY(i) - 0.5) * (46 / 18.5) + 0.5);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x3a3450, alphaMap: canvasTexture(c, false), transparent: true, opacity, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  return m;
}

function mug(): THREE.BufferGeometry {
  return assemble([
    paint(turned([[0, 0], [0.42, 0], [0.47, 0.05], [0.48, 0.86], [0.455, 0.9], [0.43, 0.86], [0.42, 0.1], [0, 0.08]], 40, false), 0xe9dcc6),
    paint(turned([[0.483, 0], [0.487, 0.02], [0.487, 0.2], [0.483, 0.22]], 40, false), 0xd96542, [0, 0.3, 0]),
    paint(rod(0.42, 0.02, 36), 0x3a1f18, [0, 0.72, 0]),
    paint(tube([[0.45, 0.72, 0], [0.72, 0.7, 0], [0.76, 0.42, 0], [0.45, 0.24, 0]], () => 0.055, 24, 10), 0xe9dcc6),
    paint(turned([[0, 0], [0.5, 0], [0.72, 0.07], [0.7, 0.1], [0.48, 0.045], [0, 0.04]], 44, false), 0xe9dcc6, [0, -0.02, 0]),
  ]);
}

function keys(): THREE.BufferGeometry {
  const key = (a: number, c: number) => [
    paint(slab(new THREE.Shape(superellipse(0.15, 0.15, 2.4, 28)), 0.035, 0.01), c, [Math.cos(a) * 0.36, 0.01, Math.sin(a) * 0.36]),
    paint(box(0.5, 0.032, 0.075, 0.01), c, [Math.cos(a) * 0.66, 0.026, Math.sin(a) * 0.66], [0, -a, 0]),
    paint(box(0.12, 0.03, 0.13, 0.008), c, [Math.cos(a + 0.09) * 0.82, 0.026, Math.sin(a + 0.09) * 0.82], [0, -a, 0]),
  ];
  return assemble([paint(new THREE.TorusGeometry(0.2, 0.022, 10, 40), 0xb9b0ba, [0, 0.03, 0], [Math.PI / 2, 0, 0]), ...key(0.4, 0xc9a45c), ...key(1.2, 0xb9b0ba), paint(slab(new THREE.Shape(superellipse(0.2, 0.3, 3, 32)), 0.07, 0.02), 0x8c9cff, [-0.42, 0, 0.12], [0, 0.6, 0])]);
}

function glasses(): THREE.BufferGeometry {
  const rim = (x: number) => paint(new THREE.TorusGeometry(0.3, 0.032, 10, 40), 0x3b2433, [x, 0.3, 0], undefined, [1.1, 0.92, 1]);
  return assemble([
    rim(-0.38),
    rim(0.38),
    paint(tube([[-0.08, 0.36, 0], [0, 0.41, 0.02], [0.08, 0.36, 0]], () => 0.026, 12, 8), 0x3b2433),
    ...[-1, 1].map((s) => paint(tube([[s * 0.7, 0.36, 0], [s * 0.68, 0.33, -0.6], [s * 0.6, 0.12, -1.15]], (t) => 0.03 - t * 0.008, 20, 8), 0x3b2433)),
  ]);
}

function pen(): THREE.BufferGeometry {
  return assemble([
    paint(rod(0.055, 1.5, 18), 0x5b2f78, [0, 0.06, 0], [0, 0, Math.PI / 2]),
    paint(new THREE.ConeGeometry(0.055, 0.2, 18), 0xd8a65a, [0.85, 0.06, 0], [0, 0, -Math.PI / 2]),
    paint(rod(0.06, 0.1, 18), 0xd8a65a, [-0.2, 0.06, 0], [0, 0, Math.PI / 2]),
    paint(box(0.55, 0.02, 0.05, 0.008), 0xd8a65a, [-0.5, 0.125, 0]),
  ]);
}

function receipt(): THREE.Mesh {
  const [c, g] = makeCanvas(256, 512);
  g.fillStyle = "#f6f0e4";
  g.fillRect(0, 0, 256, 512);
  g.fillStyle = "#4a3a48";
  g.font = "700 26px 'JetBrains Mono Variable', monospace";
  g.textAlign = "center";
  g.fillText("SUPERETTE", 128, 50);
  g.font = "500 19px 'JetBrains Mono Variable', monospace";
  [["pain", "1,20"], ["croquettes", "18,90"], ["cafe", "4,35"], ["cafe", "4,35"], ["ampoule", "6,10"], ["bougie", "2,50"], ["chocolat", "3,80"]].forEach(([a, b], k) => {
    g.textAlign = "left";
    g.fillText(a!, 22, 104 + k * 34);
    g.textAlign = "right";
    g.fillText(b!, 234, 104 + k * 34);
  });
  g.font = "700 28px 'JetBrains Mono Variable', monospace";
  g.fillText("41,20", 234, 388);
  const geo = new THREE.PlaneGeometry(0.95, 1.9, 1, 16);
  const p = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) p.setZ(i, 0.02 + Math.max(0, p.getY(i) - 0.35) ** 2 * 0.42);
  geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: canvasTexture(c), roughness: 0.9, side: THREE.DoubleSide }));
  m.rotation.set(-Math.PI / 2, 0, 0.32);
  return m;
}

/** Pile du courrier déjà ouvert, à gauche du bloc. */
function openedMail(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const tints = [0xf1e4cd, 0xdcd3ea, 0xf3d9b8, 0xe9dcc6, 0xe3c6cb];
  tints.forEach((c, k) => {
    parts.push(paint(box(1.7, 0.035, 1.1, 0.01), c, [((k * 7) % 3) * 0.06 - 0.06, 0.02 + k * 0.036, ((k * 5) % 4) * 0.05], [0, ((k * 11) % 7) * 0.07 - 0.2, 0]));
  });
  const y = 0.02 + tints.length * 0.036;
  parts.push(paint(box(0.24, 0.012, 0.28, 0.004), 0xd96542, [0.55, y - 0.014, -0.18], [0, 0.18, 0]));
  return assemble(parts);
}

export interface Kitchen {
  group: THREE.Group;
}

export function makeKitchen(): Kitchen {
  const group = new THREE.Group();
  const cloth = oilcloth();
  cloth.receiveShadow = true;
  const shade = windowShade(0.42);
  shade.position.set(-1, 0.012, -0.4);
  // La même lumière glisse aussi sur le bloc, plus discrète : les cases se lisent partout pareil.
  const onPad = windowShade(0.09);
  onPad.scale.set(PAD.w / 66, PAD.h / 46, 1);
  const pad = onPad.geometry.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pad.count; i++) pad.setXY(i, 0.5 + (pad.getX(i) - 0.5) * (PAD.w / 66) + 1 / 25, 0.5 + (pad.getY(i) - 0.5) * (PAD.h / 46) + 0.4 / 18.5);
  onPad.position.set(0, PAD.top + 0.115, 0);
  group.add(cloth, shade, onPad);
  const put = (geo: THREE.BufferGeometry, x: number, z: number, turn: number, scale = 1, mat = plastic()) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, 0, z);
    m.rotation.y = turn;
    m.scale.setScalar(scale);
    m.castShadow = m.receiveShadow = true;
    group.add(m);
    return m;
  };
  const X = PAD.w / 2;
  const Z = PAD.h / 2;
  put(mug(), -X - 0.95, -Z + 0.9, 2.5, 1.15);
  put(openedMail(), -X - 1.25, 0.9, 0.3, 1, plastic({ clearcoat: 0, roughness: 0.9 }));
  put(keys(), -X - 0.9, Z - 0.6, 0.4, 1.1, plastic({ metalness: 0.35 }));
  put(glasses(), -1.6, -Z - 1.0, 0.25, 1.1);
  put(pen(), 1.9, Z + 0.75, 0.16, 1.05);
  put(assemble([paint(ball(0.36, 28), 0xe2a13c, [0, 0.33, 0], undefined, [1, 0.94, 1]), paint(rod(0.02, 0.08, 8), 0x5c3726, [0, 0.69, 0]), paint(ball(0.36, 28), 0xd98a2f, [0.72, 0.33, 0.24], undefined, [1, 0.92, 1])]), 4.6, -Z - 1.15, 0, 1, plastic({ roughness: 0.55, clearcoat: 0.25 }));
  const ticket = receipt();
  ticket.position.set(-X + 1.2, 0.03, Z + 1.0);
  ticket.castShadow = ticket.receiveShadow = true;
  group.add(ticket);
  return { group };
}

/** Bloc-calendrier : carton, papier imprimé et reliure à spirale. */
export function makePad(map: THREE.Texture): THREE.Group {
  const g = new THREE.Group();
  const kraft = new THREE.MeshStandardMaterial({ color: 0xa27a52, roughness: 0.9 });
  const back = new THREE.Mesh(box(PAD.w + 0.22, 0.07, PAD.h + 0.22, 0.03), kraft);
  back.position.y = 0.036;
  const paper = new THREE.MeshStandardMaterial({ color: 0xe9dcc2, roughness: 0.92 });
  const sheet = new THREE.Mesh(box(PAD.w, 0.08, PAD.h, 0.012), [paper, paper, new THREE.MeshStandardMaterial({ map, roughness: 0.9 }), paper, paper, paper]);
  sheet.position.y = PAD.top - 0.04;
  const coil: THREE.BufferGeometry[] = [];
  const n = 26;
  for (let k = 0; k < n; k++) coil.push(paint(new THREE.TorusGeometry(0.13, 0.022, 8, 24), 0x4a3350, [-PAD.w / 2 + 0.4 + (k * (PAD.w - 0.8)) / (n - 1), PAD.top + 0.02, -PAD.h / 2 - 0.02], [0, Math.PI / 2, 0]));
  const spiral = new THREE.Mesh(assemble(coil), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.5 }));
  for (const m of [back, sheet, spiral]) {
    m.castShadow = m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

/** Bocal de la cagnotte (le verre) ; les pièces sont ajoutées par le plateau. */
export function makeJar(): THREE.Mesh {
  const m = new THREE.Mesh(
    turned([[0, 0.01], [0.42, 0.01], [0.47, 0.06], [0.48, 0.72], [0.4, 0.86], [0.4, 0.96], [0.43, 0.98]], 44),
    new THREE.MeshPhysicalMaterial({ color: 0xe6e0f4, transparent: true, opacity: 0.24, roughness: 0.06, clearcoat: 1, side: THREE.DoubleSide, depthWrite: false }),
  );
  return m;
}
