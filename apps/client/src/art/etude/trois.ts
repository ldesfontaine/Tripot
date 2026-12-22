import * as THREE from "three";
import { Animator, Figures } from "../../games/common/models/figures.js";
import { loadModel, loadRig, type Anchor } from "../../games/common/models/glb.js";
import { dressMaterial } from "../../games/common/models/material.js";
import { PostFx } from "../../games/common/three/postfx.js";
import { AMBIANCES } from "../../games/theheist/ambiance.js";
import { bakeOpen } from "../../games/theheist/light/openness.js";
import { Shadows } from "../../games/theheist/light/shadows.js";
import { pose } from "../../games/theheist/objects.js";
import { Light, bakeSome, placeMaterial } from "../../games/theheist/place.js";
import { PROPS, fieldOf } from "@tripot/shared/theheist";
import { BOITE, JOUEUR, LAMPES, MEUBLES, VUE, VUES, coin, cuit, espace, lieuActuel, lieuRealiste, lumiere, type Etat } from "./coin.js";
import { compte, type Compte } from "./compteur.js";
import { decalques } from "./decalques.js";
import { charge, tables, type Feuilles } from "./feuilles.js";
import { FRAG, POSE_FRAG, POSE_VERT, VERT } from "./matiere.glsl.js";
import type { Choix, Moteur } from "./moteur.js";
import { pieces, proportions, type Piece } from "./pieces.js";

/*
 * Étude 3D : le coin de casino avec Three.js et le moteur de lumière du jeu, tel quel. `realiste: false` reprend les matières
 * et les modèles d'aujourd'hui, sans une ligne changée ; `realiste: true` y met la matière de matiere.glsl.ts.
 */

const G3 = { glslVersion: THREE.GLSL3 } as const;
const u = <T>(value: T): { value: T } => ({ value });
const M = new THREE.Matrix4();

function geometrie(p: Piece): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(p.position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(p.normal, 4, true));
  g.setAttribute("aCol", new THREE.BufferAttribute(p.aCol, 4, true));
  g.setAttribute("aM", new THREE.BufferAttribute(p.aM, 4, true));
  if (p.skinIndex) g.setAttribute("skinIndex", new THREE.BufferAttribute(p.skinIndex, 4)), g.setAttribute("skinWeight", new THREE.BufferAttribute(p.skinWeight!, 4, true));
  g.setIndex(new THREE.BufferAttribute(p.index, 1));
  g.computeBoundingSphere();
  return g;
}

/** Les deux textures à étages, avec leurs tailles déjà calculées. */
function textures(f: Feuilles): [THREE.Texture, THREE.Texture] {
  return (["relief", "grain"] as const).map((k) => {
    const mips = f.etages.map((e) => ({ data: e[k], width: e.cote, height: e.cote }));
    let t: THREE.Texture;
    if (f.compressees) t = new THREE.CompressedArrayTexture(mips, f.cote, f.cote, f.couches, THREE.RED_GREEN_RGTC2_Format);
    else {
      const d = new THREE.DataArrayTexture(f.etages[0]![k], f.cote, f.cote, f.couches);
      d.format = THREE.RGFormat;
      d.mipmaps = mips;
      d.unpackAlignment = 1;
      t = d;
    }
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = false;
    t.needsUpdate = true;
    return t;
  }) as [THREE.Texture, THREE.Texture];
}

export async function trois(canvas: HTMLCanvasElement, o: Choix): Promise<Moteur> {
  const gl = canvas.getContext("webgl2", { antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: true })!;
  const c = compte(gl);
  const ouverture: Record<string, number> = {};
  const chrono = <T>(nom: string, f: () => T): T => {
    const t = performance.now();
    const r = f();
    ouverture[nom] = (ouverture[nom] ?? 0) + performance.now() - t;
    return r;
  };
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const amb = AMBIANCES.casino;
  scene.background = new THREE.Color(amb.back);
  scene.fog = new THREE.Fog(amb.fog[0], amb.fog[1], amb.fog[2]);
  const camera = new THREE.PerspectiveCamera(VUE.fov, 1, 0.08, 60);
  camera.position.set(VUE.de[0], VUE.de[2], -VUE.de[1]);
  camera.lookAt(VUE.vers[0], VUE.vers[2], -VUE.vers[1]);

  // La lumière du jeu. Le casino entier se calcule d'abord, faute de pouvoir l'éviter sans toucher au jeu : on le compte à part.
  chrono("casino entier (hors étude)", () => bakeSome("casino", Infinity, true));
  const def = coin();
  chrono("lumière", () => (cuit(def), bakeOpen(def, null)));
  const light = chrono("lumière", () => new Light(def));
  light.detail(o.haut ? "haute" : "basse");
  const lieu = espace(def);
  light.air.group.remove(light.shadows.group);
  const ombres = new Shadows(def, lieu, fieldOf(def), light.internals.patches, light.uniforms, light.internals.masks);
  (light as { shadows: Shadows }).shadows = ombres;
  light.air.group.add(ombres.group);
  scene.add(light.air.group);

  const rig = await loadRig("theheist/animations");
  const figs = new Figures(rig, 4);
  const anime = new Animator(rig);
  const teinte = new THREE.Color(JOUEUR.couleur);
  const post = o.haut ? new PostFx(renderer) : null;
  post?.shade.set(...amb.shade);
  if (post && o.realiste) {
    // Le lieu assombrit déjà ses angles (openness.ts) : l'occlusion à l'écran ne fait plus que souligner les contacts.
    post.shade.lerp(new THREE.Vector3(1, 1, 1), 0.5);
    // Étalonnage : un peu de contraste au milieu, ombres à peine bleues, lumières à peine chaudes. Posé après la courbe du jeu.
    const fin = (post as unknown as { mats: { final: THREE.ShaderMaterial } }).mats.final;
    fin.fragmentShader = fin.fragmentShader.replace("col = srgb(neutral(col * exposure));", `col = srgb(neutral(col * exposure));
      { float l = dot(col, vec3(0.3, 0.59, 0.11)); vec3 s = col * col * (3.0 - 2.0 * col); col = mix(col, s, 0.22); col = mix(vec3(l), col, 0.93); col += mix(vec3(-0.008, 0.0, 0.014), vec3(0.012, 0.004, -0.010), smoothstep(0.05, 0.7, l)); }`).replace("dot(q, q) * 0.55", "dot(q, q) * 0.42");
  }

  const libere: { dispose(): void }[] = [];
  let points = new Map<string, Anchor>();
  let corps = "tireur";
  const lueurs: { value: number }[] = LAMPES.map(() => u(1));
  let sonde: (() => void) | null = null;
  let expo: { value: number } | null = null;
  let oeil: { value: THREE.Vector3 } | null = null;

  // Ce qui arrête une torche, comme dans le jeu : la table est un volume du lieu, chaises et vases sont des objets.
  const rien = new THREE.InstancedMesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial(), 1);
  const formes: { mesh: THREE.InstancedMesh }[] = PROPS.map(() => ({ mesh: rien }));
  const porte: [number, THREE.Matrix4][] = [];
  const meubles = new THREE.Group();
  scene.add(meubles);
  const instances = (g: THREE.BufferGeometry, mat: THREE.Material, id: string): void => {
    const places = MEUBLES.filter((x) => x.id === id);
    const mesh = new THREE.InstancedMesh(g, mat, places.length);
    places.forEach((x, i) => mesh.setMatrixAt(i, pose(M, x.x, x.y, x.z, x.dir)));
    mesh.frustumCulled = false;
    meubles.add(mesh);
    const k = PROPS.findIndex((q) => q.id === id);
    if (k >= 0) formes[k] = { mesh }, places.forEach((x) => porte.push([k, pose(new THREE.Matrix4(), x.x, x.y, 0, x.dir)]));
  };
  const ids = [...new Set(MEUBLES.map((x) => x.id))].filter((id) => o.realiste || id !== "coffret");

  if (!o.realiste) {
    const g = new THREE.BufferGeometry();
    for (const [k, v] of Object.entries(lieuActuel())) g.setAttribute(k, new THREE.BufferAttribute(v.a, v.n));
    const fixe = new THREE.Mesh(g, placeMaterial(light, { still: true }));
    fixe.frustumCulled = false;
    scene.add(fixe);
    const mat = dressMaterial(placeMaterial(light, { bulbs: true }));
    for (const id of ids) instances((await loadModel(`theheist/${id}`)).parts.values().next().value!, mat, id);
    const chair = dressMaterial(placeMaterial(light, { body: true }), { skin: figs, allume: true });
    const m = await loadModel("theheist/tireur");
    points = m.points;
    corps = o.haut ? "tireur" : "tireur_bas";
    for (const [nom, geo] of m.parts) figs.add(nom, geo, chair);
    ouverture["octets"] = performance.getEntriesByType("resource").filter((r) => r.name.includes("/models/")).reduce((s, r) => s + (r as PerformanceResourceTiming).encodedBodySize, 0);
  } else {
    const blocs = o.blocs !== false && !!gl.getExtension("EXT_texture_compression_rgtc");
    const [f, ...lus] = await Promise.all([charge(o.feuilles ?? (o.haut ? 1024 : 512), blocs, o.bois), ...ids.map((id) => pieces(id)), pieces("tireur")]);
    ouverture["images décodées"] = f.decode;
    ouverture["images compressées"] = f.compresse;
    ouverture["octets"] = f.poids + lus.reduce((s, p) => s + p.octets, 0);
    const [relief, grain] = textures(f);
    relief.anisotropy = grain.anisotropy = o.haut ? 8 : 2;
    libere.push(relief, grain);
    const t = tables(o.bois);
    const cube = new THREE.WebGLCubeRenderTarget(o.haut ? 256 : 128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    const vide = new THREE.WebGLCubeRenderTarget(1, { type: THREE.HalfFloatType });
    libere.push(cube, vide);
    expo = u(1);
    oeil = u(camera.position.clone());
    const vec = <V>(a: Float32Array, n: number, f: (...q: number[]) => V): V[] => Array.from({ length: a.length / n }, (_, i) => f(...a.subarray(i * n, i * n + n)));
    const communs = {
      ...light.uniforms, uRelief: u(relief), uGrain: u(grain), uM0: u(vec(t.m0, 4, (a, b, d, e) => new THREE.Vector4(a, b, d, e))), uM1: u(vec(t.m1, 4, (a, b, d, e) => new THREE.Vector4(a, b, d, e))),
      uBas: u(vec(t.bas, 3, (a, b, d) => new THREE.Vector3(a, b, d))), uHaut: u(vec(t.haut, 3, (a, b, d) => new THREE.Vector3(a, b, d))),
      uSonde: u(cube.texture as THREE.Texture), uSondeAt: u(new THREE.Vector3(...BOITE.sonde)), uBoite0: u(new THREE.Vector3(...BOITE.min)), uBoite1: u(new THREE.Vector3(...BOITE.max)), uSondeMip: u(Math.log2(cube.width)),
      uOeil: oeil, uBrume: u(new THREE.Color(amb.fog[0])), uLoin: u(new THREE.Vector2(amb.fog[1], amb.fog[2])), uLisere: u(new THREE.Color(amb.rim)), uExpo: expo, uReflets: u(1), uBones: figs.texture,
    };
    const matiere = (d: Record<string, string>, lueur?: { value: number }): THREE.ShaderMaterial => {
      const m = new THREE.ShaderMaterial({
        ...G3, uniforms: { ...communs, uAllume: lueur ?? u(1) }, side: THREE.DoubleSide,
        defines: { SORTIE: "gl_FragColor", VUE: "projectionMatrix * viewMatrix", ECART: "0.12", ...(o.haut ? { FIN: "" } : { DIRECT: "" }), ...d },
        vertexShader: `attribute vec4 aCol; attribute vec4 aM;\n#ifdef OS\nattribute float row; attribute vec4 skinIndex; attribute vec4 skinWeight;\n#endif\n${VERT}`,
        fragmentShader: `layout(location = 0) out highp vec4 pc_sortie;\n#undef SORTIE\n#define SORTIE pc_sortie\nuniform float uAllume;\n${FRAG.replace("+ vTeinte.rgb * vLueur", "+ vTeinte.rgb * vLueur * (0.04 + 0.96 * uAllume)")}`.replace("faceDirection()", "(gl_FrontFacing ? 1.0 : -1.0)"),
      });
      libere.push(m);
      return m;
    };
    const { lieu: murs, lampes } = chrono("géométrie", lieuRealiste);
    const pleine = (p: Piece, mat: THREE.Material): void => {
      const mesh = new THREE.Mesh(geometrie(p), mat);
      mesh.frustumCulled = false;
      scene.add(mesh);
    };
    pleine(murs, matiere({ ECART: "0.3" }));
    lampes.forEach((p, i) => pleine(p, matiere({}, lueurs[i]!)));
    const objets = matiere({ INSTANCES: "" });
    const cran = o.haut ? "haut" : "bas";
    ids.forEach((id, i) => instances(geometrie(lus[i]!.parts.get(cran)!), objets, id));
    const perso = lus.at(-1)!.parts;
    const tete = rig.names.indexOf("tete");
    proportions(perso.get("haut")!, tete, 0.80), proportions(perso.get("bas")!, tete, 0.80);
    const chair = matiere({ INSTANCES: "", TEINTES: "", OS: "", CORPS: "" });
    figs.add("corps", geometrie(perso.get(cran)!), chair);
    figs.add("fusil", geometrie(perso.get("fusil")!), chair);
    corps = "corps";
    points = (await loadModel("theheist/tireur")).points;
    // L'ombre qui pose les meubles.
    const carre = new THREE.InstancedBufferGeometry();
    carre.setAttribute("position", new THREE.BufferAttribute(Float32Array.from([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]), 3));
    carre.setIndex([0, 1, 2, 2, 1, 3]);
    const poses = [...MEUBLES.map((x) => ({ at: [x.x, x.y, x.z, x.dir + Math.PI / 2], t: x.sol })), { at: [JOUEUR.x, JOUEUR.y, 0, JOUEUR.dir], t: [0.16, 0.16, 0.3, 1] }];
    carre.setAttribute("aCentre", new THREE.InstancedBufferAttribute(Float32Array.from(poses.flatMap((p) => p.at)), 4));
    carre.setAttribute("aTaille", new THREE.InstancedBufferAttribute(Float32Array.from(poses.flatMap((p) => [...p.t])), 4));
    carre.instanceCount = poses.length;
    const force = Array.from({ length: 4 }, () => 0);
    const sol = new THREE.Mesh(carre, new THREE.ShaderMaterial({
      ...G3, transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor,
      uniforms: { ...light.uniforms, uLampe: u(Array.from({ length: 4 }, (_, i) => { const l = LAMPES[i]; return l ? new THREE.Vector4(l.x, l.y, l.z, l.r) : new THREE.Vector4(); })), uForce: u(force) },
      defines: { SORTIE: "pc_sortie", VUE: "projectionMatrix * viewMatrix" },
      vertexShader: `attribute vec4 aCentre; attribute vec4 aTaille;\n${POSE_VERT}`, fragmentShader: `layout(location = 0) out highp vec4 pc_sortie;\n${POSE_FRAG}`,
    }));
    sol.frustumCulled = false;
    sol.renderOrder = 1;
    scene.add(sol);
    const salissures = decalques();
    scene.add(salissures);
    libere.push((salissures.material as THREE.ShaderMaterial).uniforms.t!.value as THREE.Texture);
    // La sonde : le lieu vu de son centre, lampes allumées, une fois pour toutes. Sa force ne compte pas, on la rapporte à la lumière reçue.
    sonde = () => {
      const s = lumiere("allumee");
      light.settle(s);
      light.frame(renderer, camera, s, { x: 4, y: 4, z: 0, night: 0 }, 1);
      communs.uSonde.value = vide.texture;
      communs.uReflets.value = 0;
      // Les murs seuls : un meuble tout proche de la sonde se refléterait partout en géant.
      figs.group.visible = light.air.group.visible = meubles.visible = sol.visible = false;
      const six = new THREE.CubeCamera(0.05, 20, cube);
      six.position.set(...BOITE.sonde);
      const tm = renderer.toneMapping;
      renderer.toneMapping = THREE.NoToneMapping;
      // Une exposition négative demande la lumière brute : aucun programme n'est compilé en plus.
      expo!.value = -1;
      const yeux = oeil!.value.clone();
      oeil!.value.set(...BOITE.sonde);
      six.update(renderer, scene);
      oeil!.value.copy(yeux);
      expo!.value = 1;
      renderer.toneMapping = tm;
      communs.uSonde.value = cube.texture;
      communs.uReflets.value = 1;
      figs.group.visible = light.air.group.visible = meubles.visible = sol.visible = true;
    };
    lueurs.forEach((l, i) => (force[i] = LAMPES[i]!.power, void l));
    const suit = (): void => light.level.forEach((v, i) => ((lueurs[i]!.value = v), (force[i] = v * LAMPES[i]!.power)));
    sol.onBeforeRender = suit;
  }
  scene.add(figs.group);
  light.maps.props(formes);
  light.bodies(figs);

  let actuel: Etat = "allumee";
  const at = new THREE.Vector3();
  const vers = new THREE.Vector3();
  const moteur: Moteur = {
    nom: `Three.js, ${o.realiste ? "réaliste" : "actuel"}, cran ${o.haut ? "haut" : "bas"}`, gl, compte: c, ouverture,
    taille(w, h) {
      renderer.setPixelRatio(1);
      renderer.setSize(w, h, false);
      post?.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    etat(e) {
      actuel = e;
      light.settle(lumiere(e));
    },
    image(t, dt) {
      const s = lumiere(actuel, actuel === "torche" ? Math.sin(t * 0.7) * 0.22 : 0);
      anime.upper("long_tenu");
      anime.lookPitch = 0.05;
      anime.update(dt, 0);
      figs.begin();
      figs.put(0, anime);
      pose(M, JOUEUR.x, JOUEUR.y, 0, JOUEUR.dir + (s.torches[0] ? s.torches[0].yaw - JOUEUR.dir : 0));
      figs.show(corps, 0, M, teinte, s.torches.length ? 1 : 0);
      figs.show("fusil", 0, M, teinte, s.torches.length ? 1 : 0);
      figs.end();
      const bout = points.get("bout_lampe");
      if (bout && s.torches.length) figs.point(0, bout, at, vers), light.lens(0, at.applyMatrix4(M));
      for (const [k, m] of porte) light.maps.cast(k, m);
      light.frame(renderer, camera, s, { x: JOUEUR.x, y: JOUEUR.y, z: 0, night: 0 }, dt);
      if (expo) expo.value = light.eye.exposure;
      if (post) post.render(scene, camera);
      else renderer.render(scene, camera);
    },
    vue(nom) {
      const v = VUES[nom]!;
      camera.position.set(v.de[0], v.de[2], -v.de[1]);
      camera.lookAt(v.vers[0], v.vers[2], -v.vers[1]);
      camera.fov = v.fov;
      camera.updateProjectionMatrix();
      oeil?.value.copy(camera.position);
    },
    dispose() {
      for (const x of libere) x.dispose();
      scene.traverse((x) => { const q = x as THREE.Mesh; if (q.isMesh) q.geometry.dispose(), [q.material].flat().forEach((y) => y.dispose()); });
      figs.dispose();
      light.dispose();
      post?.dispose();
      renderer.dispose();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
  moteur.taille(canvas.width || 1280, canvas.height || 720);
  if (sonde) chrono("sonde de reflets", sonde), gl.finish();
  moteur.etat("allumee");
  chrono("première image", () => (moteur.image(0, 0.016), gl.finish()));
  return moteur;
}
export type { Compte };
