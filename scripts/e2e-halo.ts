#!/usr/bin/env tsx
/*
 * Un pixel fautif ne s'étale jamais. Une petite scène passe dans la vraie chaîne d'images (postfx.ts) ; on y pose des pixels qui ne sont pas des nombres,
 * ou infinis, et on compare à la même image sans eux : rien ne change au-delà de leur place, et eux-mêmes prennent la couleur d'à côté.
 *   tsx scripts/e2e-halo.ts
 */
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "./lib/harness.mjs";
import { viteCache } from "./lib/cache.ts";

const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null, fs: { allow: ["../.."] } }, cacheDir: viteCache("halo"), logLevel: "error" });
await vite.listen();
const browser = await launchBrowser();
let bad = 0;
try {
  const page = await browser.newPage();
  page.on("pageerror", (e) => (bad++, console.error("page :", e.message)));
  await page.addInitScript({ content: "globalThis.__name ??= (f) => f;" });
  await page.goto(`${vite.resolvedUrls!.local[0]!}art.html`);
  const rows = await page.evaluate(async () => {
    const load = (p: string) => import(/* @vite-ignore */ p);
    const { PostFx, THREE } = await load("/src/art/halo.ts");
    const [W, H] = [240, 160];
    const renderer = new THREE.WebGLRenderer({ preserveDrawingBuffer: true });
    renderer.setSize(W, H, false);
    const camera = new THREE.PerspectiveCamera(50, W / H, 0.1, 50);
    camera.position.z = 5;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x223344);
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.5), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 4, 2) }));
    lamp.position.set(-1.6, 0.8, 0);
    scene.add(lamp, new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), new THREE.MeshBasicMaterial({ color: 0x885533 })));
    // Les fautifs : de petits points de deux pixels, devant tout.
    const spots = [[60, 100], [120, 80], [121, 40], [200, 120], [30, 30]];
    const dirt = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, transparent: true, toneMapped: false, uniforms: { uBits: { value: new THREE.Vector3() }, uOn: { value: spots.map(([x, y]) => new THREE.Vector2(x, y)) } },
      vertexShader: "void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }",
      fragmentShader: "uniform vec3 uBits; uniform vec2 uOn[5]; float of(float b) { return b == 1.0 ? uintBitsToFloat(0x7fc00000u) : b == 2.0 ? uintBitsToFloat(0x7f800000u) : 0.2; } void main() { bool on = false; for (int i = 0; i < 5; i++) if (all(lessThan(abs(gl_FragCoord.xy - uOn[i]), vec2(1.0)))) on = true; if (!on) discard; gl_FragColor = vec4(of(uBits.x), of(uBits.y), of(uBits.z), 1.0); }",
    }));
    dirt.frustumCulled = false;
    dirt.renderOrder = 99;
    dirt.visible = false;
    scene.add(dirt);
    const post = new PostFx(renderer);
    post.setSize(W, H);
    const gl = renderer.getContext();
    const shot = (): { px: Uint8Array; sick: number } => {
      post.render(scene, camera);
      const px = new Uint8Array(W * H * 4);
      gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const raw = new Uint16Array(W * H * 4);
      renderer.readRenderTargetPixels(post.scenePass, 0, 0, W, H, raw);
      let sick = 0;
      for (let i = 0; i < W * H; i++) if ([0, 1, 2].some((k) => (raw[i * 4 + k]! & 0x7c00) === 0x7c00)) sick++;
      return { px, sick };
    };
    const out: { name: string; sick: number; far: number; near: number }[] = [];
    for (const aperture of [0, 1])
      for (const [name, bits] of [["pas un nombre", [1, 1, 1]], ["infini", [2, 2, 2]], ["un seul canal, pas un nombre", [0, 0, 1]], ["un seul canal, infini", [0, 2, 0]]] as const) {
        post.aperture = aperture;
        dirt.visible = false;
        const clean = shot().px;
        dirt.visible = true;
        dirt.material.uniforms.uBits.value.set(...bits);
        const { px, sick } = shot();
        let [far, near] = [0, 0];
        for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          const d = Math.max(...[0, 1, 2].map((k) => Math.abs(px[i + k]! - clean[i + k]!)));
          // Tout près : le point lui-même, et ce que le flou de profondeur en prend.
          if (spots.some(([u, v]) => Math.hypot(x - u!, y - v!) < (aperture ? 6 : 2.5))) near = Math.max(near, d);
          else far = Math.max(far, d);
        }
        out.push({ name: `${name}${aperture ? ", avec flou de profondeur" : ""}`, sick, far, near });
      }
    return out;
  });
  for (const r of rows) {
    // Vingt pixels sont bien fautifs avant le halo ; ailleurs, l'image est la même à deux niveaux près sur 255.
    const ok = r.sick === 20 && r.far <= 2 && r.near <= 60;
    if (!ok) bad++;
    console.log(`${ok ? "OK  " : "NON "}${r.name} : ${r.sick} pixels fautifs, écart ailleurs ${r.far}, sur place ${r.near} (sur 255)`);
  }
} finally {
  await browser.close();
  await vite.close();
}
if (bad) process.exitCode = 1;
