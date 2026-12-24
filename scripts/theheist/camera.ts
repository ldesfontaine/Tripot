#!/usr/bin/env tsx
/*
 * La caméra bouge-t-elle toute seule ? Des robots jouent, leurs trajets sont filmés par l'ancienne caméra d'épaule et par la nouvelle, image par
 * image, sans rendu. On compte, par minute :
 *  - pompe : fois où le recul repart dans l'autre sens après avoir changé de plus de 0,3 m ;
 *  - saut : images où il change de plus de 0,4 m d'un coup ;
 *  - nuque : part du temps à moins d'un mètre du dos.
 *   tsx scripts/theheist/camera.ts [--map=rue,casino,metro] [--secondes=60] [--graines=2]
 *   tsx scripts/theheist/camera.ts trajet [--detail] : un voleur longe les murs et les meubles du casino, toujours le même chemin. Chemin parcouru par
 *     la hauteur, le recul et l'écart de la caméra par rapport au corps, et leur plus grande vitesse.
 *   tsx scripts/theheist/camera.ts coins : arrêté dans un coin, devant chaque ouverture, accroupi, sur une échelle ; ce que montre la caméra posée.
 */
import { Key, St, Team, aimOf, toTurn } from "../../packages/shared/src/games/theheist/body.ts";
import { Brain } from "../../packages/shared/src/games/theheist/bots.ts";
import { Chase } from "../../packages/shared/src/games/theheist/camera.ts";
import { Gate } from "../../packages/shared/src/games/theheist/gates.ts";
import { MAP_IDS } from "../../packages/shared/src/games/theheist/maps.ts";
import type { MapId } from "../../packages/shared/src/games/theheist/props.ts";
import { Rng } from "../../packages/shared/src/games/theheist/rng.ts";
import { Phase, createWorld, playInput, stepWorld, type Actor, type World } from "../../packages/shared/src/games/theheist/sim.ts";

const arg = (k: string, d: string): string => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const SEC = 1 / 60;

/** La caméra d'avant (0.8.0-beta.6), recopiée telle quelle : elle ne sert qu'à comparer. */
class Before {
  dist = 3.4;
  private lift = 1.5;
  private side = 0.5;
  private crowd = 0;
  /** Hauteur au-dessus des pieds et écart, tels qu'à l'image. */
  up = 0;
  out = 0;
  step(w: World, a: Actor, yaw: number, pitch: number): void {
    const { space } = w;
    const b = a.body;
    this.crowd += (Math.max(0, Math.min(1, 1.7 - this.dist)) * 0.75 - this.crowd) * SEC * 6;
    const roof = space.ray(b.x, b.y, b.z + 0.4, b.x, b.y, b.z + 4.4, false) + 0.4;
    const crawl = roof < 1.35;
    const want = crawl ? 1.5 : a.team === Team.Guard ? 2.7 : 3.1;
    this.lift += ((crawl ? 0.72 : b.duck || b.st === St.Slide ? 1.05 : 1.62) - this.lift) * SEC * 10;
    this.side += ((crawl ? 0.16 : 0.52) - this.side) * SEC * 8;
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
    const z = b.z + Math.min(this.lift + (crawl ? 0 : this.crowd), Math.max(0.5, roof - 0.2));
    const side = Math.min(this.side + Math.max(0, 1.5 - this.dist) * 0.4, Math.max(0, space.ray(b.x, b.y, z, b.x + sy, b.y - cy, z, false) - 0.22));
    const [x, y] = [b.x + sy * side, b.y - cy * side];
    const back = (px: number, py: number, far: number): number => space.ray(px, py, z, px - cy * cp * far, py - sy * cp * far, z - sp * far, false);
    const free = back(x, y, want + 0.3) - 0.28;
    let open = free;
    for (const k of [0.34, -0.34]) {
      const [wx, wy] = [x + sy * k, y - cy * k];
      if (space.ray(x, y, z, wx, wy, z, false) < Math.abs(k) - 0.01) continue;
      open = Math.min(open, back(wx, wy, want) - 0.1);
    }
    const hard = Math.max(0.25, Math.min(want, free));
    const d = Math.max(0.25, Math.min(hard, open));
    this.dist = Math.min(hard, this.dist + (d - this.dist) * SEC * (d < this.dist ? 14 : 7));
    this.up = Math.min(w.def.ceiling - 0.45, Math.max(b.z + 0.16, z - sp * this.dist)) - b.z;
    this.out = side;
  }
}

class Count {
  private last = NaN;
  private from = NaN;
  private way = 0;
  pumps = 0;
  jumps = 0;
  close = 0;
  frames = 0;
  see(d: number): void {
    this.frames++;
    if (d < 1) this.close++;
    if (Math.abs(d - this.last) > 0.4) this.jumps++;
    this.last = d;
    if (Number.isNaN(this.from)) this.from = d;
    if (Math.abs(d - this.from) <= 0.3) return;
    const way = Math.sign(d - this.from);
    if (this.way && way !== this.way) this.pumps++;
    this.way = way;
    this.from = d;
  }
  add(o: Count): void {
    (this.pumps += o.pumps), (this.jumps += o.jumps), (this.close += o.close), (this.frames += o.frames);
  }
  /** Retour en jeu : ce n'est pas un mouvement de caméra. */
  cut(): void {
    (this.last = this.from = NaN), (this.way = 0);
  }
}

/** Le long des murs et des meubles, portes et couloirs compris : là où l'ancienne caméra montait et descendait. */
export const WALK: readonly (readonly [number, number])[] = [
  [25.6, 9.2], [13, 9.2], [12.7, 11], [12.7, 16], [12.9, 20.6], [12.7, 24.8], [15.4, 24.9], [18.2, 23.2], [19.8, 19.6], [20, 12.2], [26, 12.2], [26.2, 17.2], [28.6, 18.2], [30.8, 21], [33.2, 23.4], [35.2, 23.6], [35, 16], [34.8, 10],
  [38, 8.6], [44, 9], [41.6, 11.6], [41.7, 18], [41.7, 24.6], [37.4, 24], [35.2, 23.6], [33, 23.4],
];
function walk(): void {
  const w = createWorld(Array.from({ length: 2 }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { maxPlayers: 6, map: "casino", rounds: 1, roundSec: 900 }, 3);
  w.phase = Phase.Play;
  w.phaseEnd = w.eventAt = 1e9;
  for (const t of w.things) t.k = -1;
  const a = w.actors.find((o) => o.team === Team.Thief)!;
  Object.assign(a.body, { x: WALK[0]![0], y: WALK[0]![1], z: 0 });
  const [was, is] = [new Before(), new Chase()];
  const sum = [0, 1].map(() => ({ up: 0, dist: 0, out: 0, vUp: [] as number[], vDist: [] as number[], jumps: 0, near: 0, mean: 0, last: null as null | [number, number, number] }));
  let yaw = 0;
  let long = 0;
  let frames = 0;
  let stuck = 0;
  for (const [x, y] of WALK.slice(1)) {
    let got = false;
    for (let t = 0; t < 420 && !got; t++) {
      const b = a.body;
      const to = Math.atan2(y - b.y, x - b.x);
      const off = Math.atan2(Math.sin(to - yaw), Math.cos(to - yaw));
      // La main tourne la vue vers où l'on va, sans à-coup.
      yaw += Math.max(-4.5 * SEC, Math.min(4.5 * SEC, off * 0.14));
      const [px, py] = [b.x, b.y];
      playInput(w, a.slot, { b: Key.Move, dir: Math.round((to / (2 * Math.PI)) * 256) & 255, yaw: toTurn(yaw), pitch: toTurn(-0.12) }, w.tick);
      stepWorld(w);
      w.events.length = 0;
      long += Math.hypot(b.x - px, b.y - py);
      frames++;
      was.step(w, a, yaw, -0.12);
      const at = is.step(w.space, w.def.ceiling, { x: b.x, y: b.y, z: b.z, k: b.k, duck: b.duck, st: b.st, air: !b.ground }, a.team, yaw, -0.12, SEC);
      const now: [number, number, number][] = [[was.up, was.dist, was.out], [at.z - b.z, is.dist, is.side]];
      now.forEach((v, i) => {
        const c = sum[i]!;
        // La première demi-seconde, elle se pose.
        if (c.last && frames > 30) {
          const [du, dd, ds] = v.map((n, k) => Math.abs(n - c.last![k]!)) as [number, number, number];
          (c.up += du), (c.dist += dd), (c.out += ds), c.vUp.push(du / SEC), c.vDist.push(dd / SEC), (c.jumps += dd > 0.4 ? 1 : 0), (c.near += v[1] < 1 ? 1 : 0), (c.mean += v[1]);
        }
        c.last = v;
      });
      if (process.argv.includes("--detail") && frames % 6 === 0) console.log([b.x, b.y, ...now[0]!, ...now[1]!].map((n) => n.toFixed(2)).join(" "));
      got = Math.hypot(x - b.x, y - b.y) < 0.35;
    }
    if (!got) stuck++, Object.assign(a.body, { x, y });
  }
  const top = (v: number[]): string => [...v].sort((p, q) => p - q)[Math.floor(v.length * 0.99)]!.toFixed(1);
  console.log(`Casino, ${Math.round(long)} m en ${Math.round(frames * SEC)} s${stuck ? `, ${stuck} étapes manquées` : ""}\n\n| Caméra | Hauteur, chemin par 10 m | Hauteur, vitesse (99 %) | Recul, chemin par 10 m | Recul, vitesse (99 %) | Sauts de recul | Écart, chemin par 10 m | Recul moyen | À moins d'un mètre |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|`);
  sum.forEach((c, i) => console.log(`| ${i ? "maintenant" : "avant"} | ${((c.up / long) * 10).toFixed(2)} m | ${top(c.vUp)} m/s | ${((c.dist / long) * 10).toFixed(2)} m | ${top(c.vDist)} m/s | ${c.jumps} | ${((c.out / long) * 10).toFixed(2)} m | ${(c.mean / c.vUp.length).toFixed(2)} m | ${Math.round((c.near / c.vUp.length) * 100)} % |`));
}

function robots(): void {
  console.log("| Lieu | Caméra | Pompe, par minute | Sauts, par minute | À la nuque |\n|---|---|---:|---:|---:|");
  for (const map of arg("map", MAP_IDS.join(",")).split(",") as MapId[]) {
    const [old, now] = [new Count(), new Count()];
    for (let seed = 1; seed <= Number(arg("graines", "2")); seed++) {
      const w = createWorld(Array.from({ length: 4 }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { maxPlayers: 6, map, rounds: 1, roundSec: 180 }, 40 + seed);
      for (const a of w.actors) a.bot = new Brain(new Rng(seed * 17 + a.slot), a.team === Team.Guard ? "vif" : "prudent", a.slot);
      const eyes = w.actors.map(() => ({ was: new Before(), is: new Chase(), old: new Count(), now: new Count(), x: 0, y: 0, down: true }));
      for (let t = 0; t < Number(arg("secondes", "60")) * 60 && w.phase < Phase.Score; ) {
        stepWorld(w);
        w.events.length = 0;
        if (w.phase !== Phase.Play) continue;
        t++;
        for (const a of w.actors) {
          const e = eyes[a.slot]!;
          const b = a.body;
          if (b.st === St.Down || b.k >= 0) {
            e.down = true;
            continue;
          }
          const u = aimOf(a.aim);
          const [yaw, pitch] = [Math.atan2(u.y, u.x), Math.asin(Math.max(-1, Math.min(1, u.z)))];
          if (e.down || Math.hypot(b.x - e.x, b.y - e.y) > 2) e.old.cut(), e.now.cut();
          Object.assign(e, { down: false, x: b.x, y: b.y });
          e.was.step(w, a, yaw, pitch);
          e.is.step(w.space, w.def.ceiling, { x: b.x, y: b.y, z: b.z, k: b.k, duck: b.duck, st: b.st, air: !b.ground }, a.team, yaw, pitch, SEC);
          e.old.see(e.was.dist);
          e.now.see(e.is.dist);
        }
      }
      for (const e of eyes) old.add(e.old), now.add(e.now);
    }
    for (const [name, c] of [["avant", old], ["maintenant", now]] as const) {
      const min = Math.max(1, c.frames) / 3600;
      console.log(`| ${map} | ${name} | ${(c.pumps / min).toFixed(1)} | ${(c.jumps / min).toFixed(1)} | ${Math.round((c.close / Math.max(1, c.frames)) * 100)} % |`);
    }
  }
}
/** Une fois posée : voit-on encore son personnage, et autre chose qu'un mur ? */
function corners(): void {
  type Pose = { x: number; y: number; z: number; duck: number; air: number; yaw: number; pitch: number };
  console.log("| Cas | Caméra | Places | Corps effacé (moins de 0,6 m) | Corps caché par un mur | Mur plein écran | Autre étage |\n|---|---|---:|---:|---:|---:|---:|");
  const all = new Map<string, number[][]>();
  for (const map of MAP_IDS) {
    const w = createWorld(Array.from({ length: 6 }, (_, i) => ({ id: `p${i}`, name: "", color: 0 })), { maxPlayers: 6, map, rounds: 1, roundSec: 180 }, 3);
    w.gates.fill(Gate.Open);
    w.space.extra = [];
    const a = w.actors.find((o) => o.team === Team.Thief)!;
    const cases: Record<string, Pose[]> = { "coins et murs": [], ouvertures: [], accroupi: [], "échelle": [] };
    const rng = new Rng(9);
    for (let i = 0; i < 160; i++) {
      const n = w.nav.nodes[rng.pick(w.nav.open)]!;
      if (n.low || n.room > 0.7) continue;
      for (let k = 0; k < 8; k++) cases["coins et murs"]!.push({ x: n.x, y: n.y, z: n.z, duck: 0, air: 0, yaw: (k * Math.PI) / 4, pitch: -0.12 });
    }
    for (const g of w.def.gates) for (const n of g.kind === "trappe" ? [] : [1, -1]) {
      const [x, y] = g.along === "x" ? [g.x, g.y + n * 1.1] : [g.x + n * 1.1, g.y];
      const z = w.space.groundAt(x, y, g.z0 + 0.3, 0.3);
      const pose = { x, y, z, air: 0, yaw: Math.atan2(g.y - y, g.x - x), pitch: -0.12 };
      if (w.space.ceilingAt(x, y, z, 0.32) < z + 1.8) continue;
      cases.ouvertures!.push({ ...pose, duck: 0 });
      cases.accroupi!.push({ ...pose, duck: 1 });
    }
    for (const l of w.def.ladders) for (const z of [0.4, 0.9, 1.4, 1.9, 2.4, 2.8, 3.2]) if (z < l.z1) for (const pitch of [-0.12, 0.35]) cases["échelle"]!.push({ x: l.x, y: l.y, z: l.z0 + z, duck: 0, air: 1, yaw: l.dir, pitch });
    for (const [name, list] of Object.entries(cases)) for (const p of list) {
      Object.assign(a.body, { x: p.x, y: p.y, z: p.z, duck: p.duck, k: -1, st: St.Free });
      const [was, is] = [new Before(), new Chase()];
      let at = { x: 0, y: 0, z: 0 };
      for (let t = 0; t < 240; t++) was.step(w, a, p.yaw, p.pitch), (at = is.step(w.space, w.def.ceiling, { ...p, k: -1, st: St.Free, air: !!p.air }, a.team, p.yaw, p.pitch, SEC));
      const u = [Math.cos(p.yaw) * Math.cos(p.pitch), Math.sin(p.yaw) * Math.cos(p.pitch), Math.sin(p.pitch)] as const;
      const old = { x: p.x + Math.sin(p.yaw) * was.out - u[0] * was.dist, y: p.y - Math.cos(p.yaw) * was.out - u[1] * was.dist, z: p.z + was.up };
      [old, at].forEach((c, i) => {
        const dist = i ? is.dist : was.dist;
        const ray = w.space.ray(c.x, c.y, c.z, c.x + u[0] * 30, c.y + u[1] * 30, c.z + u[2] * 30, true);
        const tall = p.duck ? 0.6 : 1.1;
        const hid = !w.space.sees(c.x, c.y, c.z, p.x, p.y, p.z + tall);
        // Un plancher entre le milieu du corps et la hauteur de la caméra, là où elle est.
        const floor = Math.abs(w.space.ray(c.x, c.y, p.z + tall, c.x, c.y, c.z, false) - Math.abs(c.z - p.z - tall)) > 0.01;
        const row = all.get(`${name}|${i}`) ?? [];
        row.push([dist < 0.6 ? 1 : 0, hid ? 1 : 0, dist < 0.6 && ray < 1.6 ? 1 : 0, floor ? 1 : 0]);
        all.set(`${name}|${i}`, row);
        if (process.argv.includes("--detail") && i && (dist < 0.6 || hid || floor)) console.log(name, map, p.x.toFixed(1), p.y.toFixed(1), p.z.toFixed(1), "cap", p.yaw.toFixed(2), "recul", dist.toFixed(2), hid ? "caché" : "", floor ? "étage" : "");
      });
    }
  }
  for (const [key, rows] of all) {
    const [name, i] = key.split("|");
    const share = (k: number): string => `${Math.round((rows.reduce((n, r) => n + r[k]!, 0) / rows.length) * 100)} %`;
    console.log(`| ${name} | ${i === "0" ? "avant" : "maintenant"} | ${rows.length} | ${share(0)} | ${share(1)} | ${share(2)} | ${share(3)} |`);
  }
}

if (process.argv.includes("coins")) corners();
else if (process.argv.includes("trajet")) walk();
else robots();
