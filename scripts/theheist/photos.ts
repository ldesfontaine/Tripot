#!/usr/bin/env tsx
/* Photos de moments choisis : tsx scripts/theheist/photos.ts [--out=/tmp/th/p] rue:x=24,y=9,yaw=0 … (options : z, pitch, k=poubelle, dessus=1, q=basse, garde=1, w, h, t=ms, ev=1, casse=rayon, grand=1 : à six, vol=0 : sortie ouverte, fusee=1) */
import { mkdirSync } from "node:fs";
import { studio } from "./plateau.ts";

const out = process.argv.find((a) => a.startsWith("--out="))?.slice(6) ?? "/tmp/th/p";
mkdirSync(out, { recursive: true });
const st = await studio();
try {
  const list = process.argv.slice(2).filter((a) => !a.startsWith("--"));
  await Promise.all(list.map(async (spec, i) => {
    const [map, rest = ""] = spec.split(":");
    const o = Object.fromEntries(rest.split(",").filter(Boolean).map((x) => x.split("="))) as Record<string, string>;
    const n = (k: string, d: number) => Number(o[k] ?? d);
    const s = await st.open({ map: map as "rue", play: true, calm: o.vivant !== "1", names: o.grand ? ["Ana", "Bob", "Cléo", "Dan", "Eva", "Flo"] : ["Ana"], round: !!o.garde !== !!o.grand ? 1 : 0, quality: (o.q as "basse") ?? "haute", width: n("w", 1280), height: n("h", 720) });
    await s.page.evaluate(([x, y, z, k, ev, casse]) => {
      const w = (window as any).__world;
      const B = (window as any).__B;
      const b = w.actors[0].body;
      Object.assign(b, { x, y, z, vx: 0, vy: 0, vz: 0, k: k ? B.propIndex(k) : -1 });
      if (b.k >= 0) b.dis = 9e9;
      // Toutes les lampes autour de lui, cassées.
      if (casse) w.def.lamps.forEach((l: any, i: number) => !l.solid && Math.hypot(l.x - x, l.y - y) < Number(casse) && ((w.broken[i] = 1), (w.light.lamps[i] = 0)));
      if (ev) (w.eventOn = Number(ev)), (w.eventEnd = w.tick + 900), Number(ev) === 3 && (w.space.extra = B.train());
    }, [n("x", 10), n("y", 10), n("z", map === "metro" ? 1.1 : 0), o.k ?? "", o.ev ?? "", o.casse ?? ""] as const);
    // `objets=1;3` : les vitrines pleines, par leur rang dans la réserve. `brief=1` : pendant la préparation.
    if (o.objets) await s.page.evaluate(([list, brief]) => {
      const w = (window as any).__world;
      w.prizes = list!.split(";").map((at) => ({ ...w.def.pool[Number(at)], at: Number(at), st: 0, by: -1, t: 0, work: 0 }));
      w.def.lamps.forEach((l: any, i: number) => l.place !== undefined && (w.light.lamps[i] = w.prizes.some((p: any) => p.at === l.place) ? 1 : 0));
      w.lampRev++;
      if (brief) (w.phase = 0), (w.phaseEnd = w.tick + 540);
    }, [o.objets, o.brief ?? ""] as const);
    // `coupe=1` : courant coupé ; `lampe=0` : ma lampe éteinte ; `voleur=x;y` : un voleur robot posé là.
    await s.page.evaluate(([cut, lamp, thief]) => {
      const w = (window as any).__world;
      if (cut) (w.cut = true), w.def.lamps.forEach((l: any, i: number) => l.mains && (w.light.lamps[i] = 0)), w.lampRev++;
      if (lamp === "0") w.actors[0].body.lamp = 0;
      const [x, y] = thief.split(";").map(Number);
      const o = w.actors.find((a: any) => a.slot && a.team !== w.actors[0].team);
      if (thief && o) Object.assign(o.body, { x, y, z: w.actors[0].body.z, vx: 0, vy: 0, vz: 0 });
    }, [o.coupe ?? "", o.lampe ?? "", o.voleur ?? ""] as const);
    if (o.vol) await s.page.evaluate((i) => { const w = (window as any).__world; const t = w.actors.find((a: any) => a.team === 0 && a.slot) ?? w.actors[0]; t.bag = true; Object.assign(w.prizes[0], { st: 1, by: t.slot }); w.exit = i; w.fled = w.openAt = w.tick; }, Number(o.vol));
    // `acc=1` : accroupi ; `ouvert=1` : tous les passages ouverts, 2 : cassés, 3 : verrouillés.
    if (o.acc) await s.press("duck", true);
    if (o.ouvert) await s.page.evaluate((st) => { const w = (window as any).__world; w.gates.fill(st); w.space.extra = []; }, Number(o.ouvert));
    // `muet=1` : sans le texte d'état, pour demander à un œil neuf ce qu'il comprend de l'image seule.
    if (o.muet) await s.page.addStyleTag({ content: ".heist-body, .heist-tip { visibility: hidden !important; }" });
    await s.look(n("yaw", 0), n("pitch", -0.12));
    // `yeux=1` : première personne ; `touches=up;left` : touches tenues.
    if (o.yeux) await s.press("view", true);
    for (const k of (o.touches ?? "").split(";").filter(Boolean)) await s.press(k, true);
    if (o.dessus) await s.page.evaluate(() => ((window as any).__heist.stage().above = true));
    if (o.plan) await s.press("plan", true);
    if (o.fusee) await s.press("alt", true), await s.run(300), await s.press("alt", false);
    await s.run(n("t", 700));
    await s.photo(`${out}/${o.nom ?? `${map}${i}`}.png`);
    console.log(o.nom ?? `${map}${i}`, JSON.stringify(await s.page.evaluate(() => { const p = (window as any).tripotPerf?.() ?? {}; const me = (window as any).__heist.local(); const i = (window as any).__heist.stage().renderer.info; return { appels: i.render.calls, triangles: i.render.triangles, textures: i.memory.textures, me: [me.x, me.y, me.z].map((v: number) => +v.toFixed(1)), p }; })));
  }));
} finally {
  await st.close();
}
