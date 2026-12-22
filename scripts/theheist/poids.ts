#!/usr/bin/env tsx
/* Triangles de chaque élément d'un lieu, du plus lourd au plus léger : tsx scripts/theheist/poids.ts [--q=basse] [casino rue metro] */
import { studio } from "./plateau.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const q = (process.argv.find((a) => a.startsWith("--q="))?.slice(4) ?? "basse") as "basse";
const maps = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const st = await studio();
try {
  await Promise.all((maps.length ? maps : ["casino", "rue", "metro"]).map(async (map) => {
    const s = await st.open({ map: map as "casino", names: ["Ana", "Bo", "Cléo", "Dan", "Eli", "Fanny"], play: true, calm: true, quality: q, width: 640, height: 360 });
    await s.run(600);
    const list = await s.page.evaluate(() => {
      const scene = (window as any).__heist.stage().scene;
      const out: [string, number][] = [];
      const walk = (o: any, path: string): void => {
        if (!o.visible) return;
        const name = `${path}/${o.name || o.type}`;
        const g = o.geometry;
        if (g) out.push([name, Math.round(((g.index?.count ?? g.attributes.position?.count ?? 0) / 3) * (o.isInstancedMesh ? o.count : (g.instanceCount ?? 1) === Infinity ? 1 : (g.instanceCount ?? 1)))]);
        o.children.forEach((c: any, i: number) => walk(c, `${name}[${i}]`));
      };
      walk(scene, "");
      return out.sort((a, b) => b[1] - a[1]);
    });
    console.log(`\n${map}, ${q} : ${list.reduce((n, x) => n + x[1], 0)} triangles dans la scène, ${list.length} éléments`);
    for (const [name, n] of list.slice(0, 24)) console.log(`${String(n).padStart(8)}  ${name}`);
  }));
} finally {
  await st.close();
}
