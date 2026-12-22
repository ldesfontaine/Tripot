import * as THREE from "three";
import { Rng, dress, loadMap, type Flash, type LightState, type MapDef, type MapId, type Space, type Torch } from "@tripot/shared/theheist";
import { Animator, Figures } from "../games/common/models/figures.js";
import { loadModel, loadRig } from "../games/common/models/glb.js";
import { dressMaterial } from "../games/common/models/material.js";
import { persoImages, persoNode, type PersoQuality } from "../games/common/models/perso.js";
import { PostFx } from "../games/common/three/postfx.js";
import { AMBIANCES, type Night } from "../games/theheist/ambiance.js";
import { loadBackdrop } from "../games/theheist/fonds.js";
import { Objects, pose } from "../games/theheist/objects.js";
import { Light, bakeSome, buildPlace, placeMaterial } from "../games/theheist/place.js";

/*
 * Studio de lumière (lumiere.html, absente du site) : un lieu, ses objets et des personnages, sans partie ni réseau. Il sert à
 * régler ambiance.ts et à photographier l'éclairage. Tout passe par window.__lumiere, que pilotent les scripts.
 */

export interface Body {
  x: number;
  y: number;
  z: number;
  /** Regard, en radians. */
  dir: number;
  guard?: boolean;
  /** Fondu d'apparition, de 0 à 1. */
  vis?: number;
  pose?: string;
  color?: number;
  /** Le personnage réaliste, à cette finesse. `hold` : ce que font ses bras. */
  real?: PersoQuality;
  hold?: string;
  /** Le Tireur actuel, pour comparer. */
  toy?: boolean;
}
export interface Shot {
  from: [number, number, number];
  to: [number, number, number];
  fov?: number;
  /** Le personnage suivi : la caméra ne passe pas derrière un mur. */
  anchor?: [number, number, number];
  /** Lampes : toutes, aucune, ou celles-ci. */
  lamps: "toutes" | "aucune" | number[];
  torches?: Torch[];
  flashes?: Flash[];
  bodies?: Body[];
  night?: number;
}

export async function lightStudio(el: HTMLElement): Promise<void> {
  const W = el.clientWidth;
  const H = el.clientHeight;
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.info.autoReset = false;
  renderer.toneMapping = THREE.NeutralToneMapping;
  el.append(renderer.domElement);
  Object.assign(renderer.domElement.style, { width: `${W}px`, height: `${H}px`, display: "block" });
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, W / H, 0.08, 180);
  let post: PostFx | null = null;
  let light!: Light;
  let def!: MapDef;
  let space!: Space;
  let figs!: Figures;
  let low = false;
  const rig = await loadRig("theheist/animations");
  const trueRig = await loadRig("theheist/animations_vrai").catch(() => null);
  let people: Figures | null = null;
  const color = new THREE.Color();
  const m = new THREE.Matrix4();

  const api = {
    /** Ouvre un lieu. `night` remplace des réglages d'ambiance.ts, le temps de l'essai. */
    async open(id: MapId, small: boolean, quality: "haute" | "moyenne" | "basse", night: Partial<Night> = {}, seed = 7): Promise<number> {
      scene.clear();
      Object.assign(AMBIANCES[id].night, night);
      const t = performance.now();
      const place = loadMap(id, small);
      ({ def, space } = place);
      bakeSome(id, Infinity, small);
      light = new Light(def);
      const ready = performance.now() - t;
      const amb = AMBIANCES[id];
      const things = new Objects(light);
      const lieu = buildPlace(def, place.space, light, things.material);
      scene.add(lieu.group, things.group);
      scene.background = new THREE.Color(amb.back);
      scene.fog = new THREE.Fog(amb.fog[0], amb.fog[1], amb.fog[2]);
      await things.load();
      things.begin();
      for (const o of dress(id, small, new Rng(seed))) things.add(o.k, pose(m, o.x, o.y, o.z, o.dir));
      things.end();
      const back = await loadBackdrop(id, things.material);
      scene.add(back.group, back.roofs);
      figs = new Figures(rig, 8);
      const mat = dressMaterial(placeMaterial(light, { body: true }), { skin: figs });
      for (const n of ["voleur", "vigile", "tireur"]) for (const [name, geo] of (await loadModel(`theheist/${n}`)).parts) figs.add(name, geo, mat);
      scene.add(figs.group);
      people = null;
      if (trueRig) {
        people = new Figures(trueRig, 8);
        const { parts } = await loadModel("theheist/tireur_vrai");
        for (const who of ["tireur", "fusil"]) for (const q of ["haut", "moyen", "bas"] as const) people.add(persoNode(who, q), parts.get(persoNode(who, q))!, dressMaterial(placeMaterial(light, { body: true, images: await persoImages(`theheist/${who}`, q) }), { skin: people }));
        scene.add(people.group);
      }
      low = quality === "basse";
      post?.dispose();
      post = low ? null : new PostFx(renderer);
      if (post) post.setSize(W, H), post.shade.set(...amb.shade);
      return ready;
    },
    get def(): MapDef {
      return def;
    },
    get light(): Light {
      return light;
    },
    renderer, scene, camera,
    shoot(s: Shot, sec = 1): { calls: number; triangles: number; cpu: number } {
      const lamps = new Uint8Array(def.lamps.length);
      if (s.lamps === "toutes") lamps.fill(1);
      else if (s.lamps !== "aucune") for (const i of s.lamps) lamps[i] = 1;
      const state: LightState = { lamps, torches: s.torches ?? [], flashes: s.flashes ?? [] };
      const from: [number, number, number] = [...s.from];
      if (s.anchor) {
        const [ax, ay, az] = s.anchor;
        const d = Math.hypot(from[0] - ax, from[1] - ay, from[2] - az);
        const k = Math.max(0.3, space.ray(ax, ay, az, ...from, false) - 0.25) / d;
        if (k < 1) for (let i = 0; i < 3; i++) from[i] = s.anchor[i]! + (from[i]! - s.anchor[i]!) * k;
      }
      camera.position.set(from[0], from[2], -from[1]);
      camera.fov = s.fov ?? 60;
      camera.updateProjectionMatrix();
      camera.lookAt(s.to[0], s.to[2], -s.to[1]);
      figs.begin();
      people?.begin();
      s.bodies?.forEach((b, i) => {
        const a = new Animator(b.real && trueRig ? trueRig : rig);
        if (b.toy) {
          a.upper(b.hold ?? "long_tenu", { fade: 0.01 });
          for (let k = 0; k < 3; k++) a.update(0.05);
          figs.put(i, a);
          for (const who of [low ? "tireur_bas" : "tireur", "fusil"]) figs.show(who, i, pose(m, b.x, b.y, b.z, b.dir), color.setHex(b.color ?? 0xb8442e), 1, b.vis ?? 1);
          return;
        }
        if (b.real && people) {
          if (b.pose) a.play(b.pose, { fade: 0, at: 0.2 });
          a.upper(b.hold ?? "long_tenu", { fade: 0.01 });
          for (let k = 0; k < 3; k++) a.update(0.05);
          people.put(i, a);
          for (const who of ["tireur", "fusil"]) people.show(persoNode(who, b.real), i, pose(m, b.x, b.y, b.z, b.dir), color.setHex(b.color ?? 0xb8442e), 1, b.vis ?? 1);
          return;
        }
        if (b.pose) a.play(b.pose, { fade: 0, at: 0.2 });
        a.upper(b.guard ? "torch" : null, { fade: 0.01 });
        a.update(0.05);
        a.update(0.05);
        figs.put(i, a);
        const kind = b.guard ? "vigile" : "voleur";
        figs.show(low ? `${kind}_bas` : kind, i, pose(m, b.x, b.y, b.z, b.dir), color.setHex(b.color ?? 0xd96542), 1, b.vis ?? 1);
      });
      figs.end();
      people?.end();
      const t = performance.now();
      renderer.info.reset();
      light.frame(renderer, state, { x: s.from[0], y: s.from[1], z: s.from[2] - 1, night: s.night ?? 0 }, sec);
      if (post) post.render(scene, camera);
      else renderer.render(scene, camera);
      return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, cpu: performance.now() - t };
    },
  };
  (window as unknown as { __lumiere: typeof api }).__lumiere = api;
}

