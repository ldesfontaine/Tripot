import * as THREE from "three";
import { makeDie } from "../games/common/three/dice.js";
import { coinGeometry } from "../games/common/three/decks.js";
import { PostFx } from "../games/common/three/postfx.js";
import { assemble, box, paint, rod, turned } from "../games/common/three/shapes.js";
import { fbm, noise, normalTexture, pixelTexture, woodTextures } from "../games/common/three/textures.js";
import { pawnGeometry as islandPawn } from "../games/monoflop/scene/pawns.js";
import { pawnGeometry as homePawn } from "../games/jour-de-paie/scene/pawns.js";

/*
 * L'arrière-salle du Tripot : un mur prune, un lambris, trois appliques de laiton au-dessus des
 * affiches et un comptoir où traînent les pièces des jeux. Rendue une fois, hors ligne, en image
 * de fond du lobby (scripts/art/render.ts). Les affiches sont posées par-dessus, en HTML.
 */

/** Position des affiches, en fraction de l'image (mêmes valeurs que platform.css). */
const POSTER_X = [0.2, 0.5, 0.8];

export async function renderDen(host: HTMLElement): Promise<void> {
  const W = host.clientWidth;
  const H = host.clientHeight;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  host.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0d0810);
  const cam = new THREE.PerspectiveCamera(30, W / H, 0.1, 80);
  cam.position.set(0, 3.1, 13);
  cam.lookAt(0, 2.72, 0);
  const wide = 2 * 13 * Math.tan(THREE.MathUtils.degToRad(15)) * (W / H);

  // Mur : enduit à la chaux, brossé, un peu usé.
  const plaster = pixelTexture(1024, 512, true, (u, v, out) => {
    const n = fbm(u * 9, v * 5, 5, 3);
    const brush = fbm(u * 60, v * 5, 3, 12);
    const wear = Math.max(0, fbm(u * 4 + 5, v * 3, 4, 40) - 0.56) * 1.6;
    const k = 0.72 + n * 0.34 + brush * 0.12;
    out[0] = (112 + wear * 60) * k;
    out[1] = (84 + wear * 52) * k;
    out[2] = (134 + wear * 40) * k;
  });
  const bump = normalTexture(512, 2.4, (u, v) => fbm(u * 14, v * 14, 4, 8, 14));
  bump.repeat.set(3, 2);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(22, 10), new THREE.MeshStandardMaterial({ map: plaster, normalMap: bump, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.95 }));
  wall.position.set(0, 4, -0.6);
  wall.receiveShadow = true;
  scene.add(wall);

  const wood = woodTextures(0x2f1716, 0x6d3a28);
  for (const t of Object.values(wood)) t.repeat.set(0.35, 0.35);
  const timber = new THREE.MeshPhysicalMaterial({ ...wood, roughness: 0.6, clearcoat: 0.35, clearcoatRoughness: 0.3 });
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  // Lambris bas : panneaux et cimaise.
  for (let k = -8; k <= 8; k++) {
    add(box(1.16, 1.5, 0.1, 0.03), timber, k * 1.26, 0.3, -0.5);
    add(box(0.86, 1.1, 0.06, 0.04), timber, k * 1.26, 0.32, -0.42);
  }
  add(box(22, 0.14, 0.24, 0.05), timber, 0, 1.12, -0.46);

  // Appliques : bras de laiton et abat-jour long, une lumière chaude par affiche.
  const brass = new THREE.MeshStandardMaterial({ color: 0xd9a654, metalness: 0.6, roughness: 0.32 });
  for (const f of POSTER_X) {
    const x = (f - 0.5) * wide * 1.045;
    add(assemble([paint(rod(0.05, 0.5, 14), 0xffffff, [0, 5.88, -0.35], [Math.PI / 2, 0, 0]), paint(rod(0.13, 1.3, 24), 0xffffff, [0, 5.88, 0.02], [0, 0, Math.PI / 2])]), brass, x, 0, 0);
    const bulb = new THREE.Mesh(rod(0.07, 1.16, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffd49a).multiplyScalar(2.4) }));
    bulb.rotation.z = Math.PI / 2;
    bulb.position.set(x, 5.79, 0.04);
    scene.add(bulb);
    const spot = new THREE.SpotLight(0xffe0bc, 40, 14, 0.8, 1, 1.6);
    spot.position.set(x, 6.3, 1.7);
    spot.target.position.set(x, 3.2, -0.6);
    scene.add(spot, spot.target);
  }

  const TOP = 1.22;
  // Comptoir au premier plan, et les pièces oubliées par la dernière tablée.
  const counter = add(box(24, 0.4, 4.2, 0.08), timber, 0, TOP - 0.2, 4.4);
  counter.receiveShadow = true;
  const enamel = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12, side: THREE.DoubleSide });
  const pawn = (geo: THREE.BufferGeometry, x: number, z: number, turn: number, s: number) => {
    const m = add(geo, enamel, x, TOP, z);
    m.rotation.y = turn;
    m.scale.setScalar(s);
  };
  pawn(islandPawn(0, 0xd96542), -3.75, 3.5, 0.5, 1.15);
  pawn(islandPawn(5, 0x8c9cff), -3.1, 3.05, 0.35, 1.0);
  pawn(homePawn(0, 0xe8b04a), 3.3, 3.0, -0.4, 1.05);
  pawn(homePawn(1, 0xb999c7), 3.95, 3.35, -0.5, 1.1);
  [[-3.0, 4.55, 0.5], [-2.55, 4.15, 1.2]].forEach(([x, z, a]) => {
    const d = makeDie();
    d.group.position.set(x!, TOP + 0.17, z!);
    d.group.scale.setScalar(0.68);
    d.group.rotation.y = a!;
    scene.add(d.group);
  });
  const coin = coinGeometry();
  const gold = new THREE.MeshStandardMaterial({ color: 0xf0b84e, metalness: 0.45, roughness: 0.3 });
  for (let k = 0; k < 19; k++) {
    const pile = k % 3;
    const m = add(coin, gold, 2.5 + pile * 0.27 + noise(k, 1, 5) * 0.04, TOP + Math.floor(k / 3) * 0.036, 4.4 - (pile === 1 ? 0.3 : 0));
    m.scale.setScalar(0.95);
  }
  const glass = add(turned([[0, 0], [0.26, 0], [0.3, 0.05], [0.32, 0.6], [0.3, 0.6], [0.27, 0.08], [0, 0.07]], 40), new THREE.MeshPhysicalMaterial({ color: 0xffd9a8, transparent: true, opacity: 0.35, roughness: 0.05, clearcoat: 1, side: THREE.DoubleSide }), 3.55, TOP, 4.3);
  glass.castShadow = false;

  // Éclairage : la salle est sombre, une suspension éclaire le comptoir.
  scene.add(new THREE.HemisphereLight(0x9a86c0, 0x4a2a30, 1.1));
  const key = new THREE.SpotLight(0xffdcb6, 110, 22, 0.78, 0.9, 1.7);
  key.position.set(-1.5, 9, 7.5);
  key.target.position.set(0, 1.2, 4.2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 6;
  key.shadow.bias = -0.0004;
  scene.add(key, key.target);

  const post = new PostFx(renderer);
  const px = renderer.getDrawingBufferSize(new THREE.Vector2());
  post.setSize(px.x, px.y);
  post.focus = 9.5;
  post.aperture = 0.35;
  post.render(scene, cam);
}
