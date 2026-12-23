import * as THREE from "three";
import { Animator, Figures } from "../games/common/models/figures.js";
import { loadModel, loadRig } from "../games/common/models/glb.js";
import { modelMaterial } from "../games/common/models/material.js";
import { CLIMB, climb, climbPath, ladder, vault, vaultPath } from "../games/common/models/passages.js";

/*
 * Revue des franchissements (art.html?scene=passages) : une bande d'images par ligne, avec le vrai obstacle. `l` : lignes
 * `enjambe:0.45`, `hisse:2.15`, `echelle`, ou un clip seul (`rampe`, `degage_grille`) ; `qui` : la classe.
 */
export async function reviewPassages(el: HTMLElement, q: URLSearchParams): Promise<void> {
  const [W, H] = [el.clientWidth, el.clientHeight];
  const rows = (q.get("l") ?? "enjambe:0.45,enjambe:1.15,hisse:1.15,hisse:2.15,echelle,rampe").split(",");
  const who = q.get("qui") ?? "ombre";
  const n = Number(q.get("n") ?? 9);
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setScissorTest(true);
  el.append(renderer.domElement);
  Object.assign(renderer.domElement.style, { width: `${W}px`, height: `${H}px` });
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd8d0cc);
  scene.add(new THREE.HemisphereLight(0xe8ecff, 0x9a8478, 1.9));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.3);
  sun.position.set(4, 7, 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.02;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 40).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xc9bfba }));
  floor.receiveShadow = true;
  const solid = new THREE.Group();
  scene.add(sun, floor, solid);
  const paint = new THREE.MeshLambertMaterial({ color: 0x9a7b5c });
  const box = (w: number, h: number, d: number, x: number, y: number, z: number): void => {
    const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), paint);
    o.position.set(x, y, z);
    o.castShadow = o.receiveShadow = true;
    solid.add(o);
  };
  const rig = await loadRig("theheist/animations");
  const { parts } = await loadModel(`theheist/${who}`);
  const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 60);
  const [cw, ch] = [W / n, H / rows.length];
  const m = new THREE.Matrix4();
  for (const [i, row] of rows.entries()) {
    const [name = "", arg] = row.split(":");
    const h = Number(arg ?? 1);
    solid.clear();
    if (name === "enjambe") box(1.6, h, 0.3, 0, h / 2, 0);
    if (name === "hisse") box(1.6, h, 1.4, 0, h / 2, 0.7);
    if (name === "echelle") {
      for (const x of [-0.25, 0.25]) box(0.05, 3.6, 0.05, x, 1.8, 0.24);
      for (let k = 1; k < 12; k++) box(0.5, 0.03, 0.03, 0, k * 0.3, 0.24);
    }
    if (name === "degage_grille") box(1, 1, 0.06, 0, 0.5, 0.46);
    if (name === "rampe") box(2, 0.03, 3, 0, 0.965, 0);
    const figs = new Figures(rig, 1);
    figs.add(who, parts.get(who)!, modelMaterial(figs));
    scene.add(figs.group);
    const a = new Animator(rig);
    a.play("run", { fade: 0 });
    a.update(0);
    for (let k = 0; k < n; k++) {
      const u = k / (n - 1);
      let [y, z] = [0, 0];
      if (name === "enjambe") {
        const p = vaultPath(h, u);
        [y, z] = [p.z, p.x];
        vault(a, h - y, -z, u < 0.42 ? 0 : (u - 0.42) / 0.58);
      } else if (name === "hisse") {
        const p = climbPath(h, u);
        [y, z] = [p.z, p.x - 0.33];
        climb(a, h - y, -z);
      } else if (name === "echelle") (y = u * 1.2 + 0.0), ladder(a, y);
      else a.play(name, { fade: 0, restart: true, at: rig.clips.get(name)!.info.duration * (rig.clips.get(name)!.info.loop ? k / n : u) });
      a.update(0);
      a.update(1);
      if (name !== "enjambe" && name !== "hisse" && name !== "echelle") a.play(name, { fade: 0, restart: true, at: rig.clips.get(name)!.info.duration * (rig.clips.get(name)!.info.loop ? k / n : u) }), a.update(0);
      figs.begin();
      figs.put(0, a);
      figs.show(who, 0, m.makeTranslation(0, y, z), new THREE.Color(0xe4572e));
      figs.end();
      renderer.setViewport(k * cw, H - (i + 1) * ch, cw, ch);
      renderer.setScissor(k * cw, H - (i + 1) * ch, cw, ch);
      const mid = name === "hisse" ? CLIMB.high * 0.72 : name === "echelle" ? 1.4 : 0.95;
      cam.aspect = cw / ch;
      const yaw = Number(q.get("yaw") ?? 1.25);
      const d = name === "hisse" || name === "echelle" ? 9.5 : 6.8;
      cam.position.set(Math.sin(yaw) * d, mid + 1.1, Math.cos(yaw) * d);
      cam.lookAt(0, mid, 0);
      cam.updateProjectionMatrix();
      renderer.render(scene, cam);
    }
    const t = document.createElement("div");
    t.textContent = `${row} · ${who}`;
    Object.assign(t.style, { position: "fixed", left: "6px", top: `${i * ch + 4}px`, font: "600 12px 'DM Sans Variable'", color: "#4a3f55" });
    document.body.append(t);
    scene.remove(figs.group);
  }
}
