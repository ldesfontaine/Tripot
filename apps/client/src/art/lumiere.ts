import * as THREE from "three";
import { LIT, Rng, cone, dress, fieldOf, gridsOf, loadMap, type Flash, type LightState, type MapDef, type MapId, type Space, type Thing, type Torch } from "@tripot/shared/theheist";
import { Animator, Figures } from "../games/common/models/figures.js";
import { loadModel, loadRig } from "../games/common/models/glb.js";
import { dressMaterial } from "../games/common/models/material.js";
import { persoImages, persoNode, type PersoQuality } from "../games/common/models/perso.js";
import { PostFx, VERT } from "../games/common/three/postfx.js";
import { hazeMaterial } from "../games/theheist/light/haze.js";
import { AMBIANCES, type Night } from "../games/theheist/ambiance.js";
import { disposeBackdrop, loadBackdrop, type Backdrop } from "../games/theheist/fonds.js";
import { Objects, pose } from "../games/theheist/objects.js";
import { Surface } from "../games/common/matter/surface.js";
import { HUSH, Nightfall } from "../games/theheist/light/night.js";
import { ROOMS, SHEETS_OF } from "../games/theheist/matters.js";
import { LIGHT_PARS, TORCHES } from "../games/theheist/light/shader.js";
import { Light, MINE, MINE_LIT, bakeSome, buildPlace, placeMaterial } from "../games/theheist/place.js";
import { newRoom } from "../games/theheist/salle/plan.js";
import { Salle } from "../games/theheist/salle/salle.js";

/*
 * Studio de lumière (lumiere.html, absente du site) : un lieu, ses objets et des personnages, sans partie ni réseau. Il sert à
 * régler ambiance.ts et à photographier l'éclairage. Tout passe par window.__lumiere, que pilotent les scripts.
 */

const GUNS = { tireur: ["fusil", "long_tenu"], costaud: ["canon", "court_tenu"], technicien: ["pistolet", "pistolet_tenu"], ombre: ["matraque", ""] } as const;
export type Who = keyof typeof GUNS;
const CREW = Object.keys(GUNS) as Who[];

export interface Body {
  x: number;
  y: number;
  z: number;
  /** Regard, en radians. */
  dir: number;
  guard?: boolean;
  /** Fondu d'apparition, de 0 à 1. */
  vis?: number;
  /** Sa lampe, de 0 à 1. */
  lit?: number;
  pose?: string;
  color?: number;
  /** Le personnage réaliste, à cette finesse. `hold` : ce que font ses bras. */
  real?: PersoQuality;
  hold?: string;
  /** Une classe du jeu : le corps jouet avec `toy`, sinon le réaliste. */
  who?: Who;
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
  /** Le premier corps est le mien ; le serveur me juge éclairé (1) ou non (0). */
  mine?: number;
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
  let surface: Surface | null = null;
  let nightfall: Nightfall | null = null;
  let salle: Salle | null = null;
  let props: Thing[] = [];
  /** Les objets du lieu, à redonner à chaque image à la carte d'ombres. */
  const casting = (): void => props.forEach((o) => light.cast(o.k, pose(m, o.x, o.y, o.z, o.dir)));
  let lieu!: THREE.Group;
  let things!: THREE.Group;
  let back: Backdrop | null = null;
  const rig = await loadRig("theheist/animations");
  const trueRig = await loadRig("theheist/animations_vrai").catch(() => null);
  let people: Figures | null = null;
  const color = new THREE.Color();
  const m = new THREE.Matrix4();

  const api = {
    /** Ouvre un lieu. `night` remplace des réglages d'ambiance.ts, le temps de l'essai. */
    async open(id: MapId, small: boolean, quality: "haute" | "moyenne" | "basse", night: Partial<Night> = {}, matter: Light["matter"] & { torch?: number; sight?: Light["sight"] } = {}, seed = 7): Promise<number> {
      if (back) disposeBackdrop(back), (back = null);
      scene.clear();
      Object.assign(AMBIANCES[id].night, night);
      const t = performance.now();
      const place = loadMap(id, small);
      ({ def, space } = place);
      bakeSome(id, Infinity, small);
      light = new Light(def);
      light.matter = matter;
      light.torch = matter.torch ?? 0;
      if (matter.sight) light.sight = matter.sight;
      // Les matières du jeu, sauf si on demande celles d'avant (?anciennes).
      surface?.dispose();
      nightfall?.dispose();
      surface = nightfall = null;
      if (!location.search.includes("anciennes") && HUSH[id]) {
        surface = new Surface(renderer, SHEETS_OF[id]);
        await surface.load(quality === "haute" ? 1024 : 512);
        nightfall = new Nightfall(def, HUSH[id]!);
        light.surface = { ...surface.uniforms, ...nightfall.uniforms };
      }
      light.detail(quality);
      const ready = performance.now() - t;
      const amb = AMBIANCES[id];
      const objects = new Objects(light);
      const built = buildPlace(def, place.space, light, objects.material);
      lieu = built.group;
      salle?.dispose();
      salle = null;
      if (light.surface && newRoom(id)) {
        salle = new Salle(renderer, light);
        salle.setLow(quality === "basse");
        await salle.load(scene, camera, quality === "haute" ? 1024 : 512);
        lieu.add(salle.group, salle.roof, ...(salle.crown ? [salle.crown] : []));
        built.roomReady(salle.train);
      }
      things = objects.group;
      scene.add(lieu, things);
      scene.background = new THREE.Color(amb.back);
      // Les immeubles du fond, comme dans stage.ts.
      const { sky, ground, moon } = amb.night;
      const hemi = new THREE.HemisphereLight(new THREE.Color(sky[0]).multiplyScalar(sky[1]), new THREE.Color(ground[0]).multiplyScalar(ground[1]), Math.PI);
      const far = new THREE.DirectionalLight(moon?.color ?? 0, (moon?.power ?? 0) * Math.PI);
      if (moon) far.position.set(moon.from[0], moon.from[2], -moon.from[1]);
      scene.add(hemi, far);
      scene.fog = new THREE.Fog(amb.fog[0], amb.fog[1], amb.fog[2]);
      await objects.load();
      objects.begin();
      props = dress(id, small, new Rng(seed));
      for (const o of props) objects.add(o.k, pose(m, o.x, o.y, o.z, o.dir));
      objects.end();
      back = await loadBackdrop(id, objects.material, quality === "basse");
      scene.add(back.group, back.roofs);
      figs = new Figures(rig, 8);
      const mat = dressMaterial(placeMaterial(light, { body: true }), { skin: figs });
      for (const n of ["voleur", "vigile", ...CREW]) for (const [name, geo] of (await loadModel(`theheist/${n}`)).parts) figs.add(name, geo, mat);
      light.bodies(figs);
      scene.add(figs.group);
      people = null;
      if (trueRig) {
        people = new Figures(trueRig, 8);
        for (const id of CREW) {
          const { parts } = await loadModel(`theheist/${id}_vrai`);
          for (const who of [id, GUNS[id][0]]) for (const q of ["haut", "moyen", "bas"] as const) people.add(persoNode(who, q), parts.get(persoNode(who, q))!, dressMaterial(placeMaterial(light, { body: true, images: await persoImages(`theheist/${who}`, q) }), { skin: people }));
          people.add(`${id}_ombre`, parts.get(`${id}_ombre`)!, mat);
        }
        light.bodies(people);
        scene.add(people.group);
      }
      low = quality === "basse";
      post?.dispose();
      post = low ? null : new PostFx(renderer);
      if (post) post.setSize(W, H), post.shade.set(...amb.shade);
      const inPost = !!post && light.torch > 0;
      light.air.slices = !inPost;
      if (inPost) post!.air = hazeMaterial(light.uniforms, amb.night.haze * 1.1, VERT);
      const room = ROOMS[id];
      if (surface && room) {
        // La sonde du jeu : lampes allumées, sans objets ni personnages.
        const lamps = new Uint8Array(def.lamps.length).fill(1);
        const state: LightState = { lamps, torches: [], flashes: [] };
        const [b, at] = [room.box, room.at];
        things.visible = figs.group.visible = false;
        light.settle(state);
        light.frame(renderer, camera, state, { x: at[0], y: at[1], z: 0, night: 0 }, 0);
        surface.look(scene, { low: new THREE.Vector3(b[0], b[2], -b[4]), high: new THREE.Vector3(b[3], b[5], -b[1]), at: new THREE.Vector3(at[0], at[2], -at[1]) });
        things.visible = figs.group.visible = true;
      }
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
      MINE.value.x = s.mine === undefined ? -1 : 0;
      MINE_LIT.value = s.mine ?? -1;
      camera.position.set(from[0], from[2], -from[1]);
      camera.fov = s.fov ?? 60;
      camera.updateProjectionMatrix();
      camera.lookAt(s.to[0], s.to[2], -s.to[1]);
      figs.begin();
      people?.begin();
      s.bodies?.forEach((b, i) => {
        const a = new Animator(b.real && trueRig ? trueRig : rig);
        const id = b.who ?? "tireur";
        const [gun, hold] = GUNS[id];
        if (b.toy) {
          a.upper((b.hold ?? hold) || null, { fade: 0.01 });
          for (let k = 0; k < 3; k++) a.update(0.05);
          figs.put(i, a);
          for (const who of [low ? `${id}_bas` : id, gun]) figs.show(who, i, pose(m, b.x, b.y, b.z, b.dir), color.setHex(b.color ?? 0xb8442e), 1, b.vis ?? 1);
          return;
        }
        if (b.real && people) {
          if (b.pose) a.play(b.pose, { fade: 0, at: 0.2 });
          a.upper((b.hold ?? hold) || null, { fade: 0.01 });
          for (let k = 0; k < 3; k++) a.update(0.05);
          people.put(i, a);
          for (const who of [id, gun]) people.show(persoNode(who, b.real), i, pose(m, b.x, b.y, b.z, b.dir), color.setHex(b.color ?? 0xb8442e), b.lit ?? 1, b.vis ?? 1);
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
      casting();
      back?.update?.(sec);
      light.frame(renderer, camera, state, { x: s.from[0], y: s.from[1], z: s.from[2] - 1, night: s.night ?? 0 }, sec);
      const [contrast, tint] = nightfall?.h.grade ?? [0, 0];
      nightfall?.grade.set(post ? 0 : contrast, post ? 0 : tint);
      post?.grade.set(contrast, tint, 0);
      if (post) post.render(scene, camera);
      else renderer.render(scene, camera);
      return { calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, cpu: performance.now() - t };
    },
  };
  /** La lumière que lit la carte graphique en ces points, à côté de celle des règles. */
  const probe = (state: LightState, pts: [number, number, number][]): { image: number[]; rules: number[] } => {
    const n = 64;
    const data = new Float32Array(n * n * 4);
    pts.forEach((q, i) => data.set(q, i * 4));
    const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.FloatType);
    tex.needsUpdate = true;
    const power = new THREE.Vector3(...[0, 1, 2].map((i) => state.torches[i]?.power ?? 0));
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, depthTest: false, uniforms: { ...light.uniforms, uAt: { value: tex }, uPower: { value: power } },
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: `precision highp sampler2DShadow;
      #define AIR
      ${LIGHT_PARS}
      uniform sampler2D uAt; uniform vec3 uPower; out vec4 o;
      void main() {
        vec3 p = texelFetch(uAt, ivec2(gl_FragCoord.xy), 0).xyz;
        vec4 e; vec4 d; lampsAt(p, e, d);
        float sum = dot(e.rgb, vec3(0.3, 0.55, 0.15));
        for (int i = 0; i < ${TORCHES}; i++) {
          if (uTorchAt[i].w <= 0.0) continue;
          vec3 l = p - uTorchAt[i].xyz; float far = length(l);
          float c = coneOf(dot(l / far, uTorchTo[i].xyz), uTorchTo[i].w, far, uTorchAt[i].w);
          if (c > 0.0) sum += c * uPower[i] * torchShade(i, vec3(p.x, p.z, -p.y), vec3(0.0), far);
        }
        o = vec4(sum);
      }`,
    }));
    const target = new THREE.WebGLRenderTarget(n, n, { type: THREE.FloatType, depthBuffer: false });
    const one = new THREE.Scene().add(quad);
    // De très haut, tout le lieu à l'écran : une torche hors champ ne refait pas sa carte.
    camera.position.set(def.w / 2, 90, -def.d / 2);
    camera.fov = 60;
    camera.updateProjectionMatrix();
    camera.lookAt(def.w / 2, 0, -def.d / 2 + 0.01);
    camera.updateMatrixWorld();
    light.settle(state);
    if (things.visible) casting();
    light.frame(renderer, camera, state, { x: def.w / 2, y: def.d / 2, z: 0, night: 0 }, 1);
    renderer.setRenderTarget(target);
    renderer.render(one, new THREE.OrthographicCamera());
    renderer.setRenderTarget(null);
    const out = new Float32Array(n * n * 4);
    renderer.readRenderTargetPixels(target, 0, 0, n, n, out);
    target.dispose();
    tex.dispose();
    const field = fieldOf(def);
    return { image: pts.map((_, i) => out[i * 4]!), rules: pts.map((q) => field.at(...q, state)) };
  };
  /** Points libres tirés au sort, à plus de 28 cm d'un mur, et un état d'éclairage au hasard. */
  const gap = (runs: number, seed: number, objects: boolean): { n: number; mean: number; p99: number; flips: number; lit: number; dark: number; seen: number } => {
    const rng = new Rng(seed);
    const between = (a: number, b: number): number => a + rng.next() * (b - a);
    const free = (): [number, number, number] => {
      for (;;) {
        const q: [number, number, number] = [between(1, def.w - 1), between(1, def.d - 1), between(0.4, 5.4)];
        let ok = true;
        space.near(q[0], q[1], 0.28, (s) => void (ok &&= q[2] < s.z0 - 0.05 || q[2] > s.z1 + 0.05));
        if (ok) return q;
      }
    };
    lieu.visible = true;
    things.visible = objects;
    const gaps: number[] = [];
    let [flips, lit, dark, seen] = [0, 0, 0, 0];
    for (let r = 0; r < runs; r++) {
      const torches = [0, 1, 2].map((slot) => {
        const [x, y, z] = free();
        return { slot, x, y, z, yaw: between(-3, 3), pitch: between(-0.3, 0.2), range: slot ? 14 : 8.5, cos: Math.cos(slot ? 0.244 : 0.52), power: 1.1 };
      });
      const [x, y, z] = free();
      const state = { lamps: Uint8Array.from(def.lamps, () => (rng.next() < 0.6 ? 1 : 0)), torches, flashes: [{ x, y, z, r: 6.5, power: 1.1 }] };
      // Un point sur deux dans un faisceau : c'est là que tout se joue.
      const pts = Array.from({ length: 4096 }, (_, i): [number, number, number] => {
        if (i % 2) return free();
        for (let k = 0; k < 200; k++) {
          const t = torches[i % 3]!;
          const d = between(0.8, t.range);
          const [a, b] = [t.yaw + between(-0.5, 0.5) * (t.cos < 0.9 ? 1 : 0.5), t.pitch + between(-0.25, 0.25)];
          const q: [number, number, number] = [t.x + Math.cos(a) * d, t.y + Math.sin(a) * d, t.z + b * d];
          if (q[0] < 1 || q[1] < 1 || q[0] > def.w - 1 || q[1] > def.d - 1 || q[2] < 0.3 || q[2] > 6) continue;
          let ok = true;
          space.near(q[0], q[1], 0.28, (s) => void (ok &&= q[2] < s.z0 - 0.05 || q[2] > s.z1 + 0.05));
          if (ok) return q;
        }
        return free();
      });
      // Torches seules : combien de points du cône sont dans l'ombre, pour les règles et à l'image.
      const bare = { ...state, lamps: new Uint8Array(state.lamps.length), flashes: [] };
      const only = probe(bare, pts);
      pts.forEach((q, i) => {
        if (!torches.some((t) => { const d = Math.hypot(q[0] - t.x, q[1] - t.y, q[2] - t.z); return cone(((q[0] - t.x) * Math.cos(t.yaw) * Math.cos(t.pitch) + (q[1] - t.y) * Math.sin(t.yaw) * Math.cos(t.pitch) + (q[2] - t.z) * Math.sin(t.pitch)) / d, t.cos, d, t.range) > 0.1; })) return;
        if (only.rules[i]! < 0.01) dark++;
        if (only.image[i]! < 0.01) seen++;
      });
      const { image, rules } = probe(state, pts);
      image.forEach((v, i) => {
        gaps.push(Math.abs(v - rules[i]!));
        if (rules[i]! >= LIT) lit++;
        if (v >= LIT !== rules[i]! >= LIT) flips++;
      });
    }
    things.visible = true;
    gaps.sort((a, b) => a - b);
    return { n: gaps.length, mean: gaps.reduce((a, b) => a + b, 0) / gaps.length, p99: gaps[Math.floor(gaps.length * 0.99)]!, flips, lit, dark, seen };
  };
  /**
   * Comparaison des façons d'additionner les lampes, au pixel, sur 640 × 360 : la somme déjà faite, une carte par zone, une
   * grille par lampe. Temps du rendu logiciel de cette machine : seuls les rapports comptent.
   */
  const options = (): Record<string, number> => {
    const { masks, patches } = light.internals;
    const { slices } = gridsOf(def);
    const target = new THREE.WebGLRenderTarget(640, 360, { depthBuffer: false });
    const zones = new Set(def.lamps.map((l) => l.zone)).size;
    const head = `precision highp sampler2DShadow; precision highp sampler2DArray;
    #define AIR
    ${LIGHT_PARS}
    uniform sampler2DArray uMasks; uniform vec4 uPatch[48]; uniform vec4 uSizes[48]; uniform vec4 uTint[48]; out vec4 o;
    void main() { vec2 q = gl_FragCoord.xy / vec2(640.0, 360.0); vec3 p = vec3(q * vec2(${def.w}.0, ${def.d}.0), 0.2 + 3.0 * fract(q.x * 7.0)); vec4 e = vec4(0.0); vec4 d = vec4(0.0);`;
    const bodies: Record<string, string> = {
      vide: "o = vec4(p, 1.0); }",
      somme: "lampsAt(p, e, d); o = e + d; }",
      zones: `for (int z = 0; z < ${zones}; z++) { vec4 a; vec4 b; lampsAt(p + vec3(0.01 * float(z), 0.0, 0.0), a, b); e += a * uTint[z]; d += b * uTint[z]; } o = e + d; }`,
      lampes: `float s = sliceOf(p.z); float k = floor(s); vec2 c = p.xy * uGrid.x;
      for (int i = 0; i < ${def.lamps.length}; i++) { vec2 r = c - uPatch[i].xy; if (r.x < 0.5 || r.y < 0.5 || r.x > uSizes[i].x - 0.5 || r.y > uSizes[i].y - 0.5) continue; vec2 t = (r + uPatch[i].zw) / vec2(textureSize(uMasks, 0).xy); float a = texture(uMasks, vec3(t, k)).r; float b = texture(uMasks, vec3(t, k + 1.0)).r; float v = mix(a * a, b * b, s - k); e.rgb += uTint[i].rgb * v; d.xyz += normalize(vec3(uPatch[i].xy, 3.0) - p) * v; } o = e + d; }`,
    };
    const px = new Uint8Array(4);
    const out: Record<string, number> = { tranches: slices.n0 + slices.n1 };
    for (const [name, body] of Object.entries(bodies)) {
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, depthTest: false, vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }", fragmentShader: head + body,
        uniforms: { ...light.uniforms, uMasks: { value: masks }, uPatch: { value: Array.from({ length: 48 }, (_, i) => { const g = patches[i]; return g ? new THREE.Vector4(g.x0, g.y0, g.sx, g.sy) : new THREE.Vector4(); }) }, uSizes: { value: Array.from({ length: 48 }, (_, i) => new THREE.Vector4(patches[i]?.w ?? 0, patches[i]?.h ?? 0)) }, uTint: { value: Array.from({ length: 48 }, () => new THREE.Vector4(1, 0.9, 0.7, 1)) } },
      }));
      const one = new THREE.Scene().add(quad);
      const eye = new THREE.OrthographicCamera();
      const runs: number[] = [];
      for (let r = 0; r < 24; r++) {
        const t = performance.now();
        renderer.setRenderTarget(target);
        renderer.render(one, eye);
        renderer.readRenderTargetPixels(target, 0, 0, 1, 1, px);
        if (r > 3) runs.push(performance.now() - t);
      }
      out[name] = runs.sort((a, b) => a - b)[10]!;
    }
    // Refaire la somme, quand une lampe change.
    const runs: number[] = [];
    for (let r = 0; r < 12; r++) {
      const lamps = Uint8Array.from(def.lamps, (_, i) => (i + r) % 2);
      const t = performance.now();
      light.settle({ lamps, torches: [], flashes: [] });
      light.frame(renderer, camera, { lamps, torches: [], flashes: [] }, { x: 5, y: 5, z: 0, night: 0 }, 0.016);
      renderer.getContext().finish();
      runs.push(performance.now() - t);
    }
    out.refaire = runs.sort((a, b) => a - b)[6]!;
    renderer.setRenderTarget(null);
    target.dispose();
    return out;
  };
  /** Coût d'une image pour le processeur : six personnages, trois torches qui bougent, une lampe qui change toutes les secondes. */
  const cost = (frames: number, torches: number): Record<string, number> => {
    const anim = Array.from({ length: 6 }, () => new Animator(rig));
    const lamps = new Uint8Array(def.lamps.length).fill(1);
    const g = def.guards[0]!;
    const state = { lamps, torches: Array.from({ length: torches }, (_, slot) => ({ slot, x: 0, y: 0, z: 0, yaw: 0, pitch: -0.05, range: slot ? 8.5 : 14, cos: Math.cos(slot ? 0.52 : 0.244), power: 1.1 })), flashes: [] };
    const own: number[] = [];
    const all: number[] = [];
    let [calls, triangles] = [0, 0];
    camera.position.set(g.x - 2.5, g.z + 2, -g.y);
    for (let f = 0; f < frames; f++) {
      const t = f / 60;
      const which = Math.floor(f / 60) % lamps.length;
      if (f % 60 === 59) lamps[which] = lamps[which] ? 0 : 1;
      figs.begin();
      for (let i = 0; i < 6; i++) {
        const a = anim[i]!;
        const [x, y, dir] = [g.x + 2 + (i % 3) * 1.6, g.y + (i > 2 ? 2 : -1) + Math.sin(t + i) * 0.5, t + i];
        a.update(1 / 60, 3);
        figs.put(i, a);
        figs.show(low ? "voleur_bas" : "voleur", i, pose(m, x, y, g.z, dir), color);
        const torch = state.torches[i];
        if (torch) (torch.x = x), (torch.y = y), (torch.z = g.z + 1.4), (torch.yaw = Math.sin(t * 0.7 + i) * 1.2);
      }
      figs.end();
      camera.lookAt(g.x + 4, g.z + 1.2, -(g.y + Math.sin(t * 0.5) * 3));
      camera.updateMatrixWorld();
      renderer.info.reset();
      const a = performance.now();
      casting();
      light.frame(renderer, camera, state, { x: g.x, y: g.y, z: g.z, night: 0 }, 1 / 60);
      const b = performance.now();
      if (post) post.render(scene, camera);
      else renderer.render(scene, camera);
      if (f < 30) continue;
      own.push(b - a);
      all.push(performance.now() - a);
      calls = Math.max(calls, renderer.info.render.calls);
      triangles = Math.max(triangles, renderer.info.render.triangles);
    }
    const at = (l: number[], k: number): number => l.sort((p, q) => p - q)[Math.floor(l.length * k)]!;
    return { eclairage: at(own, 0.5), eclairage95: at(own, 0.95), image: at(all, 0.5), image95: at(all, 0.95), appels: calls, triangles, textures: renderer.info.memory.textures, programmes: renderer.info.programs?.length ?? 0 };
  };
  /** Temps du rendu logiciel d'une image, scène en place : pour comparer deux matières, jamais pour prédire une vraie carte. */
  const paint = (s: Shot, n = 14): number => {
    const px = new Uint8Array(4);
    const gl = renderer.getContext();
    const runs: number[] = [];
    for (let i = 0; i < n; i++) {
      const t = performance.now();
      api.shoot(s);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
      if (i > 3) runs.push(performance.now() - t);
    }
    return runs.sort((a, b) => a - b)[Math.floor(runs.length / 4)]!;
  };
  /**
   * Le sol dit-il la même chose que les règles ? Des places où l'on tient debout, vues comme en jeu : la clarté du sol à l'écran,
   * à côté de la lumière que les règles donnent à qui s'y tient. `night` : la vision de nuit de celui qui regarde.
   */
  const floors = (step: number, night: number): { x: number; y: number; z: number; rule: number; seen: number }[] => {
    const lamps = new Uint8Array(def.lamps.length).fill(1);
    const field = fieldOf(def);
    const state: LightState = { lamps, torches: [], flashes: [] };
    const out: { x: number; y: number; z: number; rule: number; seen: number }[] = [];
    const gl = renderer.getContext();
    const [w, h] = [Math.max(4, Math.round(W * 0.06)), Math.max(4, Math.round(H * 0.06))];
    const px = new Uint8Array(w * h * 4);
    things.visible = false;
    for (let x = 1; x < def.w - 1; x += step)
      for (let y = 1; y < def.d - 1; y += step) {
        const z = space.groundAt(x, y, 1.3, 0.1);
        let ok = true;
        space.near(x, y, 0.35, (s) => void (ok &&= z + 1.7 < s.z0 || z + 0.1 > s.z1));
        if (!ok) continue;
        // De l'épaule de quelqu'un, à deux mètres et demi, là où rien ne s'interpose.
        let from: [number, number, number] | null = null;
        for (let k = 0; k < 8 && !from; k++) {
          const e: [number, number, number] = [x + Math.cos(k * 0.785) * 1.9, y + Math.sin(k * 0.785) * 1.9, z + 1.7];
          if (space.sees(x, y, z + 0.06, ...e)) from = e;
        }
        if (!from) continue;
        api.shoot({ from, to: [x, y, z], fov: 50, lamps: "toutes", night });
        gl.readPixels((W - w) >> 1, (H - h) >> 1, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
        let sum = 0;
        for (let i = 0; i < px.length; i += 4) sum += 0.2126 * (px[i]! / 255) ** 2.2 + 0.7152 * (px[i + 1]! / 255) ** 2.2 + 0.0722 * (px[i + 2]! / 255) ** 2.2;
        out.push({ x, y, z, rule: Math.max(field.at(x, y, z + 1.36, state), field.at(x, y, z + 0.6, state)), seen: sum / (px.length / 4) });
      }
    things.visible = true;
    return out;
  };
  /**
   * Même question pour tout ce qui entoure un joueur : murs, meubles, plafond et sol à moins de cinq mètres de lui, vus par sa caméra
   * dans quatre directions. `seen` : la clarté médiane de cet entourage.
   */
  const around = (step: number, night: number): { x: number; y: number; z: number; rule: number; seen: number }[] => {
    const lamps = new Uint8Array(def.lamps.length).fill(1);
    const field = fieldOf(def);
    const state: LightState = { lamps, torches: [], flashes: [] };
    const out: { x: number; y: number; z: number; rule: number; seen: number }[] = [];
    const gl = renderer.getContext();
    const px = new Uint8Array(W * H * 4);
    const ray = new THREE.Vector3();
    for (let x = 1.2; x < def.w - 1; x += step)
      for (let y = 1.2; y < def.d - 1; y += step) {
        const z = space.groundAt(x, y, 1.3, 0.1);
        let ok = z < 1.2;
        space.near(x, y, 0.35, (s) => void (ok &&= z + 1.7 < s.z0 || z + 0.1 > s.z1));
        if (!ok) continue;
        const near: number[] = [];
        for (const yaw of [0.4, 1.97, 3.54, 5.11]) {
          const [c, n] = [Math.cos(yaw), Math.sin(yaw)];
          const from: [number, number, number] = [x - c * 2.7 + n * 0.5, y - n * 2.7 - c * 0.5, z + 1.95];
          api.shoot({ anchor: [x + n * 0.3, y - c * 0.3, z + 1.6], from, to: [from[0] + c * 4, from[1] + n * 4, from[2] - 0.6], fov: 60, lamps: "toutes", night });
          gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
          const eye = camera.position;
          for (let i = 1; i < 16; i++) for (let j = 1; j < 9; j++) {
            ray.set(i / 8 - 1, j / 4.5 - 1, 0.5).unproject(camera).sub(eye).normalize();
            const [ex, ey, ez] = [eye.x, -eye.z, eye.y];
            const [ux, uy, uz] = [ray.x, -ray.z, ray.y];
            // Sol et plafond aussi : le premier des deux, ou le volume rencontré.
            const flat = uz < 0 ? (z - ez) / uz : Number.isFinite(def.ceiling) ? (def.ceiling - ez) / uz : Infinity;
            const d = Math.min(flat, space.ray(ex, ey, ez, ex + ux * 14, ey + uy * 14, ez + uz * 14, false));
            if (!(d < 13.5) || Math.hypot(ex + ux * d - x, ey + uy * d - y, ez + uz * d - z - 1) > 5) continue;
            const k = (Math.min(H - 1, Math.round((j / 9) * H)) * W + Math.min(W - 1, Math.round((i / 16) * W))) * 4;
            near.push(0.2126 * (px[k]! / 255) ** 2.2 + 0.7152 * (px[k + 1]! / 255) ** 2.2 + 0.0722 * (px[k + 2]! / 255) ** 2.2);
          }
        }
        if (near.length < 40) continue;
        near.sort((a, b) => a - b);
        out.push({ x, y, z, rule: Math.max(field.at(x, y, z + 1.36, state), field.at(x, y, z + 0.6, state)), seen: near[near.length >> 1]! });
      }
    return out;
  };
  /** Combien de fois les tranches des faisceaux repassent sur un pixel, en moyenne sur l'image. Rien ne les cache : c'est ce que la carte calcule au pire. */
  const layers = (s: Shot): number => {
    api.shoot(s);
    const slices = light.air.group.children[0] as THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
    const was = slices.material;
    const target = new THREE.WebGLRenderTarget(W, H, { type: THREE.FloatType });
    const one = was.clone();
    one.uniforms = was.uniforms;
    one.depthTest = false;
    one.fragmentShader = "out vec4 o; void main() { o = vec4(1.0); }";
    const alone = new THREE.Scene();
    const parent = slices.parent!;
    const shown = slices.visible;
    slices.material = one;
    slices.visible = true;
    alone.add(slices);
    renderer.setRenderTarget(target);
    renderer.setClearColor(0, 0);
    renderer.clear();
    renderer.render(alone, camera);
    const px = new Float32Array(W * H * 4);
    renderer.readRenderTargetPixels(target, 0, 0, W, H, px);
    renderer.setRenderTarget(null);
    slices.material = was;
    slices.visible = shown;
    parent.children.unshift(slices);
    slices.parent = parent as THREE.Group;
    one.dispose();
    target.dispose();
    let sum = 0;
    for (let i = 0; i < px.length; i += 4) sum += px[i]!;
    return sum / (W * H);
  };
  /**
   * Ce qui se lit sur un portable ordinaire dans une pièce au jour : 250 nits au plus, et 6,4 nits de reflets sur le noir (500 lux, 4 % renvoyés). Part des
   * carreaux de 40 pixels où deux tons se distinguent, part de l'image fondue dans le noir, médiane en nits.
   */
  const daylight = (): { relief: number; black: number; median: number } => {
    const px = new Uint8Array(W * H * 4);
    const gl = renderer.getContext();
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const lin = (v: number): number => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const nits = Float32Array.from({ length: W * H }, (_, i) => 6.4 + 250 * (0.2126 * lin(px[i * 4]!) + 0.7152 * lin(px[i * 4 + 1]!) + 0.0722 * lin(px[i * 4 + 2]!)));
    let [tiles, clear] = [0, 0];
    const T = 40;
    for (let y = 0; y + T <= H; y += T) for (let x = 0; x + T <= W; x += T) {
      const v: number[] = [];
      for (let j = 0; j < T; j += 2) for (let i = 0; i < T; i += 2) v.push(nits[(y + j) * W + x + i]!);
      v.sort((a, b) => a - b);
      tiles++;
      if (v[Math.floor(v.length * 0.95)]! / v[Math.floor(v.length * 0.05)]! > 1.08) clear++;
    }
    const all = nits.slice().sort();
    return { relief: clear / tiles, black: all.filter((v) => v < 6.4 * 1.08).length / all.length, median: all[all.length >> 1]! };
  };
  /**
   * Le sol autour d'une torche ment-il ? Chaque point du sol à l'écran : sa clarté, et si un joueur debout là se verrait pour les règles. Rend les clartés des
   * endroits cachés, puis éclairés.
   */
  const truth = (s: Shot): { hidden: number[]; lit: number[] } => {
    things.visible = false;
    api.shoot({ ...s, bodies: [] });
    api.shoot({ ...s, bodies: [] });
    things.visible = true;
    const px = new Uint8Array(W * H * 4);
    const gl = renderer.getContext();
    gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const lin = (v: number): number => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const state: LightState = { lamps: new Uint8Array(def.lamps.length).fill(s.lamps === "toutes" ? 1 : 0), torches: s.torches ?? [], flashes: [] };
    const field = fieldOf(def);
    const ray = new THREE.Vector3();
    const [ex, ey, ez] = [camera.position.x, -camera.position.z, camera.position.y];
    const floor = space.groundAt(s.anchor?.[0] ?? s.to[0], s.anchor?.[1] ?? s.to[1], (s.anchor?.[2] ?? s.to[2]) - 1.3, 0.1);
    const out = { hidden: [] as number[], lit: [] as number[] };
    const N = 8;
    for (let j = N; j + N < H; j += N) for (let i = N; i + N < W; i += N) {
      ray.set((i / W) * 2 - 1, (j / H) * 2 - 1, 0.5).unproject(camera).sub(camera.position).normalize();
      const [ux, uy, uz] = [ray.x, -ray.z, ray.y];
      if (uz > -0.05) continue;
      const d = (floor + 0.02 - ez) / uz;
      const [x, y] = [ex + ux * d, ey + uy * d];
      if (d > 14 || space.ray(ex, ey, ez, x, y, floor + 0.02, false) < d - 0.05) continue;
      let sum = 0;
      for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) {
        const k = ((j + b) * W + i + a) * 4;
        sum += 0.2126 * lin(px[k]!) + 0.7152 * lin(px[k + 1]!) + 0.0722 * lin(px[k + 2]!);
      }
      (Math.max(field.at(x, y, floor + 1.36, state), field.at(x, y, floor + 0.6, state)) >= LIT ? out.lit : out.hidden).push(sum / 49);
    }
    return out;
  };
  Object.assign(api, { gap, options, cost, paint, floors, around, layers, daylight, truth });
  (window as unknown as { __lumiere: typeof api }).__lumiere = api;
}

