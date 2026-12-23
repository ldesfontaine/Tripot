import * as THREE from "three";
import { Animator, Figures } from "../../games/common/models/figures.js";
import { loadModel, loadRig } from "../../games/common/models/glb.js";
import { modelMaterial, skinDepthMaterial } from "../../games/common/models/material.js";
import { Mouvement, type Marche } from "./mouvement.js";

/*
 * Étude 3D : la course et le tir, avant et après mouvement.ts, instant par instant. Une rangée par version, mêmes temps, même trajet.
 * `virage` : départ arrêté, course, quart de tour, arrêt. `tir` : de l'attente au recul, puis le retour.
 */
export type Geste = "virage" | "tir";
const DT = 1 / 60;
const POSES = 8;

/** Trajet du corps, avec les accélérations des règles (28 m/s²) et la rotation du jeu (14 rad/s). */
function virage(): Marche[] {
  const m: Marche = { x: 0, y: 0, dir: 0, vx: 0, vy: 0 };
  return Array.from({ length: 108 }, (_, i) => {
    const t = i * DT;
    const [v, d] = t < 0.15 ? [0, 0] : t < 0.85 ? [5.6, 0] : t < 1.45 ? [5.6, Math.PI / 2] : [0, Math.PI / 2];
    const [ex, ey] = [v * Math.cos(d) - m.vx, v * Math.sin(d) - m.vy];
    const k = Math.min(1, (28 * DT) / Math.max(1e-6, Math.hypot(ex, ey)));
    Object.assign(m, { vx: m.vx + ex * k, vy: m.vy + ey * k });
    Object.assign(m, { x: m.x + m.vx * DT, y: m.y + m.vy * DT });
    const cap = Math.hypot(m.vx, m.vy) > 0.4 ? Math.atan2(m.vy, m.vx) : m.dir;
    const a = Math.atan2(Math.sin(cap - m.dir), Math.cos(cap - m.dir));
    m.dir += Math.max(-14 * DT, Math.min(14 * DT, a));
    return { ...m };
  });
}

export async function gestes(el: HTMLElement, geste: Geste): Promise<void> {
  const [W, H] = [1920, 620];
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H);
  renderer.shadowMap.enabled = true;
  renderer.toneMapping = THREE.NeutralToneMapping;
  el.append(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xb9b2a6);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x8a7a6a, 1.6));
  const sun = new THREE.DirectionalLight(0xfff0dc, 2.6);
  sun.position.set(4, 9, 6);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 8, bottom: -8, far: 40 });
  sun.shadow.mapSize.set(2048, 2048);
  scene.add(sun);
  const sol = new THREE.Mesh(new THREE.PlaneGeometry(60, 30).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xa9a196 }));
  sol.receiveShadow = true;
  scene.add(sol, new THREE.GridHelper(60, 60, 0x8a8378, 0x99917f));
  const rig = await loadRig("theheist/animations");
  const m = await loadModel("theheist/tireur");
  const figs = new Figures(rig, POSES * 2);
  const mat = modelMaterial(figs);
  figs.add("corps", m.parts.get("tireur")!, mat).customDepthMaterial = skinDepthMaterial(figs);
  figs.add("fusil", m.parts.get("fusil")!, mat).customDepthMaterial = skinDepthMaterial(figs);
  scene.add(figs.group);
  const [M, blanc] = [new THREE.Matrix4(), new THREE.Color(0x4f8fd6)];
  figs.begin();
  const trajet = virage();
  // Instants montrés : ceux où quelque chose change.
  const instants = geste === "virage" ? [6, 14, 24, 40, 54, 62, 78, 94] : [0, 2, 4, 7, 11, 16, 24, 36];
  for (const apres of [false, true]) {
    const a = new Animator(rig);
    const g = new Mouvement(rig);
    const pose = (i: number, x: number, y: number, dir: number): void => {
      const slot = instants.indexOf(i) + (apres ? POSES : 0);
      figs.put(slot, a);
      M.makeRotationY(dir + Math.PI / 2).setPosition(x, 0, -y);
      figs.show("corps", slot, M, blanc);
      figs.show("fusil", slot, M, blanc);
    };
    const rang = apres ? -5.8 : 0;
    if (geste === "virage") {
      for (let i = 0; i < 30; i++) a.upper("long_tenu"), a.update(DT, 0), apres && g.applique(a, DT, trajet[0]!);
      trajet.forEach((t, i) => {
        const v = Math.hypot(t.vx, t.vy);
        a.upper(v < 0.5 ? "long_tenu" : v < 4 ? "long_marche" : "long_course");
        a.update(DT, v);
        if (apres) g.applique(a, DT, t);
        // Les poses s'alignent de gauche à droite ; chacune garde sa direction.
        if (instants.includes(i)) pose(i, -8.4 + instants.indexOf(i) * 2.4, rang, t.dir - 0.35);
      });
    } else {
      const fixe: Marche = { x: 0, y: 0, dir: 0, vx: 0, vy: 0 };
      for (let i = 0; i < 60; i++) a.upper("long_tenu"), a.update(DT, 0), apres && g.applique(a, DT, fixe);
      a.upper("long_tir", { restart: true, fade: 0.04 });
      if (apres) g.tir(1);
      for (let i = 0; i <= 36; i++) {
        a.update(DT, 0);
        if (apres) g.applique(a, DT, fixe);
        if (instants.includes(i)) pose(i, -8.4 + instants.indexOf(i) * 2.4, rang, 0);
      }
    }
  }
  figs.end();
  const camera = new THREE.OrthographicCamera(-9.9, 9.9, (9.9 * H) / W, (-9.9 * H) / W, 0.1, 60);
  camera.position.set(0, 7, 16);
  camera.lookAt(0, 0.85, 2.9);
  renderer.render(scene, camera);
}
