import * as THREE from "three";
import { Animator, Figures } from "../games/common/models/figures.js";
import { loadModel, loadRig } from "../games/common/models/glb.js";
import { modelMaterial } from "../games/common/models/material.js";
import { persoMaterial, persoNode, type PersoQuality } from "../games/common/models/perso.js";

/*
 * Revue des quatre classes (art.html?scene=classes) : face, profil et dos, puis en ombre chinoise ; ou une bande d'images
 * par geste, `clips=long_tenu:run,…` superposant un geste du haut du corps à une allure. Un trait montre le départ du faisceau et du tir.
 */

export const CLASSES = {
  tireur: { gun: "fusil", hold: "long" },
  costaud: { gun: "canon", hold: "court" },
  ombre: { gun: "matraque", hold: "" },
  technicien: { gun: "pistolet", hold: "pistolet" },
} as const;
const TINTS = [0x3f7fd8, 0xf2b632, 0xe4572e, 0x4fa35b];
const PACE: Record<string, number> = { idle: 0, walk: 2.2, jog: 3.8, run: 5.6 };

export async function reviewClasses(el: HTMLElement, q: URLSearchParams): Promise<void> {
  const [W, H] = [el.clientWidth, el.clientHeight];
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setScissorTest(true);
  el.append(renderer.domElement);
  Object.assign(renderer.domElement.style, { width: `${W}px`, height: `${H}px` });
  const label = (x: number, y: number, text: string): void => {
    const d = document.createElement("div");
    d.textContent = text;
    Object.assign(d.style, { position: "fixed", left: `${x + 6}px`, top: `${y + 4}px`, font: "600 12px 'DM Sans Variable'", color: "#4a3f55" });
    document.body.append(d);
  };
  const scene = new THREE.Scene();
  const hemi = new THREE.HemisphereLight(0xe8ecff, 0x9a8478, 1.9);
  const sun = new THREE.DirectionalLight(0xfff0d8, 2.3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.02;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 40).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0xc9bfba }));
  floor.receiveShadow = true;
  const line = new THREE.LineSegments(new THREE.BufferGeometry().setAttribute("position", new THREE.BufferAttribute(new Float32Array(12), 3)), new THREE.LineBasicMaterial({ color: 0xff2a6a }));
  line.frustumCulled = false;
  scene.add(hemi, sun, sun.target, floor, line);
  const cam = new THREE.PerspectiveCamera(24, 1, 0.1, 100);
  const shot = (x: number, y: number, w: number, h: number, yaw: number, pitch: number, dist: number, mid: number, dark = false): void => {
    scene.background = new THREE.Color(dark ? 0x40566e : 0xd8d0cc);
    hemi.intensity = dark ? 0.12 : 1.9;
    sun.intensity = dark ? 0 : 2.3;
    floor.visible = !dark;
    renderer.setViewport(x, H - y - h, w, h);
    renderer.setScissor(x, H - y - h, w, h);
    cam.aspect = w / h;
    cam.position.set(Math.sin(yaw) * Math.cos(pitch) * dist, mid + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist);
    cam.lookAt(0, mid, 0);
    cam.updateProjectionMatrix();
    sun.position.set(Math.sin(yaw - 0.8) * 6, 8, Math.cos(yaw - 0.8) * 6);
    renderer.render(scene, cam);
  };

  // `vrai=haut|moyen|bas` : le personnage réaliste, sur son propre squelette.
  const real = q.get("vrai") as PersoQuality | null;
  const rig = await loadRig(`theheist/animations${real ? "_vrai" : ""}`);
  const ids = (q.get("f") ?? Object.keys(CLASSES).join(",")).split(",") as (keyof typeof CLASSES)[];
  const low = q.get("cran") === "bas";
  const at = new THREE.Matrix4();
  const [p, d] = [new THREE.Vector3(), new THREE.Vector3()];
  const make = async (id: keyof typeof CLASSES): Promise<{ figs: Figures; a: Animator; draw(): void }> => {
    const { parts, points } = await loadModel(`theheist/${id}${real ? "_vrai" : ""}`);
    const figs = new Figures(rig, 1);
    const body = real ? persoNode(id, real) : low ? `${id}_bas` : id;
    const names = [body, real ? persoNode(CLASSES[id].gun, real) : CLASSES[id].gun];
    for (const [i, n] of names.entries()) figs.add(n, parts.get(n)!, real ? await persoMaterial(`theheist/${i ? CLASSES[id].gun : id}`, real, figs) : modelMaterial(figs));
    const a = new Animator(rig);
    const tint = new THREE.Color(TINTS[Object.keys(CLASSES).indexOf(id)]);
    return {
      figs, a,
      draw() {
        figs.begin();
        figs.put(0, a);
        for (const n of names) figs.show(n, 0, at.identity(), tint);
        figs.end();
        const pos = line.geometry.attributes.position as THREE.BufferAttribute;
        ["bout_arme", "bout_lampe"].forEach((k, i) => {
          const pt = points.get(k);
          if (pt && q.get("traits")) figs.point(0, pt, p, d);
          else p.set(0, 0, 0), d.set(0, 0, 0);
          pos.setXYZ(i * 2, p.x, p.y, p.z);
          pos.setXYZ(i * 2 + 1, p.x + d.x * 2, p.y + d.y * 2, p.z + d.z * 2);
        });
        pos.needsUpdate = true;
      },
    };
  };
  const clips = q.get("clips")?.split(",");
  if (!clips) {
    const ch = H / 2;
    for (const [i, id] of ids.entries()) {
      const c = await make(id);
      scene.add(c.figs.group);
      if (CLASSES[id].hold) c.a.upper(`${CLASSES[id].hold}_tenu`, { fade: 0.01 });
      for (let k = 0; k < 40; k++) c.a.update(1 / 60, 0);
      c.draw();
      const w = W / ids.length;
      [0.35, 1.5, Math.PI].forEach((yaw, k) => shot(i * w + (k * w) / 3, 0, w / 3, ch, yaw, 0.12, 5.4, 0.92));
      [0.6, Math.PI / 2, Math.PI + 0.5].forEach((yaw, k) => shot(i * w + (k * w) / 3, ch, w / 3, ch, yaw, 0.12, Number(q.get("loin") ?? 11), 0.92, true));
      label(i * w, 0, id);
      scene.remove(c.figs.group);
    }
    return;
  }
  const n = Number(q.get("n") ?? 8);
  const ch = H / clips.length;
  const cw = W / n;
  for (const [i, spec] of clips.entries()) {
    const [name = "idle", pace = "", who = ids[0]!] = spec.split(":");
    const hit = name === "touche";
    const info = hit ? { loop: false, duration: 0.24, aplomb: true, pas: false } : rig.clips.get(name)!.info;
    const c = await make(who as "tireur");
    scene.add(c.figs.group);
    const layered = !!info.aplomb;
    c.a.lookPitch = Number(q.get("visee") ?? 0);
    const span = info.pas ? 0.5 : info.duration;
    const from = 0.5;
    let t = 0;
    if (layered) {
      const hold = CLASSES[who as "tireur"].hold;
      if (hold && !info.loop) c.a.upper(`${hold}_tenu`, { fade: 0.01 });
      else if (info.loop) c.a.upper(name, { fade: 0.01 });
      for (; t < from; t += 1 / 120) c.a.update(1 / 120, PACE[pace] ?? 0);
      if (hit) c.a.flinch();
      else if (!info.loop) c.a.upper(name, { restart: true, fade: 0.05 });
    }
    for (let k = 0; k < n; k++) {
      const until = (span * k) / (info.loop ? n : n - 1);
      if (layered) for (; t < from + until - 1e-6; t += 1 / 120) c.a.update(Math.min(1 / 120, from + until - t), PACE[pace] ?? 0);
      else c.a.play(name, { fade: 0, restart: true, at: until }), c.a.update(0);
      c.draw();
      shot(k * cw, i * ch, cw, ch, Number(q.get("yaw") ?? 1.15), 0.18, Number(q.get("dist") ?? 5.8), 0.85);
    }
    label(0, i * ch, `${name}${pace ? ` + ${pace}` : ""} · ${who}`);
    scene.remove(c.figs.group);
  }
}
