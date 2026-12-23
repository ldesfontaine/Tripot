import * as THREE from "three";
import { Animator, Figures } from "../games/common/models/figures.js";
import { loadModel, loadRig, type Rig } from "../games/common/models/glb.js";
import { modelMaterial } from "../games/common/models/material.js";
import { climb, climbPath, vault, vaultPath } from "../games/common/models/passages.js";
import { persoMaterial, persoNode, type PersoQuality } from "../games/common/models/perso.js";

/*
 * Personnages réalistes (art.html?scene=perso). `v` : actuelle, bas, moyen, haut ; `vue` : une ou plusieurs lignes ; `clip` : le
 * geste, et `haut` ce que font les bras. `qui=tireur,costaud,technicien,ombre` : une colonne par classe, à la finesse de `v`.
 * `film=suite&gestes=rampe:2,tombe_avant:0.9` enchaîne des clips. `film=tour|marche|course|saut|visee` : une seule vue, animée par `window.__film(t)`.
 * `foule=6` : autant de personnages, pour compter ce que coûte une image.
 */

type Light = "jour" | "contre" | "torche";
const VUES: Record<string, { dist: number; yaw: number; pitch: number; mid: number; fov: number; light: Light }> = {
  plain: { dist: 5.6, yaw: 0.45, pitch: 0.08, mid: 0.92, fov: 24, light: "jour" },
  dos: { dist: 5.6, yaw: Math.PI + 0.5, pitch: 0.1, mid: 0.92, fov: 24, light: "jour" },
  buste: { dist: 2.6, yaw: 0.5, pitch: 0.05, mid: 1.32, fov: 24, light: "jour" },
  visage: { dist: 1.25, yaw: 0.5, pitch: 0.02, mid: 1.56, fov: 22, light: "jour" },
  jeu: { dist: 5.2, yaw: 0.7, pitch: 0.22, mid: 1.0, fov: 62, light: "jour" },
  contre: { dist: 5.6, yaw: 0.6, pitch: 0.06, mid: 0.92, fov: 26, light: "contre" },
  torche: { dist: 4.6, yaw: 0.35, pitch: 0.1, mid: 0.95, fov: 30, light: "torche" },
};
const GUN = { tireur: ["fusil", "long"], costaud: ["canon", "court"], technicien: ["pistolet", "pistolet"], ombre: ["matraque", ""] } as const;
type Who = keyof typeof GUN;
const TINTS: Record<Who, number> = { tireur: 0xb8442e, costaud: 0x3f7fd8, technicien: 0x8a5a9e, ombre: 0xf2b632 };
const NAMES: Record<string, string> = { actuelle: "Actuelle", bas: "Bas", moyen: "Moyen", haut: "Haut" };

interface One {
  a: Animator;
  figs: Figures;
  /** `armed` : une main prise par le décor ne montre pas l'arme, comme en jeu. */
  draw(m: THREE.Matrix4, armed?: boolean): void;
  triangles: number;
}

async function make(v: string, id: Who, tint: THREE.Color, count = 1): Promise<One & { rig: Rig }> {
  const real = v === "actuelle" ? null : (v as PersoQuality);
  const rig = await loadRig(`theheist/animations${real ? "_vrai" : ""}`);
  const { parts } = await loadModel(`theheist/${id}${real ? "_vrai" : ""}`);
  const figs = new Figures(rig, count);
  const gun = GUN[id][0];
  const names = real ? [persoNode(id, real), persoNode(gun, real)] : [id, gun];
  let triangles = 0;
  for (const [i, n] of names.entries()) {
    figs.add(n, parts.get(n)!, real ? await persoMaterial(`theheist/${i ? gun : id}`, real, figs) : modelMaterial(figs));
    triangles += parts.get(n)!.index!.count / 3;
  }
  const a = new Animator(rig);
  return {
    rig, a, figs, triangles,
    draw(m, armed = true) {
      figs.begin();
      for (let k = 0; k < count; k++) {
        figs.put(k, a);
        const at = count > 1 ? new THREE.Matrix4().makeTranslation((k - (count - 1) / 2) * 0.9, 0, (k % 2) * -0.8).multiply(m) : m;
        for (const [i, n] of names.entries()) if (armed || !i) figs.show(n, k, at, tint);
      }
      figs.end();
    },
  };
}

export async function persoScene(el: HTMLElement, q: URLSearchParams): Promise<void> {
  const [W, H] = [el.clientWidth, el.clientHeight];
  const who = (q.get("qui") ?? "tireur").split(",") as Who[];
  const versions = who.length > 1 ? who.map(() => q.get("v") ?? "haut") : (q.get("v") ?? "actuelle,haut").split(",");
  const film = q.get("film");
  const vues = (q.get("vue") ?? "plain").split(",");
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(W, H, false);
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setScissorTest(true);
  renderer.info.autoReset = false;
  el.append(renderer.domElement);
  Object.assign(renderer.domElement.style, { width: `${W}px`, height: `${H}px` });

  const scene = new THREE.Scene();
  // Un quai peu éclairé, réduit à ce que voient le cuir et l'acier.
  const env = new THREE.Scene();
  const glow = (c: number, k: number): THREE.MeshBasicMaterial => new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide });
  env.add(new THREE.Mesh(new THREE.BoxGeometry(14, 5, 14), glow(0x54483f, 0.6)));
  for (const x of [-3, 0, 3]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.3, 6).rotateX(Math.PI / 2), glow(0xffe2b4, 9));
    m.position.set(x, 2.4, 0);
    env.add(m);
  }
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(env, 0.02).texture;
  const hemi = new THREE.HemisphereLight(0xdfe6ff, 0x8a7868, 1);
  const key = new THREE.DirectionalLight(0xffe9cc, 2);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3 });
  key.shadow.normalBias = 0.015;
  key.shadow.radius = 3;
  const rim = new THREE.DirectionalLight(0xbfd0ff, 1);
  const torch = new THREE.SpotLight(0xfff0d4, 60, 14, 0.3, 0.6, 2);
  torch.castShadow = true;
  torch.shadow.mapSize.set(1024, 1024);
  torch.shadow.normalBias = 0.015;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(30, 48).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x9b938a, roughness: 0.95 }));
  floor.receiveShadow = true;
  const solid = new THREE.Group();
  scene.add(hemi, key, key.target, rim, torch, torch.target, floor, solid);
  const cam = new THREE.PerspectiveCamera(24, 1, 0.05, 80);

  const light = (l: Light, yaw: number): void => {
    const day = l === "jour";
    scene.background = new THREE.Color(day ? 0xb9b2aa : l === "contre" ? 0x8f8474 : 0x14161c);
    scene.environmentIntensity = day ? 0.75 : l === "contre" ? 0.3 : 0.08;
    hemi.intensity = day ? 1.7 : l === "contre" ? 0.35 : 0.12;
    key.intensity = day ? 2.6 : l === "contre" ? 3.6 : 0;
    const a = l === "contre" ? yaw + Math.PI - 0.5 : yaw - 0.85;
    key.position.set(Math.sin(a) * 5, l === "contre" ? 3.6 : 6, Math.cos(a) * 5);
    rim.intensity = day ? 0.9 : 0;
    rim.position.set(Math.sin(yaw + 2.6) * 5, 3, Math.cos(yaw + 2.6) * 5);
    torch.intensity = l === "torche" ? 60 : 0;
    torch.position.set(Math.sin(yaw - 0.5) * 4.4, 1.45, Math.cos(yaw - 0.5) * 4.4);
    torch.target.position.set(0, 1.05, 0);
  };
  const shot = (x: number, y: number, w: number, h: number, c: (typeof VUES)[string], yaw = c.yaw): void => {
    light(c.light, yaw);
    renderer.setViewport(x, H - y - h, w, h);
    renderer.setScissor(x, H - y - h, w, h);
    cam.aspect = w / h;
    cam.fov = c.fov;
    cam.position.set(Math.sin(yaw) * Math.cos(c.pitch) * c.dist, c.mid + Math.sin(c.pitch) * c.dist, Math.cos(yaw) * Math.cos(c.pitch) * c.dist);
    cam.lookAt(0, c.mid, 0);
    cam.updateProjectionMatrix();
    renderer.render(scene, cam);
  };
  const label = (x: number, text: string): void => {
    const d = document.createElement("div");
    d.textContent = text;
    Object.assign(d.style, { position: "fixed", left: `${x + 10}px`, top: "8px", font: "600 14px 'DM Sans Variable'", color: "#fff", textShadow: "0 1px 3px #0008" });
    document.body.append(d);
  };

  const crowd = Number(q.get("foule") ?? 1);
  const cw = W / versions.length;
  const report: unknown[] = [];
  const all: Awaited<ReturnType<typeof make>>[] = [];
  const ids = versions.map((_, i) => who[i] ?? who[0]!);
  for (const [i, v] of versions.entries()) all.push(await make(v, ids[i]!, new THREE.Color(Number(q.get("teinte") ?? TINTS[ids[i]!])), crowd));
  const holds = ids.map((id) => q.get("haut") ?? (GUN[id][1] ? `${GUN[id][1]}_tenu` : "0"));
  if (q.get("nom") !== "0") versions.forEach((v, i) => label(i * cw, who.length > 1 ? who[i]![0]!.toUpperCase() + who[i]!.slice(1) : NAMES[v] ?? v));

  if (!film) {
    const ch = H / vues.length;
    for (const [i, one] of all.entries()) {
      scene.add(one.figs.group);
      if (holds[i] !== "0") one.a.upper(holds[i]!, { fade: 0.01 });
      const pace = Number(q.get("allure") ?? 0);
      for (let k = 0; k < Number(q.get("pas") ?? 40); k++) one.a.update(1 / 60, pace);
      if (q.get("clip")) one.a.play(q.get("clip")!, { fade: 0, restart: true, at: Number(q.get("at") ?? 0) }), one.a.update(0);
      one.draw(new THREE.Matrix4());
      for (const [j, name] of vues.entries()) {
        renderer.info.reset();
        shot(i * cw, j * ch, cw, ch, VUES[name]!);
        if (!j) report.push({ v: versions[i], triangles: one.triangles * crowd, appels: renderer.info.render.calls, dessines: renderer.info.render.triangles });
      }
      scene.remove(one.figs.group);
    }
    console.info("perso", JSON.stringify(report));
    return;
  }

  // Un film : la page dessine l'instant demandé, l'enregistreur fait le reste.
  const wood = new THREE.MeshStandardMaterial({ color: 0x7a5c40, roughness: 0.8 });
  const crate = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1, 0.34), wood);
  const wall = new THREE.Mesh(new THREE.BoxGeometry(1.7, 1.65, 1.6), wood);
  for (const o of [crate, wall]) o.castShadow = o.receiveShadow = true;
  let last = 0;
  const m = new THREE.Matrix4();
  (window as unknown as { __film(t: number): void }).__film = (t) => {
    const dt = Math.max(0, t - last);
    last = t;
    const view = { ...VUES[vues[0]!]! };
    let yaw = view.yaw;
    if (film === "saut") Object.assign(view, { dist: 9.5, mid: 1.35, pitch: 0.12 });
    m.identity();
    all.forEach((one, i) => {
      scene.add(one.figs.group);
      solid.clear();
      const a = one.a;
      if (film === "tour") {
        a.upper(holds[i] === "0" ? null : holds[i]!);
        a.update(dt, 0);
        yaw = view.yaw + (t / Number(q.get("duree") ?? 6)) * Math.PI * 2;
      } else if (film === "marche" || film === "course") {
        const v = film === "marche" ? 2.2 : 5.6;
        a.upper(GUN[ids[i]!][1] ? `${GUN[ids[i]!][1]}_${film}` : null);
        a.update(dt, v);
        yaw = view.yaw + Math.sin(t * 0.9) * 0.5;
      } else if (film === "suite") {
        // Des clips l'un après l'autre, chacun le temps donné ; ce qui avance défile sur place.
        const list = (q.get("gestes") ?? "idle:2").split(",").map((x) => x.split(":") as [string, string]);
        let k = 0;
        let u = t % list.reduce((s, x) => s + Number(x[1]), 0);
        while (u >= Number(list[k]![1])) u -= Number(list[k++]![1]);
        const [clip] = list[k]!;
        const info = one.rig.clips.get(clip)!.info;
        if (info.aplomb) a.release(0.1), a.upper(clip);
        else if (clip === "idle") a.release(0.2), a.upper(holds[i] === "0" ? null : holds[i]!);
        else a.upper(null), a.play(clip, { fade: 0.08 });
        a.update(dt, 0);
      } else if (film === "saut") {
        // Trois passages : enjamber une caisse, se hisser, revenir.
        const [s, u] = [Math.floor(t / 1.5) % 2, Math.max(0, Math.min(1, ((t % 1.5) - 0.25) / (Math.floor(t / 1.5) % 2 ? 0.95 : 0.8)))];
        yaw = 1.25;
        if (!s) {
          crate.scale.y = 0.95;
          crate.position.set(0, 0.475, 0);
          solid.add(crate);
          const p = vaultPath(0.95, u);
          m.makeTranslation(0, p.z, p.x);
          vault(a, 0.95 - p.z, -p.x, u < 0.42 ? 0 : (u - 0.42) / 0.58);
        } else {
          wall.position.set(0, 0.825, 0.8);
          solid.add(wall);
          const p = climbPath(1.65, u);
          m.makeTranslation(0, p.z, p.x - 0.33);
          climb(a, 1.65 - p.z, 0.33 - p.x);
        }
        a.update(dt, 0);
      }
      one.draw(m, film !== "saut" && !(a.playing && one.rig.clips.get(a.playing)?.info.range));
      shot(i * cw, 0, cw, H, view, yaw);
      scene.remove(one.figs.group);
    });
  };
  (window as unknown as { __film(t: number): void }).__film(0);
}
