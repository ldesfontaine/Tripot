import * as THREE from "three";
import { loadModel } from "../games/common/models/glb.js";
import { modelMaterial } from "../games/common/models/material.js";
import { loadHero } from "../games/common/models/vedette.js";
import { PostFx } from "../games/common/three/postfx.js";

/*
 * Objet vedette sous la lampe (art.html?scene=vedette). `v` : actuelle, laptop, pc ; `vue` : une ou plusieurs ; `lumiere` :
 * lampe ou torche. Le décor n'est là que pour les reflets et l'échelle.
 */

const VUES: Record<string, { from: [number, number, number]; to: [number, number, number]; fov: number; blur: number }> = {
  roue: { from: [0.34, 1.2, 0.72], to: [0.02, 0.81, 0.05], fov: 40, blur: 0.5 },
  numeros: { from: [0.1, 1.02, 0.56], to: [-0.02, 0.79, 0.2], fov: 34, blur: 0.8 },
  cuir: { from: [0.62, 1.08, 1.62], to: [0.42, 0.79, 0.86], fov: 34, blur: 0.6 },
  jetons: { from: [-0.05, 1.02, 1.18], to: [-0.27, 0.785, 0.66], fov: 32, blur: 0.8 },
  pied: { from: [1.55, 0.72, 1.75], to: [0.1, 0.34, 0.1], fov: 40, blur: 0.25 },
  table: { from: [1.55, 1.95, 2.35], to: [0, 0.6, 0], fov: 46, blur: 0.12 },
  jeu: { from: [1.4, 1.75, 4.1], to: [-0.1, 0.72, 0], fov: 60, blur: 0 },
};

/** Une salle de casino en quelques volumes : ce que voient les vernis et les laitons. */
function room(lamp: boolean): THREE.Scene {
  const s = new THREE.Scene();
  const glow = (c: number, k: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide });
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0): void => {
    const o = new THREE.Mesh(g, m);
    o.position.set(x, y, z);
    o.rotation.y = ry;
    s.add(o);
  };
  const k = lamp ? 1 : 0.16;
  add(new THREE.BoxGeometry(22, 7.2, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(0x2a1c14).multiplyScalar(0.5 + 0.5 * k), side: THREE.BackSide }), 0, 3.6, 0);
  add(new THREE.PlaneGeometry(22, 20).rotateX(-Math.PI / 2), glow(0x2c1214, 0.35 * k + 0.1), 0, 0.01, 0);
  // Bandeaux clairs des murs, dorures, portes sombres, appliques.
  for (const [x, z, r] of [[0, -9.9, 0], [0, 9.9, 0], [-10.9, 0, Math.PI / 2], [10.9, 0, Math.PI / 2]] as const) {
    add(new THREE.PlaneGeometry(19, 1.7), glow(0x8a6a48, 0.55 * k), x, 2.4, z, r);
    add(new THREE.PlaneGeometry(19, 0.12), glow(0xd9a85a, 1.6 * k), x, 3.45, z, r);
    for (let i = -2; i <= 2; i++) add(new THREE.PlaneGeometry(0.28, 0.5), glow(0xffc880, 9 * k), x + (r ? 0 : i * 3.6), 2.7, z + (r ? i * 3.6 : 0), r);
  }
  // Lustres : des couronnes de points, comme dans la salle.
  for (const [x, z] of [[-5, -4], [5, -4], [-5, 4.5], [5, 4.5]] as const) for (let i = 0; i < 10; i++) add(new THREE.SphereGeometry(0.11, 8, 6), glow(0xffd9a0, 34 * k), x + Math.cos(i * 0.628) * 0.75, 4.7, z + Math.sin(i * 0.628) * 0.75);
  if (lamp) {
    add(new THREE.CylinderGeometry(0.05, 0.38, 0.26, 32, 1, true), glow(0x0c3b2a, 0.5), 0, 2.22, 0);
    add(new THREE.CircleGeometry(0.33, 32).rotateX(Math.PI / 2), glow(0xffdca8, 26), 0, 2.1, 0);
  }
  return s;
}

export async function heroScene(el: HTMLElement, q: URLSearchParams): Promise<void> {
  const [W, H] = [el.clientWidth, el.clientHeight];
  const vues = (q.get("vue") ?? "roue").split(",");
  const versions = (q.get("v") ?? "actuelle,laptop,pc").split(",");
  const lamp = (q.get("lumiere") ?? "lampe") === "lampe";
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.info.autoReset = false;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const scene = new THREE.Scene();
  scene.environment = pmrem.fromScene(room(lamp), 0.012, 0.1, 60, { position: new THREE.Vector3(0, 1.1, 0) }).texture;
  scene.environmentIntensity = 1;
  scene.background = new THREE.Color(0x0b0806);
  scene.fog = new THREE.Fog(0x0b0806, 6, 20);

  // Moquette et fond de salle, sobres.
  const carpet = new THREE.Mesh(new THREE.CircleGeometry(9, 64).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x3a1216, roughness: 1 }));
  carpet.receiveShadow = true;
  scene.add(carpet);
  const wall = new THREE.Mesh(new THREE.CylinderGeometry(8.5, 8.5, 5, 64, 1, true), new THREE.MeshStandardMaterial({ color: 0x5b4632, roughness: 0.9, side: THREE.BackSide }));
  wall.position.y = 2.5;
  scene.add(wall);

  if (lamp) {
    const l = new THREE.SpotLight(0xffd6a8, 21, 7, 0.86, 0.55, 2);
    l.position.set(0, 2.08, 0);
    l.target.position.set(0, 0, 0);
    // Le disque de la lampe est large : on l'imite par une ombre floue.
    l.castShadow = true;
    l.shadow.mapSize.set(2048, 2048);
    l.shadow.radius = 5;
    l.shadow.bias = -0.0002;
    l.shadow.normalBias = 0.004;
    l.shadow.camera.near = 0.4;
    scene.add(l, l.target);
    const back = new THREE.DirectionalLight(0xffa860, 0.5);
    back.position.set(-3, 3, -4);
    scene.add(back);
  } else {
    // Torche d'un vigile, presque à plat sur la table.
    const l = new THREE.SpotLight(0xfff0d4, 70, 9, 0.36, 0.5, 2);
    l.position.set(-2.5, 1.28, 0.9);
    l.target.position.set(0.2, 0.74, 0.1);
    l.castShadow = true;
    l.shadow.mapSize.set(2048, 2048);
    l.shadow.radius = 2;
    l.shadow.bias = -0.0002;
    l.shadow.normalBias = 0.003;
    scene.add(l, l.target);
  }

  const cam = new THREE.PerspectiveCamera(40, 1, 0.05, 40);
  const cw = Math.floor(W / versions.length);
  const ch = Math.floor(H / vues.length);
  renderer.setSize(cw, ch, false);
  const post = new PostFx(renderer);
  post.shade.set(0.32, 0.24, 0.2);
  post.setSize(cw, ch);
  const page = document.createElement("canvas");
  page.width = cw * versions.length;
  page.height = ch * vues.length;
  el.append(page);
  const g = page.getContext("2d")!;
  const report: unknown[] = [];
  const groups: THREE.Group[] = [];
  for (const [i, v] of versions.entries()) {
    const group = new THREE.Group();
    let triangles = 0;
    if (v === "actuelle") {
      const { parts } = await loadModel("theheist/table_roulette");
      const geo = parts.values().next().value!;
      triangles = geo.index!.count / 3;
      group.add(new THREE.InstancedMesh(geo, modelMaterial(), 1));
      (group.children[0] as THREE.InstancedMesh).setMatrixAt(0, new THREE.Matrix4());
    } else {
      const h = await loadHero("roulette", v === "pc" ? "haut" : "bas", v === "pc" ? "pc" : "laptop");
      triangles = h.triangles;
      group.add(h.fixe);
      if (h.rotor) group.add(h.rotor);
    }
    group.traverse((o) => void (o.castShadow = o.receiveShadow = true));
    group.rotation.y = Number(q.get("tour") ?? 0);
    scene.add(group);
    for (const [j, name] of vues.entries()) {
      const c = VUES[name]!;
      cam.fov = c.fov;
      cam.aspect = cw / ch;
      cam.position.set(...c.from);
      cam.lookAt(new THREE.Vector3(...c.to));
      cam.updateProjectionMatrix();
      post.focus = cam.position.distanceTo(new THREE.Vector3(...c.to));
      post.aperture = c.blur;
      renderer.info.reset();
      post.render(scene, cam);
      g.drawImage(renderer.domElement, i * cw, j * ch);
      if (!j) report.push({ v, triangles, appels: renderer.info.render.calls, textures: renderer.info.memory.textures });
    }
    scene.remove(group);
    groups.push(group);
    if (q.get("nom") !== "0") {
      g.font = "600 15px 'DM Sans Variable'";
      g.fillStyle = "rgba(255,240,215,.85)";
      g.fillText({ actuelle: "Actuelle", laptop: "Laptop", pc: "Gros PC" }[v] ?? v, i * cw + 14, 24);
    }
  }
  console.info("vedette", JSON.stringify(report));
  if (!q.get("film")) return;
  // Un tour de caméra, la roue qui file : `window.__film(t)`.
  const c = VUES[vues[0]!]!;
  const [far, high] = [Math.hypot(c.from[0] - c.to[0], c.from[2] - c.to[2]), c.from[1]];
  (window as unknown as { __film(t: number): void }).__film = (t) => {
    for (const [i, group] of groups.entries()) {
      scene.add(group);
      if (group.children[1]) group.children[1].rotation.y = -t * 1.6;
      const a = Math.atan2(c.from[0] - c.to[0], c.from[2] - c.to[2]) + (t / Number(q.get("duree") ?? 6)) * Math.PI * 2;
      cam.fov = c.fov;
      cam.position.set(c.to[0] + Math.sin(a) * far, high, c.to[2] + Math.cos(a) * far);
      cam.lookAt(new THREE.Vector3(...c.to));
      cam.updateProjectionMatrix();
      post.render(scene, cam);
      g.drawImage(renderer.domElement, i * cw, 0);
      scene.remove(group);
    }
  };
}
