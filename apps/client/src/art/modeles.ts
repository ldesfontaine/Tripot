import * as THREE from "three";
import { Animator, Figures } from "../games/common/models/figures.js";
import { loadModel, loadRig, type Rig } from "../games/common/models/glb.js";
import { modelMaterial } from "../games/common/models/material.js";

/*
 * Revue des modèles (art.html?scene=modeles). Objets : face, trois quarts, dos, puis la distance du jeu.
 * Personnages : la même chose, ou une bande d'images par animation (`clips=walk,run`).
 */

const TINTS = [0xe4572e, 0x3f7fd8, 0xf2b632, 0x4fa35b, 0xb65fc9, 0xf2e6d8];
const HERO = /voleur|vigile/;

export async function reviewModels(el: HTMLElement, q: URLSearchParams): Promise<void> {
  const W = el.clientWidth;
  const H = el.clientHeight;
  const paths = (q.get("f") ?? "theheist/voleur").split(",");
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setScissorTest(true);
  el.append(renderer.domElement);
  Object.assign(renderer.domElement.style, { width: `${W}px`, height: `${H}px` });
  const label = (x: number, y: number, text: string) => {
    const d = document.createElement("div");
    d.textContent = text;
    Object.assign(d.style, { position: "fixed", left: `${x + 8}px`, top: `${y + 6}px`, font: "600 13px 'DM Sans Variable'", color: "#4a3f55" });
    document.body.append(d);
  };

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xd8d0cc);
  scene.add(new THREE.HemisphereLight(0xe8ecff, 0x9a8478, 1.9));
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xc9bfba }));
  floor.receiveShadow = true;
  scene.add(floor);
  const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 100);

  const shot = (x: number, y: number, w: number, h: number, yaw: number, pitch: number, dist: number, mid: number) => {
    renderer.setViewport(x, H - y - h, w, h);
    renderer.setScissor(x, H - y - h, w, h);
    cam.aspect = w / h;
    cam.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, mid + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
    cam.lookAt(0, mid, 0);
    cam.updateProjectionMatrix();
    sun.position.set(Math.sin(yaw - 0.8) * 6, 8, Math.cos(yaw - 0.8) * 6);
    renderer.render(scene, cam);
  };

  let rig: Rig | null = null;
  const at = new THREE.Matrix4();
  const color = new THREE.Color();
  const suffix = q.get("cran") === "bas" ? "_bas" : "";

  const clips = q.get("clips")?.split(",");
  if (clips) {
    // Une ligne par animation, huit instants.
    rig = await loadRig("theheist/animations");
    const n = Number(q.get("n") ?? 8);
    const ch = H / clips.length;
    const cw = W / n;
    const figs = new Figures(rig, 1);
    const names: string[] = [];
    for (const p of paths) for (const [name, geo] of (await loadModel(p)).parts) if (q.get("pieces")?.split(",").includes(name) || name === p.split("/")[1]) names.push(name), figs.add(name, geo, modelMaterial(figs));
    scene.add(figs.group);
    const a = new Animator(rig);
    clips.forEach((c, i) => {
      const info = rig!.clips.get(c)!.info;
      for (let k = 0; k < n; k++) {
        a.play(c, { fade: 0, restart: true, at: (info.duration * k) / (info.loop ? n : n - 1) });
        a.update(0);
        figs.begin();
        figs.put(0, a);
        for (const s of names) figs.show(s, 0, at.identity(), color.set(TINTS[i % 6]!));
        figs.end();
        shot(k * cw, i * ch, cw, ch, Number(q.get("yaw") ?? 1.15), 0.18, Number(q.get("dist") ?? 5.6), 0.85);
      }
      label(0, i * ch, c);
    });
    return;
  }

  // Une ligne par modèle : face, trois quarts, dos, de dessus, et la distance du jeu.
  const rows = q.get("noeuds") ? paths.flatMap((p) => q.get("noeuds")!.split(",").map((n) => [p, n] as const)) : paths.map((p) => [p, ""] as const);
  const cols = Number(q.get("cols") ?? 1);
  const lines = Math.ceil(rows.length / cols);
  const ch = H / lines;
  const bw = W / cols;
  for (const [i, [path, only]] of rows.entries()) {
    const id = path.split("/")[1]!;
    const { parts } = await loadModel(path);
    const group = new THREE.Group();
    let figs: Figures | null = null;
    if (HERO.test(id)) {
      rig ??= await loadRig("theheist/animations");
      figs = new Figures(rig, 1);
      const a = new Animator(rig);
      a.play(q.get("pose") ?? "idle", { fade: 0, at: Number(q.get("t") ?? 0) });
      a.update(0);
      figs.put(0, a);
      figs.begin();
      for (const n of [id + suffix, ...(q.get("pieces")?.split(",") ?? [])]) {
        const g = parts.get(n);
        if (!g) continue;
        figs.add(n, g, modelMaterial(figs));
        figs.show(n, 0, at.identity(), color.set(TINTS[i % 6]!));
      }
      figs.end();
      group.add(figs.group);
    } else {
      const first = parts.has("plein") ? "plein" : null;
      const mat = modelMaterial();
      for (const [n, g] of parts) {
        if (only ? n !== only : first ? n !== first && n !== "corps" : n.endsWith("_bas") !== (q.get("cran") === "bas" && parts.has(`${id}_bas`))) continue;
        // Une seule instance : la couleur du joueur passe par le même chemin qu'en jeu.
        const m = new THREE.InstancedMesh(g, mat, 1);
        m.setMatrixAt(0, at.identity());
        m.setColorAt(0, color.set(TINTS[i % 6]!));
        m.castShadow = m.receiveShadow = true;
        group.add(m);
      }
    }
    scene.add(group);
    const box = figs ? new THREE.Box3(new THREE.Vector3(-0.5, 0, -0.5), new THREE.Vector3(0.5, 1.8, 0.5)) : new THREE.Box3().setFromObject(group);
    const s = box.getSize(new THREE.Vector3());
    const size = Math.max(s.y, Math.hypot(s.x, s.z) * 0.92);
    const d = size * 2.75;
    const views: [number, number, number][] = [[0, 0.12, d], [0.7, 0.35, d], [Math.PI, 0.12, d], [Math.PI + 0.6, 0.95, d], [Number(q.get("cote") ?? 0.5), Number(q.get("penche") ?? 0.6), Number(q.get("loin") ?? 14)]];
    const cw = bw / views.length;
    const x0 = (i % cols) * bw;
    const y0 = Math.floor(i / cols) * ch;
    views.forEach(([yaw, pitch, dist], k) => shot(x0 + k * cw, y0, cw, ch, yaw, pitch, dist, s.y / 2));
    const tri = [...group.children].reduce((n, o) => n + ((o as THREE.Mesh).geometry?.index?.count ?? 0) / 3, 0);
    label(x0, y0, `${only || id}${tri ? `, ${tri} triangles` : ""} · ${s.x.toFixed(2)} × ${s.z.toFixed(2)} × ${s.y.toFixed(2)} m`);
    scene.remove(group);
  }
}
