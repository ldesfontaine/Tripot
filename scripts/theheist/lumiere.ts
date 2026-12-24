#!/usr/bin/env tsx
/*
 * Photos de l'éclairage, sans partie : la même vue éteinte, aux lampes, à la torche.
 *   tsx scripts/theheist/lumiere.ts [--out=/tmp/lum] [--lieu=casino] [--cran=haute,basse] [--anciennes : matières d'avant] [--etat=lampes,coupe,torche] [--vue=0] [--w=1280 --h=720] [--nuit='{"lamps":1.4}']
 */
import { mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { launchBrowser } from "../lib/harness.mjs";
import { blind, installBlinds } from "../lib/tape.mjs";
import { VIEWS } from "./vues.ts";
import { viteCache } from "../lib/cache.ts";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
const ETATS = "lampes,coupe,torche";
const out = arg("out", "/tmp/lum");
mkdirSync(out, { recursive: true });
const viewport = { width: Number(arg("w", "1280")), height: Number(arg("h", "720")) };
const { createServer } = await import(pathToFileURL(createRequire(resolve("apps/client/package.json")).resolve("vite")).href);
const vite = await createServer({ root: "apps/client", configFile: false, server: { port: 0, host: "127.0.0.1", hmr: false, watch: null, fs: { allow: ["../.."] } }, optimizeDeps: { entries: ["src/art/lumiere.ts"] }, cacheDir: viteCache("lum"), logLevel: "error" });
await vite.listen();
const browser = await launchBrowser();
try {
  await Promise.all(arg("lieu", "casino").split(",").flatMap((id) => arg("cran", "haute").split(",").map(async (q) => {
    const page = await (await browser.newContext({ viewport })).newPage();
    await installBlinds(page);
    await page.addInitScript(() => void ((globalThis as any).__name ??= (f: unknown) => f));
    page.on("pageerror", (e) => console.error("page :", e.message));
    page.on("console", (m) => m.type() === "error" && console.error("page :", m.text().slice(0, 1500)));
    await page.goto(`${vite.resolvedUrls!.local[0]!}lumiere.html${process.argv.includes("--anciennes") ? "?anciennes" : ""}`);
    await page.waitForFunction(() => (window as any).__ready, null, { timeout: 90_000 });
    const ready = await page.evaluate(([i, s, c, n, m]) => (window as any).__lumiere.open(i, s, c, n, m), [id, arg("zone", "petite") === "petite", q, JSON.parse(arg("nuit", "{}")), { torch: Number(arg("torche", "0")), ...(arg("penombre", "") ? { sight: JSON.parse(arg("penombre", "")) } : {}), ...(arg("relief", "") ? { relief: arg("relief", "") } : {}), ...(arg("brillance", "") ? { gloss: arg("brillance", "") } : {}) }] as const);
    console.log(`${id} ${q} : prêt en ${ready.toFixed(0)} ms`);
    if (process.argv.includes("--matiere")) {
      // Trois matières tour à tour, dans la même page : la charge de la machine pèse autant sur chacune.
      const relief = "vec3 q = p * 9.0; return n + 0.12 * vec3(sin(q.y + sin(q.z)), sin(q.x + sin(q.y)), sin(q.x + q.z));";
      const kinds = { "sans rien": {}, relief: { relief }, "relief et brillance": { relief, gloss: "0.6" } };
      const best: Record<string, number> = {};
      const shot = VIEWS[id as "casino"][0]!("torches");
      for (let r = 0; r < 4; r++)
        for (const [name, m] of Object.entries(kinds)) {
          await page.evaluate(([i, c, k]) => (window as any).__lumiere.open(i, true, c, {}, k), [id, q, m] as const);
          best[name] = Math.min(best[name] ?? 1e9, await page.evaluate((s) => (window as any).__lumiere.paint(s, 9), shot));
        }
      console.log(`${id} ${q}, rendu logiciel, le meilleur de quatre tours :`, Object.entries(best).map(([k, v]) => `${k} ${v.toFixed(0)} ms`).join(", "));
    }
    if (process.argv.includes("--cout")) {
      await blind(page, true);
      for (const n of [0, 1, 3]) console.log(`${id} ${q}, ${n} torches`, JSON.stringify(await page.evaluate((k) => (window as any).__lumiere.cost(330, k), n), (_, v) => (typeof v === "number" ? +v.toFixed(2) : v)));
      await blind(page, false);
    }
    if (process.argv.includes("--options")) console.log(`${id} ${q}`, JSON.stringify(await page.evaluate(() => { const l = (window as any).__lumiere; return { ...l.options(), octets: l.light.internals.bytes, lampes: l.def.lamps.length }; }), (_, v) => (typeof v === "number" ? +v.toFixed(2) : v)));
    if (process.argv.includes("--ecart"))
      for (const objects of [false, true]) {
        const g = await page.evaluate(([o]) => (window as any).__lumiere.gap(4, 11, o), [objects] as const);
        console.log(`${id} ${q}, ${objects ? "avec les objets" : "murs seuls"} : ${g.n} points, dont ${g.lit} éclairés ; écart moyen ${g.mean.toFixed(4)}, 99 % sous ${g.p99.toFixed(3)} ; décisions différentes ${((100 * g.flips) / g.n).toFixed(2)} % ; dans un faisceau mais à l'ombre : ${g.dark} points pour les règles, ${g.seen} à l'image`);
      }
    if (process.argv.includes("--sols")) {
      // Un sol non éclairé doit paraître plus sombre qu'un sol éclairé, quelle que soit sa matière.
      const pts = await page.evaluate(([s, n]) => (window as any).__lumiere.floors(s, n) as { x: number; y: number; z: number; rule: number; seen: number }[], [Number(arg("pas", "1.5")), Number(arg("vision", "13"))] as const);
      const by = (l: typeof pts) => l.map((p) => p.seen).sort((a, b) => a - b);
      const [lit, dark] = [pts.filter((p) => p.rule >= 0.25), pts.filter((p) => p.rule < 0.25)];
      const at = (l: number[], k: number) => l[Math.min(l.length - 1, Math.floor(l.length * k))] ?? 0;
      const [a, b] = [by(lit), by(dark)];
      // Seuil qui se trompe le moins : ce qu'un œil habitué au lieu finit par lire.
      const cut = [...a, ...b].sort((p, q) => p - q).map((t) => ({ t, bad: a.filter((v) => v < t).length / Math.max(1, a.length) + b.filter((v) => v >= t).length / Math.max(1, b.length) })).sort((p, q) => p.bad - q.bad)[0]!;
      const wrong = dark.filter((p) => p.seen >= cut.t).sort((p, q) => q.seen - p.seen);
      console.log(`${id} ${q}, sols : ${lit.length} places éclairées (clarté médiane ${at(a, 0.5).toFixed(3)}, 10 % sous ${at(a, 0.1).toFixed(3)}), ${dark.length} dans l'ombre (médiane ${at(b, 0.5).toFixed(3)}, 10 % au-dessus de ${at(b, 0.9).toFixed(3)})`);
      console.log(`  dans l'ombre pour les règles, clair à l'œil : ${wrong.length} (${((100 * wrong.length) / Math.max(1, dark.length)).toFixed(0)} %) ; éclairé, sombre à l'œil : ${a.filter((v) => v < cut.t).length}`);
      console.log(`  les pires : ${wrong.slice(0, 14).map((p) => `${p.x};${p.y};${p.z.toFixed(1)}=${p.seen.toFixed(2)}/${p.rule.toFixed(2)}`).join("  ")}`);
      await page.context().close();
      return;
    }
    if (process.argv.includes("--alentours")) {
      // Ce que le joueur a autour de lui paraît-il aussi clair que l'écran le lui dit ? Par tranche de lumière reçue, selon les règles.
      const pts = await page.evaluate(([s, n]) => (window as any).__lumiere.around(s, n) as { x: number; y: number; z: number; rule: number; seen: number }[], [Number(arg("pas", "3")), Number(arg("vision", "13"))] as const);
      const mid = (l: number[]) => [...l].sort((a, b) => a - b)[l.length >> 1] ?? 0;
      const lit = mid(pts.filter((p) => p.rule >= 0.25).map((p) => p.seen));
      console.log(`${id} ${q}, alentours : ${pts.length} places, clarté médiane quand on est éclairé : ${lit.toFixed(3)}`);
      const steps = [0, 0.02, 0.05, 0.09, 0.13, 0.18, 0.25, 0.4, 9];
      for (let i = 0; i + 1 < steps.length; i++) {
        const l = pts.filter((p) => p.rule >= steps[i]! && p.rule < steps[i + 1]!);
        console.log(`  lumière ${steps[i]} à ${steps[i + 1]} : ${l.length} places, clarté ${mid(l.map((p) => p.seen)).toFixed(3)}, dont ${l.filter((p) => p.seen >= lit).length} aussi claires qu'une place éclairée`);
      }
      const bad = pts.filter((p) => p.rule < 0.09 && p.seen >= lit).sort((a, b) => b.seen - a.seen);
      console.log(`  « Dans l'ombre » en un lieu clair : ${bad.length} sur ${pts.filter((p) => p.rule < 0.09).length} ; ${bad.slice(0, 12).map((p) => `${p.x.toFixed(1)};${p.y.toFixed(1)}=${p.seen.toFixed(2)}/${p.rule.toFixed(2)}`).join("  ")}`);
      await page.context().close();
      return;
    }
    for (const v of arg("vue", "0").split(",").map(Number))
      for (const e of arg("etat", ETATS).split(",")) {
        const shot = VIEWS[id as "casino"][v]!(e);
        const r = await page.evaluate((s) => ((window as any).__lumiere.shoot(s), (window as any).__lumiere.shoot(s)), shot);
        if (process.argv.includes("--temps")) console.log(`${id}${v} ${q} ${e} : ${(await page.evaluate((s) => (window as any).__lumiere.paint(s), shot)).toFixed(1)} ms de rendu logiciel`);
        const file = `${out}/${id}${v}-${q}-${e}.png`;
        await page.locator("canvas").first().screenshot({ path: file });
        if (process.argv.includes("--lisible")) {
          // Un laptop terne dans une pièce éclairée : 200 nits au plus, 4 nits de reflets sur le noir.
          const l = await page.evaluate(async (src) => {
            const im = new Image();
            im.src = src;
            await im.decode();
            const c = new OffscreenCanvas(im.width, im.height);
            const g = c.getContext("2d")!;
            g.drawImage(im, 0, 0);
            const d = g.getImageData(0, 0, im.width, im.height).data;
            const lin = (v: number) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
            const nits = Float32Array.from({ length: d.length / 4 }, (_, i) => 4 + 200 * (0.2126 * lin(d[i * 4]!) + 0.7152 * lin(d[i * 4 + 1]!) + 0.0722 * lin(d[i * 4 + 2]!)));
            let [tiles, flat] = [0, 0];
            const T = 40;
            for (let y = 0; y + T <= im.height; y += T) for (let x = 0; x + T <= im.width; x += T) {
              const v: number[] = [];
              for (let j = 0; j < T; j += 2) for (let i = 0; i < T; i += 2) v.push(nits[(y + j) * im.width + x + i]!);
              v.sort((a, b) => a - b);
              tiles++;
              if (v[Math.floor(v.length * 0.95)]! / v[Math.floor(v.length * 0.05)]! < 1.08) flat++;
            }
            const all = [...nits].sort((a, b) => a - b);
            return { median: all[all.length >> 1]!, noir: all.filter((v) => v < 4.4).length / all.length, relief: 1 - flat / tiles };
          }, `data:image/png;base64,${readFileSync(file).toString("base64")}`);
          console.log(`  écran terne : médiane ${l.median.toFixed(1)} nits, ${(100 * l.noir).toFixed(0)} % de noir, relief visible sur ${(100 * l.relief).toFixed(0)} % des carreaux`);
        }
        console.log(file, `${r.calls} appels, ${r.triangles} triangles`);
      }
    await page.context().close();
  })));
  if (process.argv.includes("--sols") || process.argv.includes("--alentours")) process.exitCode = 0;
  else await sheet();
} finally {
  await browser.close();
  await vite.close();
}

async function sheet(): Promise<void> {
  // La planche : une ligne par lieu, cran et vue ; une colonne par état.
  const page = await (await browser.newContext({ viewport: { width: 1920, height: 200 } })).newPage();
  const states = arg("etat", ETATS).split(",");
  const rows = arg("lieu", "casino").split(",").flatMap((id) => arg("vue", "0").split(",").flatMap((v) => arg("cran", "haute").split(",").map((q) => states.map((e) => [`${id}${v}-${q}-${e}`, readFileSync(`${out}/${id}${v}-${q}-${e}.png`).toString("base64")] as const))));
  await page.setContent(`<style>body{margin:0;background:#222;font:600 15px sans-serif;color:#fff}div{display:grid;grid-template-columns:repeat(${states.length},1fr);gap:4px}figure{margin:0;position:relative}img{width:100%;display:block}figcaption{position:absolute;left:6px;top:4px;text-shadow:0 0 4px #000}</style><div>${rows.flat().map(([n, d]) => `<figure><img src="data:image/png;base64,${d}"><figcaption>${n}</figcaption></figure>`).join("")}</div>`);
  await page.screenshot({ path: `${out}/planche.jpg`, type: "jpeg", quality: 88, fullPage: true });
}
