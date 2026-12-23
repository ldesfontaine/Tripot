// @ts-nocheck
import * as pc from "playcanvas";
import { Animator, Figures } from "../../../apps/client/src/games/common/models/figures.ts";
import { loadRig } from "../../../apps/client/src/games/common/models/glb.ts";
import { fieldOf } from "../../../packages/shared/src/games/theheist/index.ts";
import { bakeOpen } from "../../../apps/client/src/games/theheist/light/openness.ts";
import { BOITE, JOUEUR, LAMPES, MEUBLES, VUE, coin, cuit, lieuRealiste, lumiere } from "../../../apps/client/src/art/etude/coin.ts";
import { compte } from "../../../apps/client/src/art/etude/compteur.ts";
import { charge, tables } from "../../../apps/client/src/art/etude/feuilles.ts";
import { lumiereNue, torchesNues, couleur } from "../../../apps/client/src/art/etude/lumiere-nue.ts";
import { FRAG, POSE_FRAG, POSE_VERT, VERT } from "../../../apps/client/src/art/etude/matiere.glsl.ts";
import { pieces, proportions } from "../../../apps/client/src/art/etude/pieces.ts";

/*
 * Étude 3D : le même coin, dessiné par PlayCanvas. Même GLSL, mêmes octets, mêmes passes que trois.ts au cran bas : ce qui change est
 * le moteur, et lui seul. Hors du site et hors du typage : PlayCanvas n'est pas une dépendance du projet (scripts/etude/moteurs).
 */
const GL3 = "#define varying in\n#define texture2D texture\nuniform vec3 uOeil;\n#define cameraPosition uOeil\n";
const GLV = "#define attribute in\n#define varying out\n";
const S = pc;

export async function playcanvas(canvas, o) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance", preserveDrawingBuffer: true });
  const c = compte(gl);
  // Le contexte reste sans anticrénelage : PlayCanvas fait le sien, dans sa propre cible, et la recopie.
  const ouverture = {};
  const chrono = (nom, f) => { const t = performance.now(); const r = f(); ouverture[nom] = (ouverture[nom] ?? 0) + performance.now() - t; return r; };
  const device = new pc.WebglGraphicsDevice(canvas, { gl, antialias: true, alpha: false });
  const app = new pc.AppBase(canvas);
  const opts = new pc.AppOptions();
  opts.graphicsDevice = device;
  opts.componentSystems = [pc.RenderComponentSystem, pc.CameraComponentSystem];
  app.init(opts);
  app.autoRender = false;
  app.setCanvasFillMode(pc.FILLMODE_NONE);
  app.setCanvasResolution(pc.RESOLUTION_FIXED, canvas.width, canvas.height);

  const def = coin();
  chrono("lumière", () => (cuit(def), bakeOpen(def, null)));
  const rig = await loadRig("theheist/animations");
  const figs = new Figures(rig, 4);
  const anime = new Animator(rig);
  const ids = [...new Set(MEUBLES.map((x) => x.id))];
  const [f, ...lus] = await Promise.all([charge(o.feuilles ?? (o.haut ? 1024 : 512), false), ...ids.map((id) => pieces(id)), pieces("tireur")]);
  Object.assign(ouverture, { "images décodées": f.decode, "images rangées": f.compresse, octets: f.poids + lus.reduce((s, p) => s + p.octets, 0) });

  // --- Textures ---
  const etages = (k) => f.etages.map((e) => Array.from({ length: f.couches }, (_, i) => e[k].subarray((e[k].length / f.couches) * i, (e[k].length / f.couches) * (i + 1))));
  const feuille = (k) => new pc.Texture(device, { width: f.cote, height: f.cote, arrayLength: f.couches, format: pc.PIXELFORMAT_RG8, mipmaps: true, numLevels: f.etages.length, minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR, magFilter: pc.FILTER_LINEAR, addressU: pc.ADDRESS_REPEAT, addressV: pc.ADDRESS_REPEAT, anisotropy: o.haut ? 8 : 2, levels: etages(k) });
  const plate = (w, h, format, data) => new pc.Texture(device, { width: w, height: h, format, mipmaps: false, minFilter: pc.FILTER_LINEAR, magFilter: pc.FILTER_LINEAR, addressU: pc.ADDRESS_CLAMP_TO_EDGE, addressV: pc.ADDRESS_CLAMP_TO_EDGE, levels: [data] });
  const os = figs.texture.value.image;
  const bones = new pc.Texture(device, { width: os.width, height: os.height, format: pc.PIXELFORMAT_RGBA32F, mipmaps: false, minFilter: pc.FILTER_NEAREST, magFilter: pc.FILTER_NEAREST, levels: [os.data] });
  const t = tables();
  const cote = o.haut ? 256 : 128;
  const cube = new pc.Texture(device, { width: cote, height: cote, cubemap: true, format: pc.PIXELFORMAT_RGBA16F, mipmaps: true, minFilter: pc.FILTER_LINEAR_MIPMAP_LINEAR, magFilter: pc.FILTER_LINEAR });
  const vide = new pc.Texture(device, { width: 1, height: 1, cubemap: true, format: pc.PIXELFORMAT_RGBA8, mipmaps: false, levels: [Array.from({ length: 6 }, () => new Uint8Array(4))] });
  const torcheCote = o.haut ? 1024 : 512;
  const profondeur = new pc.Texture(device, { width: torcheCote * 3, height: torcheCote, format: pc.PIXELFORMAT_DEPTH, mipmaps: false, compareOnRead: true, compareFunc: pc.FUNC_LESSEQUAL, minFilter: pc.FILTER_LINEAR, magFilter: pc.FILTER_LINEAR, addressU: pc.ADDRESS_CLAMP_TO_EDGE, addressV: pc.ADDRESS_CLAMP_TO_EDGE });
  const carte = new pc.RenderTarget({ depthBuffer: profondeur });

  // --- Matières ---
  const communs = new Map();
  const mats = [];
  const pose = (nom, v) => { communs.set(nom, v); for (const m of mats) m.setParameter(nom, v); };
  const ATTR = { position: S.SEMANTIC_POSITION, normal: S.SEMANTIC_NORMAL, aCol: S.SEMANTIC_COLOR, aM: S.SEMANTIC_ATTR7 };
  const OS = { skinIndex: S.SEMANTIC_BLENDINDICES, skinWeight: S.SEMANTIC_BLENDWEIGHT };
  const INST = { ligne0: S.SEMANTIC_ATTR8, ligne1: S.SEMANTIC_ATTR9, ligne2: S.SEMANTIC_ATTR10, ligne3: S.SEMANTIC_ATTR11, teinte: S.SEMANTIC_ATTR12 };
  let n = 0;
  const matiere = (d, ombre = false) => {
    const defs = Object.entries({ SORTIE: "gl_FragColor", VUE: "matrix_viewProjection", ECART: "0.12", DIRECT: "", ...(o.haut ? { FIN: "" } : {}), ...d }).map(([k, v]) => `#define ${k} ${v}\n`).join("");
    const inst = "INSTANCES" in d;
    const squelette = "OS" in d;
    const m = new pc.ShaderMaterial({
      uniqueName: `etude${n++}`, attributes: { ...ATTR, ...(squelette ? OS : {}), ...(inst ? INST : {}) },
      vertexGLSL: `${defs}${GLV}uniform mat4 matrix_viewProjection; attribute vec3 position; attribute vec4 normal4; attribute vec4 aCol; attribute vec4 aM;
        ${squelette ? "attribute vec4 skinIndex; attribute vec4 skinWeight;" : ""}
        ${inst ? "attribute vec4 ligne0; attribute vec4 ligne1; attribute vec4 ligne2; attribute vec4 ligne3; attribute vec4 teinte;\n#define instanceMatrix mat4(ligne0, ligne1, ligne2, ligne3)\n#define instanceColor teinte\n#define row teinte.w" : ""}
        #define normal normal4.xyz\n${VERT}`.replaceAll("normal4", "vertex_normal"),
      fragmentGLSL: ombre ? `${defs}void main() { gl_FragColor = vec4(1.0); }` : `${defs}${GL3}uniform float uAllume;\n${FRAG.replace("+ vTeinte.rgb * vLueur", "+ vTeinte.rgb * vLueur * (0.04 + 0.96 * uAllume)")}`,
    });
    m.shaderDesc.attributes.vertex_normal = S.SEMANTIC_NORMAL;
    delete m.shaderDesc.attributes.normal;
    m.cull = pc.CULLFACE_NONE;
    if (ombre) (m.redWrite = m.greenWrite = m.blueWrite = m.alphaWrite = false), (m.depthBias = 4), (m.slopeDepthBias = 1.5);
    m.setParameter("uAllume", 1);
    for (const [k, v] of communs) m.setParameter(k, v);
    mats.push(m);
    m.update();
    return m;
  };
  const lampe = (s) => {
    const l = lumiereNue(def, s);
    for (const [k, v] of Object.entries(l.u)) pose(k, v);
    const [e, d] = [communs.get("uE"), communs.get("uD")];
    if (e) for (const [x, a] of [[e, l.e], [d, l.d]]) x.lock().set(a), x.unlock();
    else pose("uE", plate(l.w, l.h, pc.PIXELFORMAT_RGBA32F, l.e)), pose("uD", plate(l.w, l.h, pc.PIXELFORMAT_RGBA32F, l.d));
  };
  lampe(lumiere("allumee"));
  for (const [k, v] of Object.entries({
    uRelief: feuille("relief"), uGrain: feuille("grain"), "uKindA[0]": t.m0, "uKindB[0]": t.m1, "uKindLow[0]": t.bas, "uKindHigh[0]": t.haut, uProbe: vide, uProbeAt: Float32Array.from(BOITE.sonde), uProbeLow: Float32Array.from(BOITE.min), uProbeHigh: Float32Array.from(BOITE.max),
    uProbeK: Float32Array.of(Math.log2(cote), 0), uKeep: Float32Array.of(1, 1), uExpo: 1, uOeil: Float32Array.of(VUE.de[0], VUE.de[2], -VUE.de[1]), uBones: bones, uTorchMap: profondeur, "uTorchMat[0]": new Float32Array(48), uSoft: o.haut ? 1.1 / torcheCote : 0,
  })) pose(k, v);

  // --- Couches et caméras ---
  const couches = app.scene.layers;
  const [mondeId, ombreId] = [pc.LAYERID_WORLD, 1000];
  const ombres = new pc.Layer({ id: ombreId, name: "torche" });
  couches.insert(ombres, 0);
  const camera = new pc.Entity();
  camera.addComponent("camera", { fov: VUE.fov, nearClip: 0.08, farClip: 60, clearColor: new pc.Color(...couleur(0x140f0d)), layers: [mondeId], priority: 1, frustumCulling: true });
  camera.setPosition(VUE.de[0], VUE.de[2], -VUE.de[1]);
  camera.lookAt(VUE.vers[0], VUE.vers[2], -VUE.vers[1]);
  app.root.addChild(camera);
  const oeil = new pc.Entity();
  oeil.addComponent("camera", { fov: 30, nearClip: 0.28, farClip: 14, layers: [ombreId], priority: 0, renderTarget: carte, clearColorBuffer: false, rect: new pc.Vec4(0, 0, 1 / 3, 1), scissorRect: new pc.Vec4(0, 0, 1 / 3, 1), aspectRatioMode: pc.ASPECT_MANUAL, aspectRatio: 1, frustumCulling: false });
  app.root.addChild(oeil);

  // --- Volumes ---
  const maille = (p) => {
    const F = [{ semantic: S.SEMANTIC_POSITION, components: 3, type: pc.TYPE_FLOAT32 }, { semantic: S.SEMANTIC_NORMAL, components: 4, type: pc.TYPE_INT8, normalize: true }, { semantic: S.SEMANTIC_COLOR, components: 4, type: pc.TYPE_UINT8, normalize: true }, { semantic: S.SEMANTIC_ATTR7, components: 4, type: pc.TYPE_UINT8, normalize: true }];
    if (p.skinIndex) F.push({ semantic: S.SEMANTIC_BLENDINDICES, components: 4, type: pc.TYPE_UINT8 }, { semantic: S.SEMANTIC_BLENDWEIGHT, components: 4, type: pc.TYPE_UINT8, normalize: true });
    const format = new pc.VertexFormat(device, F);
    const buf = new ArrayBuffer(p.n * format.size);
    const [f32, u8] = [new Float32Array(buf), new Uint8Array(buf)];
    const nor = new Uint8Array(p.normal.buffer, p.normal.byteOffset, p.normal.byteLength);
    const pas = format.size;
    for (let i = 0; i < p.n; i++) {
      f32.set(p.position.subarray(i * 3, i * 3 + 3), (i * pas) / 4);
      [nor, p.aCol, p.aM, p.skinIndex, p.skinWeight].forEach((a, k) => a && u8.set(a.subarray(i * 4, i * 4 + 4), i * pas + 12 + k * 4));
    }
    const mesh = new pc.Mesh(device);
    mesh.vertexBuffer = new pc.VertexBuffer(device, format, p.n, { data: buf });
    mesh.indexBuffer[0] = new pc.IndexBuffer(device, pc.INDEXFORMAT_UINT16, p.index.length, pc.BUFFER_STATIC, p.index.slice().buffer);
    mesh.primitive[0] = { type: pc.PRIMITIVE_TRIANGLES, base: 0, count: p.index.length, indexed: true };
    mesh.aabb = new pc.BoundingBox(new pc.Vec3(4, 1.6, -4), new pc.Vec3(4, 2, 4));
    return mesh;
  };
  const F_INST = new pc.VertexFormat(device, [8, 9, 10, 11, 12].map((k) => ({ semantic: S[`SEMANTIC_ATTR${k}`], components: 4, type: pc.TYPE_FLOAT32 })));
  const cible = new Map();
  const ajoute = (mesh, mat, inst, solide) => {
    for (const [couche, m] of [[mondeId, mat], ...(solide ? [[ombreId, solide]] : [])]) {
      const mi = new pc.MeshInstance(mesh, m, new pc.GraphNode());
      if (inst) mi.setInstancing(inst), (mi.instancingCount = inst.numVertices);
      mi.cull = false;
      const e = new pc.Entity();
      e.addComponent("render", { meshInstances: [mi], layers: [couche], castShadows: false, receiveShadows: false });
      app.root.addChild(e);
      cible.set(mi, e);
    }
  };
  const rangee = (places) => {
    const a = new Float32Array(places.length * 20);
    places.forEach(([x, y, dir, r = 1, g = 1, b = 1, w = 0, z = 0], i) => {
      const [q, s] = [Math.cos(dir + Math.PI / 2), Math.sin(dir + Math.PI / 2)];
      a.set([q, 0, -s, 0, 0, 1, 0, 0, s, 0, q, 0, x, z, -y, 1, r, g, b, w], i * 20);
    });
    return a;
  };
  const tampon = (places, vif = false) => new pc.VertexBuffer(device, F_INST, places.length, { data: rangee(places).buffer, usage: vif ? pc.BUFFER_DYNAMIC : pc.BUFFER_STATIC });
  const { lieu, lampes } = chrono("géométrie", lieuRealiste);
  const plein = matiere({}, true);
  const pleinI = matiere({ INSTANCES: "" }, true);
  const pleinOs = matiere({ INSTANCES: "", OS: "" }, true);
  ajoute(maille(lieu), matiere({ ECART: "0.3" }), null, plein);
  const lueurs = lampes.map((p) => { const m = matiere({}); ajoute(maille(p), m, null, null); return m; });
  const objets = matiere({ INSTANCES: "" });
  const cran = o.haut ? "haut" : "bas";
  const meubles = [];
  ids.forEach((id, i) => {
    const avant = cible.size;
    ajoute(maille(lus[i].parts.get(cran)), objets, tampon(MEUBLES.filter((x) => x.id === id).map((x) => [x.x, x.y, x.dir, 1, 1, 1, 0, x.z])), pleinI);
    meubles.push(...[...cible.values()].slice(avant));
  });
  const perso = lus.at(-1).parts;
  proportions(perso.get(cran), rig.names.indexOf("tete"), 0.8);
  const chair = matiere({ INSTANCES: "", TEINTES: "", OS: "", CORPS: "" });
  const teinte = couleur(JOUEUR.couleur);
  const placeJ = tampon([[JOUEUR.x, JOUEUR.y, JOUEUR.dir, ...teinte, 0.99]], true);
  const avantJ = cible.size;
  ajoute(maille(perso.get(cran)), chair, placeJ, pleinOs);
  ajoute(maille(perso.get("fusil")), chair, placeJ, pleinOs);
  meubles.push(...[...cible.values()].slice(avantJ));
  // L'ombre qui pose les meubles.
  const poses = [...MEUBLES.map((x) => [x.x, x.y, x.z, x.dir + Math.PI / 2, ...x.sol]), [JOUEUR.x, JOUEUR.y, 0, JOUEUR.dir, 0.16, 0.16, 0.3, 1]];
  const fPose = new pc.VertexFormat(device, [8, 9].map((k) => ({ semantic: S[`SEMANTIC_ATTR${k}`], components: 4, type: pc.TYPE_FLOAT32 })));
  const sol = new pc.ShaderMaterial({ uniqueName: "etude-pose", attributes: { position: S.SEMANTIC_POSITION, aCentre: S.SEMANTIC_ATTR8, aTaille: S.SEMANTIC_ATTR9 },
    vertexGLSL: `${GLV}#define VUE matrix_viewProjection\nuniform mat4 matrix_viewProjection; attribute vec3 position; attribute vec4 aCentre; attribute vec4 aTaille;\n${POSE_VERT}`, fragmentGLSL: `${GL3}#define SORTIE gl_FragColor\n${POSE_FRAG}` });
  sol.blendState = new pc.BlendState(true, pc.BLENDEQUATION_ADD, pc.BLENDMODE_ZERO, pc.BLENDMODE_SRC_COLOR);
  sol.depthWrite = false;
  sol.cull = pc.CULLFACE_NONE;
  mats.push(sol);
  for (const [k, v] of communs) sol.setParameter(k, v);
  sol.setParameter("uLampe[0]", Float32Array.from({ length: 16 }, (_, i) => { const l = LAMPES[i >> 2]; return l ? [l.x, l.y, l.z, l.r][i & 3] : 0; }));
  sol.update();
  const carre = new pc.Mesh(device);
  carre.setPositions([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);
  carre.setIndices([0, 1, 2, 2, 1, 3]);
  carre.update();
  const avantS = cible.size;
  ajoute(carre, sol, new pc.VertexBuffer(device, fPose, poses.length, { data: Float32Array.from(poses.flat()).buffer }), null);
  meubles.push(...[...cible.values()].slice(avantS));

  let actuel = "allumee";
  const vise = new pc.Mat4();
  const biais = new pc.Mat4().set([0.5 / 3, 0, 0, 0, 0, 0.5, 0, 0, 0, 0, 0.5, 0, 0.5 / 3, 0.5, 0.5, 1]);
  const matsT = new Float32Array(48);
  app.start();
  const eclaire = (s) => {
    lampe(s);
    lueurs.forEach((m, i) => m.setParameter("uAllume", s.lamps[i] ? 1 : 0));
    sol.setParameter("uForce[0]", Float32Array.from({ length: 4 }, (_, i) => (s.lamps[i] ? LAMPES[i].power : 0)));
  };
  // L'œil du jeu (light/eye.ts), une fois habitué : même exposition que dans Three.js.
  const champ = fieldOf(def);
  const expo = (s) => {
    const vu = [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]].reduce((e, [x, y]) => e + Math.min(1, champ.at(JOUEUR.x + x, JOUEUR.y + y, 1.2, s)) / 5, 0);
    return 1.22 - 0.3 * Math.min(1, vu * 1.4);
  };
  const moteur = {
    nom: `PlayCanvas, réaliste, cran ${o.haut ? "haut" : "bas"}`, gl, compte: c, ouverture,
    taille(w, h) { app.setCanvasResolution(pc.RESOLUTION_FIXED, w, h); },
    etat(e) { actuel = e; eclaire(lumiere(e)); },
    image(temps, dt) {
      const s = lumiere(actuel, actuel === "torche" ? Math.sin(temps * 0.7) * 0.22 : 0);
      anime.upper("long_tenu");
      anime.lookPitch = 0.05;
      anime.update(dt, 0);
      figs.put(0, anime);
      bones.lock();
      bones.unlock();
      const tc = s.torches[0];
      oeil.enabled = !!tc;
      if (tc) {
        for (const [k, v] of Object.entries(lumiereNueTorche(s))) pose(k, v);
        placeJ.setData(rangee([[JOUEUR.x, JOUEUR.y, tc.yaw, ...teinte, 0.99]]).buffer);
        const cp = Math.cos(tc.pitch);
        oeil.setPosition(tc.x, tc.z, -tc.y);
        oeil.lookAt(tc.x + Math.cos(tc.yaw) * cp, tc.z + Math.sin(tc.pitch), -(tc.y + Math.sin(tc.yaw) * cp));
        oeil.camera.fov = ((2 * Math.acos(tc.cos) * 180) / Math.PI) * 1.06 + 1;
        vise.mul2(oeil.camera.projectionMatrix, oeil.camera.viewMatrix);
        vise.mul2(biais, vise);
        matsT.set(vise.data);
        pose("uTorchMat[0]", matsT);
      }
      pose("uExpo", expo(s));
      app.update(dt);
      app.render();
    },
    dispose() { app.destroy(); gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
  const lumiereNueTorche = (s) => { const { at, to, glow } = torchesNues(def, s); return { "uTorchAt[0]": at, "uTorchTo[0]": to, "uTorchGlow[0]": glow }; };

  // La sonde : six vues du lieu vide, lampes allumées.
  chrono("sonde de reflets", () => {
    eclaire(lumiere("allumee"));
    for (const e of meubles) e.enabled = false;
    oeil.enabled = false;
    camera.enabled = false;
    const direct = mats.filter((m) => m !== sol);
    pose("uExpo", -1);
    pose("uOeil", Float32Array.from(BOITE.sonde));
    const faces = [[0, 90, 180], [0, -90, 180], [90, 0, 0], [-90, 0, 0], [0, 180, 180], [0, 0, 180]];
    const vues = faces.map(([x, y, z], i) => {
      const e = new pc.Entity();
      e.addComponent("camera", { fov: 90, aspectRatioMode: pc.ASPECT_MANUAL, aspectRatio: 1, nearClip: 0.05, farClip: 20, layers: [mondeId], renderTarget: new pc.RenderTarget({ colorBuffer: cube, face: i, depth: true }), clearColor: new pc.Color(0, 0, 0) });
      e.setPosition(...BOITE.sonde);
      e.setEulerAngles(x, y, z);
      app.root.addChild(e);
      return e;
    });
    app.update(0);
    app.render();
    for (const e of vues) e.destroy();
    void direct;
    for (const e of meubles) e.enabled = true;
    camera.enabled = true;
    pose("uOeil", Float32Array.of(VUE.de[0], VUE.de[2], -VUE.de[1]));
    pose("uProbe", cube);
    pose("uProbeK", Float32Array.of(Math.log2(cote), 1));
    pose("uExpo", 1);
    gl.finish();
  });
  moteur.etat("allumee");
  chrono("première image", () => (moteur.image(0, 0.016), gl.finish()));
  return moteur;
}

/** Le banc d'objets.ts, avec PlayCanvas. */
export async function objetsPlaycanvas(canvas, n) {
  const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
  const device = new pc.WebglGraphicsDevice(canvas, { gl, antialias: true, alpha: false });
  const app = new pc.AppBase(canvas);
  const opts = new pc.AppOptions();
  opts.graphicsDevice = device;
  opts.componentSystems = [pc.RenderComponentSystem, pc.CameraComponentSystem, pc.LightComponentSystem];
  app.init(opts);
  app.autoRender = false;
  app.setCanvasFillMode(pc.FILLMODE_NONE);
  app.setCanvasResolution(pc.RESOLUTION_FIXED, canvas.width, canvas.height);
  app.scene.ambientLight = new pc.Color(0.4, 0.4, 0.4);
  const camera = new pc.Entity();
  camera.addComponent("camera", { fov: 60, nearClip: 0.1, farClip: 200, clearColor: new pc.Color(0, 0, 0) });
  app.root.addChild(camera);
  const sun = new pc.Entity();
  sun.addComponent("light", { type: "directional", intensity: 2 });
  sun.setEulerAngles(45, 30, 0);
  app.root.addChild(sun);
  const mats = [0xc79a4b, 0x1f6b4e, 0x8c232a, 0x243b52].map((c) => { const m = new pc.StandardMaterial(); m.diffuse = new pc.Color(((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255); m.gloss = 0.5; m.useMetalness = true; m.metalness = 0; m.update(); return m; });
  const mesh = pc.Mesh.fromGeometry(device, new pc.BoxGeometry({ halfExtents: new pc.Vec3(0.3, 0.3, 0.3) }));
  const { place } = await import("../../../apps/client/src/art/etude/objets.ts");
  const tous = Array.from({ length: n }, (_, i) => {
    const e = new pc.Entity();
    e.addComponent("render", { meshInstances: [new pc.MeshInstance(mesh, mats[i % 4])] });
    e.setPosition(...place(i, n));
    app.root.addChild(e);
    return e;
  });
  app.start();
  return {
    image(t) {
      const k = 180 / Math.PI;
      tous.forEach((e, i) => e.setLocalEulerAngles((t + i) * k, t * 0.7 * k, 0));
      app.update(0.016);
      app.render();
    },
    async fini() { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); },
    dispose() { app.destroy(); gl.getExtension("WEBGL_lose_context")?.loseContext(); },
  };
}
