#!/usr/bin/env tsx
/*
 * La grande salle du casino, toujours aux mêmes places : derrière l'épaule, puis par les yeux. Pour comparer avant et après.
 *   tsx scripts/theheist/salle.ts --out=<dossier> [--q=haute] [--vues=roulette,scene] [--etats=lampes,coupe,torche] [--lieu=casino|rue|metro] [--yeux | --epaule] [--grande] [--avant] [--w=1280 --h=720]
 * jeu : lampes et torche, ce que voit un vigile. lampes : sa torche éteinte. coupe : courant coupé. torche : courant coupé, la torche du vigile allumée. grande : la zone des parties à six et plus ; sinon, la petite.
 * Une ligne par image : dessins et triangles.
 */
import { mkdirSync } from "node:fs";
import { studio } from "./plateau.ts";

/* eslint-disable @typescript-eslint/no-explicit-any */
const arg = (k: string, d = ""): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3) ?? d;
/** x, y, z, cap (degrés), regard vers le haut (radians). */
const CASINO: Record<string, [number, number, number, number, number]> = {
  roulette: [14.3, 12.5, 0, 28, -0.16],
  scene: [20.4, 13.2, 0, 50, 0.02],
  est: [32.8, 11.6, 0, 122, -0.04],
  entree: [21.3, 8.6, 0, 60, -0.02],
  mur: [13, 21.8, 0, 118, -0.05],
  cartes: [23.4, 26.1, 0, -100, -0.22],
  machines: [30.2, 18.4, 0, -40, -0.05],
  balcon: [11.2, 15.4, 3.6, 8, -0.22],
  // Le reste du casino.
  hall: [20, 3.6, 0, 8, -0.06],
  reception: [16.6, 6.2, 0, -100, -0.1],
  portes: [23, 6.6, 0, -90, 0],
  ouest: [2.2, 9.4, 0, 62, -0.06],
  rangees: [10.6, 25.6, 0, -140, -0.05],
  bar: [37.4, 11.4, 0, 48, -0.05],
  salon: [43.6, 25.6, 0, -128, -0.06],
  couloir: [13.4, 29.4, 0, 6, 0],
  coffre: [23, 32.2, 0, 90, -0.04],
  reserve: [2.4, 33, 0, 28, -0.04],
  galerie: [6.4, 13, 3.6, 72, -0.06],
  vip: [38, 12, 3.6, 78, -0.06],
  direction: [23, 29, 3.6, 100, -0.04],
  gaine: [11.3, 15.9, -1.1, 90, 0],
  gaine1: [16.7, 4.4, 0, 86, -0.12],
  gaine2: [37, 4.4, 0, 92, -0.12],
  gaine3: [9.4, 17.6, 0, 10, -0.1],
  gaine4: [3.4, 29.5, 0, 180, -0.12],
};
const RUE: typeof CASINO = {
  hotel: [4.2, 10.4, 0, -60, 0.12],
  hall: [9.2, 1.35, 0, 172, -0.04],
  hall2: [2.4, 2.9, 0, -8, -0.03],
  rueouest: [1.4, 5, 0, 4, 0.05],
  rueest: [45.6, 4.9, 0, 172, 0.05],
  bijoux: [7.4, 9.6, 0, 92, 0.08],
  bijouxint: [4.2, 14.2, 0, 52, -0.06],
  disques: [19, 9.3, 0, 90, 0.12],
  place: [28.4, 5.2, 0, 140, 0.04],
  barrue: [29.6, 8.2, 0, 92, 0.1],
  bar: [26.6, 14, 0, 58, -0.05],
  occasion: [41.4, 8.4, 0, 92, 0.1],
  galerie: [32.2, 2.9, 0, 180, 0.02],
  ruelle: [12.6, 25, 0, 2, 0],
  cour: [15.6, 31.6, 0, 20, 0.02],
  kiosque: [6.9, 5.4, 0, 42, 0.02],
  kiosque2: [40.4, 11.2, 0, -132, 0.04],
  voiture: [21, 7.6, 0, -152, -0.12],
  fourgon: [40.4, 28.8, 0, 30, -0.08],
  bouche: [30.6, 21.4, 0, -36, -0.1],
  trappe: [26.6, 16.4, 3.4, 40, -0.24],
  cabane: [18.6, 14.6, 3.4, 56, 0.04],
  toits: [8.4, 21.4, 3.4, 12, -0.04],
};
/** `rame…` : la rame est à quai. */
const METRO: typeof CASINO = {
  quaia: [2, 12.4, 1.1, 4, 0.06],
  quaib: [54, 19.4, 1.1, 176, 0.06],
  voie: [5, 15.5, 0, 0, 0.1],
  billets: [4.4, 4.4, 1.1, -6, 0.02],
  billets2: [30, 5.4, 1.1, 170, 0],
  portiques: [12.4, 8.6, 1.1, -100, -0.04],
  passerelle: [28, 10.4, 5.1, 74, -0.12],
  couloir: [1.6, 27, 1.1, -2, 0],
  atelier: [44, 29.6, 1.1, 24, -0.05],
  vestiaire: [2.4, 29.6, 1.1, 20, -0.05],
  voie2: [47, 15.5, 0, 168, 0.16],
  rame: [33.4, 12.7, 1.1, 152, 0.02],
  ramededans: [6.4, 15.5, 1.1, 0, 0.02],
  ramebout: [2.6, 11.6, 1.1, 52, 0.02],
};
/** Chaque passage neuf ou fermé, des deux côtés. À voir dans les deux zones. */
Object.assign(METRO, {
  p1: [16.8, 3.6, 1.1, 90, 0], p1b: [14.2, 8.8, 1.1, -48, 0], p2: [38.6, 4.4, 1.1, 135, 0], p2b: [38.4, 9.2, 1.1, -118, 0],
  p3: [15.4, 22.2, 1.1, 90, 0], p3b: [15.4, 28.2, 1.1, -90, 0], p4: [31.4, 21.9, 1.1, 90, 0], p4b: [31.4, 28.2, 1.1, -90, 0], p5: [39.9, 21.7, 1.1, 104, 0], p5b: [38.8, 28.2, 1.1, -90, 0],
  p6: [5.4, 22.4, 1.1, 90, 0], p7: [22.5, 21.9, 1.1, 90, 0], p8: [47.6, 22.4, 1.1, 90, 0], p9: [12.25, 23, 1.1, 90, -0.2], p10: [33.25, 23, 1.1, 90, -0.2], p11: [49.75, 23, 1.1, 90, -0.2],
});
Object.assign(CASINO, {
  p1: [23, 5.6, 0, 90, 0.02], p1b: [21.2, 9.7, 0, -66, 0], p2: [5.8, 25.7, 0, 90, 0], p3: [13.8, 25.2, 0, 90, 0], p4: [32.2, 26, 0, 90, 0], p5: [40.8, 25.4, 0, 90, 0],
  p6: [9.25, 25.9, 0, 90, -0.3], p7: [22.25, 25.7, 0, 90, -0.3], p8: [37.25, 25.8, 0, 90, -0.3], p9: [28.25, 29.3, 3.6, 90, -0.2],
});
Object.assign(RUE, { p1: [32.3, 10.6, 0, 90, 0], p2: [23.4, 9, 0, 0, 0.02], p3: [25.4, 25.2, 0, 0, 0.02], p4: [28.2, 30.4, 0, -90, 0], p5: [20.4, 30.6, 0, 0, 0], p6: [27.6, 20.8, 3.4, 180, 0] });
/** Dehors, dans l'ordre où on le découvre : le fourgon, le coin, le parvis, une allée, une porte. */
Object.assign(CASINO, { change: [23, 11.6, 0, 90, -0.32], caisse: [17.4, 12.2, 0, 0, -0.2] });
Object.assign(METRO, { terminus: [36, 22.4, 1.1, -114, 0.06], terminus2: [22, 19.4, 1.1, -65, 0.06] });
Object.assign(CASINO, { d1: [44, -19.4, 0, 178, 0], d2: [23, -19.6, 0, 90, 0.04], d3: [23, -11.6, 0, 90, 0.12], d4: [33, -9, 0, 128, 0.08], d5: [-3, 6, 0, 88, 0.02], d6: [7.6, -3.6, 0, 124, 0.02], d7: [10, -4, 0, -40, 0.06] });
Object.assign(METRO, { d1: [46, -19.4, 1.1, 178, 0], d2: [28, -19.6, 1.1, 90, 0.04], d3: [28, -11.6, 1.1, 90, 0.12], d4: [40, -9, 1.1, 128, 0.08], d5: [-3, 6, 1.1, 88, 0.02], d6: [8.2, -3.6, 1.1, 124, 0.02], d7: [12, -4, 1.1, -40, 0.06] });
Object.assign(RUE, { d1: [46, 53.6, 0, 182, 0], d2: [21, 53.6, 0, -90, 0.04], d3: [21, 45.6, 0, -90, 0.12], d4: [31, 43, 0, -128, 0.08], d5: [-3, 28, 0, -88, 0.02], d6: [13, 37.8, 0, -124, 0.02], d7: [12, 38, 0, 40, 0.06] });
const lieu = arg("lieu", "casino") as "casino" | "rue" | "metro";
const VUES = { casino: CASINO, rue: RUE, metro: METRO }[lieu];
const out = arg("out", "/tmp/salle");
mkdirSync(out, { recursive: true });
const names = arg("vues", Object.keys(VUES).join(",")).split(",");
const states = arg("etats", "lampes").split(",");
const seats = process.argv.includes("--yeux") ? ["yeux"] : process.argv.includes("--epaule") ? ["epaule"] : ["epaule", "yeux"];
const st = await studio();
try {
  const s = await st.open({ map: lieu, ...(process.argv.includes("--grande") && { names: ["Un", "Deux", "Trois", "Quatre", "Cinq", "Six"] }), round: 1, play: true, calm: true, quality: arg("q", "haute") as "haute", width: Number(arg("w", "1280")), height: Number(arg("h", "720")) });
  await s.page.addStyleTag({ content: ".heist-hud, .heist-veil, .heist-board, .heist-held { visibility: hidden !important }" }).catch(() => undefined);
  if (process.argv.includes("--avant")) await s.page.evaluate(() => (localStorage.setItem("tripot.theheist.matieres", "avant"), (window as any).__heist.stage().applyMatter())), await s.run(200, 50), await s.page.waitForTimeout(3500);
  // La salle arrive et se compile à son heure : on lui donne des images jusque-là.
  for (let i = 0; i < 80 && !(await s.page.evaluate(() => { const t = (window as any).__heist.stage(); return !t.salle || (!!t.salle.group.parent && t.probeAt === 0); })); i++) await s.run(60, 60), await s.page.waitForTimeout(250);
  for (const nom of names) for (const etat of states) {
    const [x, y, z, cap, pitch] = VUES[nom]!;
    const yaw = (cap * Math.PI) / 180;
    await s.page.evaluate(([x, y, z, etat, rame]) => {
      const w = (window as any).__world;
      (window as any).__each = () => {
        // On met la rame à la fin de l'étape d'avant (`Train`) : la partie fait le reste, portes et phares compris.
        if (w.def.event === "rame") {
          w.eventAt = w.tick + 1e6;
          if (w.eventOn !== (rame ? 3 : 0)) (w.eventOn = rame ? 2 : 5), (w.eventEnd = w.tick);
          else if (rame) w.eventEnd = w.tick + 600;
        }
        Object.assign(w.actors[0].body, { x, y, z, vx: 0, vy: 0, vz: 0, k: -1, lamp: etat === "torche" || etat === "jeu" });
        w.actors.slice(1).forEach((a: any, i: number) => Object.assign(a.body, { x: 2 + i, y: 38, z: 0 }));
        if (w.cut !== (etat === "coupe" || etat === "torche")) (w.cut = etat === "coupe" || etat === "torche"), (w.cutAt = w.tick + 1e6), w.def.lamps.forEach((l: any, i: number) => l.mains && (w.light.lamps[i] = !w.cut && (l.place === undefined || w.prizes.some((p: any) => p.at === l.place)) ? 1 : 0)), w.lampRev++;
      };
    }, [x, y, z, etat, nom.startsWith("rame")] as const);
    await s.look(yaw, pitch);
    for (const seat of seats) {
      await s.page.evaluate(([x, y, z, yaw, pitch, eyes]) => {
        const stage = (window as any).__heist.stage();
        const at: [number, number, number] = [x + Math.cos(yaw) * 0.12, y + Math.sin(yaw) * 0.12, z + 1.56];
        stage.shot = eyes ? { from: at, to: [at[0] + Math.cos(yaw) * Math.cos(pitch), at[1] + Math.sin(yaw) * Math.cos(pitch), at[2] + Math.sin(pitch)], fov: 60 } : null;
        if (eyes) stage.chase.dist = 0;
        // L'œil est dans la lampe : son éclat, fait pour être vu de loin, remplirait l'image.
        stage.place.light.air.group.children[2].visible = !eyes;
        // Et dans sa propre tête : cette vue-ci montre le lieu, `gens.ts` montre les mains.
        if (stage.people) stage.people.group.visible = !eyes;
      }, [x, y, z, yaw, pitch, seat === "yeux"] as const);
      await s.run(900, 60);
      const p = await s.page.evaluate(async () => (await (Function("return import('/src/perf.ts')")() as Promise<any>)).readPerf());
      await s.photo(`${out}/${nom}-${etat}-${seat}.png`);
      console.log(`${nom} ${etat} ${seat} : ${p.calls} dessins, ${p.triangles} triangles, ${p.level}`);
    }
  }
} finally {
  await st.close();
}
