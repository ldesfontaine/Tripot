#!/usr/bin/env tsx
/*
 * La vue la plus lourde d'un lieu, cherchée partout : chaque place où l'on tient debout, huit directions. Le vrai moteur prépare chaque image
 * mais ne dessine rien : seuls comptent les triangles et les appels de dessin. Pire cas de jeu : les autres joueurs devant soi, trois torches.
 *   tsx scripts/theheist/charge.ts [--lieu=casino,rue,metro] [--cran=basse] [--pas=3] [--joueurs=6] [--detail] [--avant] [--pareil=24]
 * Le script échoue si une vue dépasse le budget de scripts/budget.ts.
 */
import { blind } from "../lib/tape.mjs";
import { studio } from "./plateau.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const cran = arg("cran", "basse") as "basse" | "moyenne" | "haute";
/** La grande salle du casino, d'un seul tenant, a son propre plafond de triangles ; les dessins, eux, ne montent pas. */
const mostOf = (map: string): { calls: number; triangles: number } => (cran === "basse" ? { calls: 100, triangles: map === "casino" ? 260_000 : 200_000 } : { calls: 130, triangles: map === "casino" ? 400_000 : 280_000 });
const names = ["Ana", "Bo", "Cléo", "Dan", "Eve", "Fred"].slice(0, Number(arg("joueurs", "6")));
interface View { x: number; y: number; z: number; yaw: number; calls: number; triangles: number }

const st = await studio();
let bad = false;
try {
  for (const map of arg("lieu", "casino,rue,metro").split(",") as ("casino" | "rue" | "metro")[]) {
    const most = mostOf(map);
    const s = await st.open({ map, names, play: true, calm: true, quality: cran, width: 640, height: 360 });
    if (process.argv.includes("--avant")) await s.page.evaluate(() => (localStorage.setItem("tripot.theheist.matieres", "avant"), (window as any).__heist.stage().applyMatter()));
    // Les modèles du lieu arrivent en temps réel.
    await s.run(200, 50);
    await s.page.waitForTimeout(3500);
    await s.run(300, 50);
    // Sans quoi chaque vue serait vraiment dessinée, en logiciel.
    await blind(s.page, true);
    const t = Date.now();
    // Dans la page : de quoi peser une vue, et les places où l'on tient debout.
    const spots = await s.page.evaluate((step) => {
      const w = window as any;
      const heist = w.__heist;
      const B = w.__B;
      const stage = heist.stage();
      const scene = heist.scene();
      const { map, actors } = scene;
      const { space } = B.loadMap(map.id, map.small);
      const guard = B.CLASSES[0].torch;
      const look = { yaw: 0, pitch: -0.08 };
      let now = performance.now() + 1000;
      w.__peser = (x: number, y: number, z: number, yaw: number) => {
        const [c, n] = [Math.cos(yaw), Math.sin(yaw)];
        actors.forEach((a: any, i: number) => {
          // Les autres en éventail, de trois à cinq mètres.
          const [d, side] = i ? [3 + (i % 3), (i - 3) * 0.7] : [0, 0];
          Object.assign(a, { seen: true, vis: 1, away: false, gone: false, k: -1, st: 0, x: x + c * d - n * side, y: y + n * d + c * side, z, face: yaw, pitch: 0, duck: false, air: false, speed: 3, cls: i % 4, lamp: true });
        });
        scene.light.torches = actors.slice(0, 3).map((a: any) => ({ slot: a.slot, x: a.x, y: a.y, z: a.z + 1.3, yaw, pitch: -0.05, range: guard.range, cos: Math.cos(guard.half), power: guard.power }));
        // La caméra est déjà à sa place : une image suffit.
        Object.assign(stage, { dist: 2.7, lift: 1.62, side: 0.52, crowd: 0 });
        look.yaw = yaw;
        now += 16;
        stage.frame(scene, now, 100, look, actors[0].slot, null, null, scene.tick);
        // Une image de plus, une fois décidé ce que les murs cachent : en jeu, cela se fait en quelques images.
        if (stage.sight) stage.sight.frame(stage.camera, stage.frustum, 0.5, true), stage.frame(scene, now, 100, look, actors[0].slot, null, null, scene.tick);
        const { calls, triangles } = stage.renderer.info.render;
        return { x, y, z, yaw, calls, triangles };
      };
      w.__debout = (x: number, y: number, from: number): number | null => {
        const z = space.groundAt(x, y, from, 0.2);
        if (from > 2 && z < 2.5) return null;
        let ok = z > -0.05;
        space.near(x, y, 0.3, (q: any) => void (ok &&= z + 1.6 < q.z0 || z + 0.05 > q.z1));
        return ok ? z : null;
      };
      const out: [number, number, number][] = [];
      for (let x = step / 2; x < map.w; x += step) for (let y = step / 2; y < map.d; y += step) for (const from of [1.4, 5.6]) {
        const z = w.__debout(x, y, from);
        if (z !== null) out.push([x, y, z]);
      }
      return out;
    }, Number(arg("pas", "3")));
    const all: View[] = [];
    const weigh = async (list: [number, number, number][]): Promise<void> => {
      for (let i = 0; i < list.length; i += 12) all.push(...await s.page.evaluate((l) => l.flatMap(([x, y, z]) => Array.from({ length: 8 }, (_, k) => (window as any).__peser(x, y, z, (k * Math.PI) / 4))), list.slice(i, i + 12)));
    };
    const by = (f: "triangles" | "calls"): View[] => [...all].sort((a, b) => b[f] - a[f]);
    await weigh(spots.slice(0, 12));
    console.log(`${map} : ${((Date.now() - t) / all.length).toFixed(1)} ms par vue, ${spots.length} places`);
    await weigh(spots.slice(12));
    console.log(`${map}, ${cran} : ${spots.length} places, ${all.length} vues en ${((Date.now() - t) / 1000).toFixed(0)} s`);
    // Puis plus fin, autour des pires.
    const near = [...new Map([...by("triangles").slice(0, 24), ...by("calls").slice(0, 16)].map((v) => [`${v.x};${v.y};${v.z}`, v])).values()].slice(0, 8);
    await weigh(await s.page.evaluate((l) => l.flatMap((v) => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dy) => {
      const z = dx || dy ? (window as any).__debout(v.x + dx, v.y + dy, v.z + 1.4) : null;
      return z === null ? [] : [[v.x + dx, v.y + dy, z] as [number, number, number]];
    }))), near));
    const detail = (v: View, most: number): Promise<string[]> => s.page.evaluate(([v, most]) => {
      const stage = (window as any).__heist.stage();
      const total = (window as any).__peser(v.x, v.y, v.z, v.yaw);
      const cam = stage.camera;
      const view = new stage.frustum.constructor().setFromProjectionMatrix(cam.projectionMatrix.clone().multiply(cam.matrixWorldInverse));
      const list: [number, string][] = [];
      stage.scene.traverseVisible((m: any) => {
        if (!m.isMesh || (m.frustumCulled && !view.intersectsObject(m))) return;
        const g = m.geometry;
        const one = Math.min(g.drawRange.count, g.index ? g.index.count : g.attributes.position.count) / 3;
        const n = m.isInstancedMesh ? m.count : Number.isFinite(g.instanceCount) ? g.instanceCount : 1;
        const k = stage.objects.batches.findIndex((b: any) => b.mesh === m);
        list.push([Math.round(one * n), `${k >= 0 ? `objet ${(window as any).__B.PROPS[k].id}` : m.name || m.parent?.name || m.parent?.parent?.name || "décor"} ${Math.round(one)} × ${n}`]);
      });
      list.sort((a, b) => b[0] - a[0]);
      const sum = list.reduce((n, l) => n + l[0], 0);
      return [`scène ${sum} en ${list.length} dessins ; le reste, cartes d'ombres surtout : ${total.triangles - sum} en ${total.calls - list.length}`, ...list.slice(0, most).map((l) => `${String(l[0]).padStart(7)}  ${l[1]}`)];
    }, [v, most] as const);
    // La vue la plus lourde, puis celle qui compte le plus de dessins, tous nommés.
    const parts = process.argv.includes("--detail") ? [...await detail(by("triangles")[0]!, 34), ...await detail(by("calls")[0]!, 120)] : [];
    const mid = (f: "triangles" | "calls"): number => by(f)[all.length >> 1]![f];
    const r = { triangles: by("triangles"), calls: by("calls"), mid: [mid("triangles"), mid("calls")], over: all.filter((v) => v.triangles > most.triangles || v.calls > most.calls).length, parts };
    const say = (v: View): string => `${v.triangles} triangles, ${v.calls} dessins en (${v.x.toFixed(1)} ; ${v.y.toFixed(1)} ; ${v.z.toFixed(1)}), cap ${Math.round((v.yaw * 180) / Math.PI)}°`;
    console.log(`  après affinage : ${all.length} vues ; médiane ${r.mid[0]} triangles, ${r.mid[1]} dessins`);
    console.log(`  le plus de triangles : ${r.triangles.slice(0, 3).map(say).join("\n                         ")}`);
    console.log(`  le plus de dessins :   ${r.calls.slice(0, 2).map(say).join("\n                         ")}`);
    const over = r.triangles[0]!.triangles > most.triangles || r.calls[0]!.calls > most.calls;
    console.log(`  ${over ? "DÉPASSE" : "tient"} ${most.triangles} triangles et ${most.calls} dessins ; ${r.over} vues au-dessus`);
    for (const p of r.parts) console.log(`    ${p}`);
    if (process.argv.includes("--detail")) {
      // Ce que le tri coûte en jeu : trois cents images d'une caméra qui avance et tourne.
      // L'horloge de la page est figée : le temps se prend ici, sur beaucoup d'images.
      const turn = (n: number, on: boolean): Promise<void> => s.page.evaluate(([v, n, on]) => {
        const { sight, camera, frustum } = (window as any).__heist.stage();
        (window as any).__peser(v.x, v.y, v.z, v.yaw);
        for (let i = 0; i < n; i++) {
          camera.position.x += 0.02 * Math.cos(i / 40);
          camera.position.z += 0.02 * Math.sin(i / 40);
          camera.updateMatrixWorld();
          if (on) sight.frame(camera, frustum, 1 / 60);
        }
      }, [r.triangles[0]!, n, on] as const);
      const took = async (on: boolean): Promise<number> => { const a = performance.now(); await turn(3000, on); return performance.now() - a; };
      await turn(300, true);
      const ms = (await took(true) - await took(false)) / 3000;
      console.log(`  coût du tri par image : ${ms.toFixed(2)} ms en moyenne, caméra en marche`);
    }
    // Ce qu'un mur cache ne doit manquer à aucune image : les mêmes vues, vraiment dessinées, avec et sans ce tri.
    const same = Number(arg("pareil", "0"));
    if (same) {
      await blind(s.page, false);
      const pick = [...r.triangles.slice(0, Math.ceil(same / 4)), ...Array.from({ length: same - Math.ceil(same / 4) }, (_, i) => all[Math.floor(((i + 0.5) * all.length) / same)]!)];
      let [worst, wrong, base] = [0, 0, 0];
      for (const v of pick) {
        const d = await s.page.evaluate((v) => {
          const w = window as any;
          const stage = w.__heist.stage();
          const gl = stage.renderer.getContext();
          const [W, H] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
          const shot = (): Uint8Array => {
            stage.frame(w.__heist.scene(), 1e7, 0, { yaw: v.yaw, pitch: -0.08 }, 0, null, null, 0);
            const px = new Uint8Array(W * H * 4);
            gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px);
            return px;
          };
          const gap = (a: Uint8Array, b: Uint8Array): number => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.max(Math.abs(a[i]! - b[i]!), Math.abs(a[i + 1]! - b[i + 1]!), Math.abs(a[i + 2]! - b[i + 2]!)) > 3) n++; return n / (a.length / 4); };
          w.__peser(v.x, v.y, v.z, v.yaw);
          shot();
          const kept = shot();
          const again = shot();
          Object.defineProperty(stage.sight, "off", { configurable: true, get: () => true, set() {} });
          const full = shot();
          delete stage.sight.off;
          stage.sight.off = false;
          return [gap(kept, full), gap(kept, again)] as const;
        }, v);
        base = Math.max(base, d[1]);
        if (d[0] > d[1]) wrong++;
        if (d[0] > worst) (worst = d[0]), console.log(`    ${(100 * d[0]).toFixed(3)} % de points différents en (${v.x.toFixed(1)} ; ${v.y.toFixed(1)} ; ${v.z.toFixed(1)}), cap ${Math.round((v.yaw * 180) / Math.PI)}°`);
      }
      console.log(`  images avec et sans ce que les murs cachent : ${wrong} sur ${pick.length} diffèrent, au pire ${(100 * worst).toFixed(3)} % des points (deux fois la même image : ${(100 * base).toFixed(3)} %)`);
      await blind(s.page, true);
    }
    bad ||= over;
    await s.page.context().close();
  }
} finally {
  await st.close();
}
process.exit(bad ? 1 : 0);
