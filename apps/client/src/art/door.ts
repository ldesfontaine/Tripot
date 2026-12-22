import * as THREE from "three";
import { makeDie } from "../games/common/three/dice.js";
import { PostFx } from "../games/common/three/postfx.js";
import { assemble, ball, box, paint, rod } from "../games/common/three/shapes.js";
import { fbm, noise, normalTexture, pixelTexture, woodTextures } from "../games/common/three/textures.js";
import { pawnGeometry as islandPawn } from "../games/monoflop/scene/pawns.js";

/*
 * La porte du Tripot, vue de la rue : le même bois et le même laiton que l'arrière-salle, un mur de
 * brique prune, une applique, et un judas derrière lequel quelqu'un regarde. Rendue hors ligne, en fond
 * de la page de connexion ; le formulaire se pose à droite, dans la lumière. Une seconde image donne le
 * volet du judas, fermé : la page le fait glisser.
 */

/** Judas, en fraction de l'image (mêmes valeurs que door.css). */
export const SLOT = { x: 0.2, y: 0.317, w: 0.1009, h: 0.062 };

export async function renderDoor(host: HTMLElement, shut: boolean): Promise<void> {
  const W = host.clientWidth;
  const H = host.clientHeight;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d0810);
  const tall = 2 * 13 * Math.tan(THREE.MathUtils.degToRad(15));
  const wide = tall * (W / H);
  const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 80);
  cam.position.set(0, 2.75, 13);
  cam.lookAt(0, 2.75, 0);
  /** Position dans le plan de la porte d'un point donné en fraction de l'image. */
  const at = (x: number, y: number) => new THREE.Vector2((x - 0.5) * wide, 2.75 + (0.5 - y) * tall);

  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    return m;
  };

  // Mur de brique peint, usé par endroits. Motif : 16 briques sur 32 rangs, pavable.
  const [COLS, ROWS] = [16, 32];
  const brick = (u: number, v: number) => {
    const row = Math.floor(v * ROWS);
    const x = u * COLS + (row % 2) * 0.5;
    const col = Math.floor(x) % COLS;
    const [fx, fy] = [x - Math.floor(x), v * ROWS - row];
    const wobble = (noise(u * 90, v * 90, 3, 90) - 0.5) * 0.05;
    const edge = Math.min(Math.min(fx, 1 - fx) * 2, Math.min(fy, 1 - fy)) + wobble;
    return { id: row * COLS + col, joint: 1 - Math.min(1, Math.max(0, (edge - 0.06) / 0.07)) };
  };
  const paintwork = pixelTexture(2048, 2048, true, (u, v, out) => {
    const b = brick(u, v);
    const tone = 0.74 + noise(b.id * 1.37, b.id * 0.61, 8) * 0.34 + (fbm(u * 70, v * 70, 3, 5, 70) - 0.5) * 0.3;
    const worn = Math.max(0, fbm(u * 5, v * 5, 5, 31, 5) - 0.57) * 5;
    const k = tone * (1 - b.joint * 0.42);
    const w = Math.min(1, worn) * (1 - b.joint * 0.6);
    out[0] = (104 + w * 52) * k;
    out[1] = (74 + w * 8) * k;
    out[2] = (124 - w * 34) * k;
  });
  const relief = normalTexture(1024, 3.2, (u, v) => (1 - brick(u, v).joint) * 0.9 + fbm(u * 60, v * 60, 3, 9, 60) * 0.35);
  for (const t of [paintwork, relief]) t.repeat.set(2.6, 1.3);
  paintwork.anisotropy = 8;
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(24, 12), new THREE.MeshStandardMaterial({ map: paintwork, normalMap: relief, normalScale: new THREE.Vector2(0.9, 0.9), roughness: 0.92 }));
  wall.position.set(0, 4.4, -0.35);
  wall.receiveShadow = true;
  scene.add(wall);

  // Trottoir mouillé et marche.
  const wet = pixelTexture(512, 512, false, (u, v, out) => void (out[0] = out[1] = out[2] = 90 + fbm(u * 7, v * 7, 4, 2, 7) * 190));
  wet.repeat.set(5, 2);
  const street = new THREE.Mesh(new THREE.PlaneGeometry(26, 9), new THREE.MeshStandardMaterial({ color: 0x3a2b44, roughnessMap: wet, roughness: 0.85, metalness: 0.25 }));
  street.rotation.x = -Math.PI / 2;
  street.position.set(0, -0.42, 4);
  street.receiveShadow = true;
  scene.add(street);
  const stone = new THREE.MeshStandardMaterial({ color: 0x5b4a66, roughness: 0.9, normalMap: relief, normalScale: new THREE.Vector2(0.15, 0.15) });
  const slot = at(SLOT.x, SLOT.y);
  const X = slot.x;
  add(box(3.9, 0.42, 1.5, 0.05), stone, X, -0.21, 0.4);

  // La porte : montants, lames verticales, traverses et clous de laiton.
  const wood = woodTextures(0x2f1716, 0x7a4029);
  for (const t of Object.values(wood)) {
    t.rotation = Math.PI / 2;
    t.repeat.set(0.35, 0.5);
  }
  const timber = new THREE.MeshPhysicalMaterial({ ...wood, roughness: 0.6, clearcoat: 0.4, clearcoatRoughness: 0.35 });
  const brass = new THREE.MeshStandardMaterial({ color: 0xd9a654, metalness: 0.6, roughness: 0.34 });
  const [DW, DH] = [2.5, 5.0];
  for (const side of [-1, 1]) add(box(0.3, DH + 0.3, 0.5, 0.05), timber, X + side * (DW / 2 + 0.15), DH / 2 + 0.1, -0.12);
  add(box(DW + 0.95, 0.34, 0.62, 0.06), timber, X, DH + 0.22, -0.08);
  const [sw, sh] = [SLOT.w * wide, SLOT.h * tall];
  // Huit lames ; les quatre du milieu s'interrompent pour laisser passer le judas.
  for (let k = 0; k < 8; k++) {
    const w = DW / 8;
    const x = X + (k - 3.5) * w;
    const cut = Math.abs(x - X) < sw / 2;
    const plank = (y0: number, y1: number) => add(box(w - 0.02, y1 - y0, 0.16, 0.025), timber, x, (y0 + y1) / 2, -0.2);
    if (cut) (plank(0, slot.y - sh / 2), plank(slot.y + sh / 2, DH));
    else plank(0, DH);
  }
  for (const y of [0.55, 4.55]) {
    add(box(DW - 0.1, 0.34, 0.1, 0.03), timber, X, y, -0.09);
    for (let k = 0; k < 6; k++) add(ball(0.055, 14), brass, X + (k - 2.5) * (DW / 6), y, -0.03);
  }
  // Heurtoir et poignée.
  add(new THREE.TorusGeometry(0.2, 0.038, 12, 40), brass, X, slot.y - 1.12, -0.05);
  add(ball(0.085, 18), brass, X, slot.y - 0.92, -0.05);
  add(assemble([paint(rod(0.03, 0.62, 12), 0xffffff, [0, 0, 0.1]), paint(ball(0.06, 14), 0xffffff, [0, 0.31, 0.06]), paint(ball(0.06, 14), 0xffffff, [0, -0.31, 0.06])]), brass, X + DW / 2 - 0.27, 2.3, -0.1);

  // Judas : cadre de laiton ; derrière, une lumière chaude et quelqu'un.
  const frame = 0.085;
  for (const s of [-1, 1]) {
    add(box(sw + frame * 2, frame, 0.12, 0.02), brass, X, slot.y + s * (sh / 2 + frame / 2), -0.07);
    add(box(frame, sh, 0.12, 0.02), brass, X + s * (sw / 2 + frame / 2), slot.y, -0.07);
  }
  if (shut) {
    const plate = new THREE.MeshStandardMaterial({ color: 0xb98a45, metalness: 0.55, roughness: 0.42 });
    add(box(sw + 0.02, sh + 0.02, 0.05, 0.004), plate, X, slot.y, -0.1);
    add(assemble([paint(rod(0.028, sh * 0.62, 12), 0xffffff)]), brass, X + sw * 0.36, slot.y, -0.05);
    for (const s of [-1, 1]) add(ball(0.022, 10), brass, X - sw * 0.42, slot.y + s * sh * 0.32, -0.075);
  } else {
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(sw * 1.5, sh * 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xf0a24a).multiplyScalar(0.95) }));
    glow.position.set(X, slot.y, -0.32);
    scene.add(glow);
    const skin = new THREE.MeshStandardMaterial({ color: 0x3b2140, roughness: 0.8, emissive: 0x2a1220 });
    const face = add(ball(0.5, 40), skin, X, slot.y - 0.02, -0.3);
    face.scale.set(1.02, 0.8, 0.12);
    const white = new THREE.MeshStandardMaterial({ color: 0xfff3dc, roughness: 0.25, emissive: 0x8a6a48 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x140a18, roughness: 0.12 });
    const glint = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const s of [-1, 1]) {
      const [ex, ey] = [X + s * 0.215, slot.y - 0.01];
      add(ball(0.145, 28), white, ex, ey, -0.22).scale.set(1, 1, 0.4);
      // Le regard va vers le formulaire, à droite.
      add(ball(0.07, 24), dark, ex + 0.05, ey - 0.012, -0.172).scale.set(1, 1, 0.3);
      add(ball(0.019, 10), glint, ex + 0.074, ey + 0.022, -0.146);
      const lid = add(box(0.34, 0.12, 0.05, 0.02), skin, ex, ey + 0.135, -0.165);
      lid.rotation.z = s * -0.16;
    }
  }

  // Applique au-dessus de la porte, comme dans la salle, et sa lumière qui déborde sur le mur.
  const LY = 5.86;
  add(assemble([paint(rod(0.05, 0.6, 14), 0xffffff, [0, 0, -0.05], [Math.PI / 2, 0, 0]), paint(rod(0.13, 1.3, 24), 0xffffff, [0, 0, 0.32], [0, 0, Math.PI / 2])]), brass, X, LY, 0);
  const bulb = new THREE.Mesh(rod(0.07, 1.16, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd49a).multiplyScalar(2.4) }));
  bulb.rotation.z = Math.PI / 2;
  bulb.position.set(X, LY - 0.09, 0.34);
  scene.add(bulb);
  const lamp = new THREE.SpotLight(0xffdcb0, 62, 16, 0.86, 1, 1.5);
  lamp.position.set(X, 6.7, 2.7);
  lamp.target.position.set(X, 2.2, -0.3);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.radius = 7;
  lamp.shadow.bias = -0.0005;
  scene.add(lamp, lamp.target);

  // Les habitués attendent sur la marche.
  const enamel = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide });
  const cagou = add(islandPawn(0, 0xd96542), enamel, X + 1.62, 0, 0.62);
  cagou.rotation.y = -0.5;
  cagou.scale.setScalar(1.35);
  [[-1.5, 0.75, 0.5], [-1.12, 0.98, 1.25]].forEach(([dx, z, a]) => {
    const d = makeDie();
    d.group.position.set(X + dx!, 0.17, z!);
    d.group.scale.setScalar(0.68);
    d.group.rotation.y = a!;
    scene.add(d.group);
  });

  // La rue : bleu de nuit d'en haut, et un halo au-dessus du formulaire.
  scene.add(new THREE.HemisphereLight(0x8a78c4, 0x3a2030, 1.0));
  const sign = new THREE.SpotLight(0xffc890, 46, 16, 0.62, 1, 1.5);
  sign.position.set(2.3, 7.4, 4.2);
  sign.target.position.set(2.3, 2.7, -0.35);
  scene.add(sign, sign.target);

  const post = new PostFx(renderer);
  const px = renderer.getDrawingBufferSize(new THREE.Vector2());
  post.setSize(px.x, px.y);
  post.focus = 13;
  post.aperture = 0.12;
  post.render(scene, cam);
}
