#!/usr/bin/env tsx
/*
 * Ce qu'on franchit en sautant, en grimpant et en glissant dans les trois lieux, avec les valeurs d'allure.ts et avec celles d'avant.
 *   tsx scripts/theheist/sauts.ts [--map=rue] [--saut=1.03 --montee=0.32 --chute=0.29 …]
 * De chaque case, on court dans seize directions ; au bord, on saute, au premier moment puis au dernier permis. Un vide franchi : on retombe à la même
 * hauteur ou presque, après être passé au-dessus de plus bas. Ce qui n'est plus franchi est listé.
 */
import { ALLURE } from "../../packages/shared/src/games/theheist/allure.ts";
import { Key, RADIUS, St, Team, newBody, stepBody, toTurn, type Env } from "../../packages/shared/src/games/theheist/body.ts";
import { Cls } from "../../packages/shared/src/games/theheist/classes.ts";
import { MAP_IDS, loadMap } from "../../packages/shared/src/games/theheist/maps.ts";
import type { MapId } from "../../packages/shared/src/games/theheist/props.ts";

const arg = (k: string): string | undefined => process.argv.find((a) => a.startsWith(`--${k}=`))?.slice(k.length + 3);
for (const k of Object.keys(ALLURE) as (keyof typeof ALLURE)[]) if (arg(k) && typeof ALLURE[k] === "number") (ALLURE as Record<string, unknown>)[k] = Number(arg(k));
const NOW = { ...ALLURE };
const BEFORE = { ...ALLURE, cote: 1, recul: 1, pas: 2.3, accroupi: 1.8, elan: 46, frein: 52, retour: 46, saut: 1.0083, montee: 0.36667, chute: 0.36667, enLAir: 15 };

type Cross = Map<string, { from: number[]; to: number[]; gap: number; times: number }>;
function crossings(id: MapId, small: boolean): Cross {
  const { def, space, nav } = loadMap(id, small);
  const out: Cross = new Map();
  const env: Env = { space, things: [], team: Team.Thief, bag: false, jobs: [], gates: [], gateSt: [], ladders: def.ladders, frozen: false, peace: false, emit() {} };
  for (const n of nav.open) {
    const p = nav.nodes[n]!;
    for (let k = 0; k < 16; k++) {
      const a = (k * Math.PI) / 8;
      const [ux, uy] = [Math.cos(a), Math.sin(a)];
      // Un bord à moins d'un mètre vingt devant : sinon, rien à franchir.
      const drop = [0.5, 0.9, 1.3].some((d) => space.groundAt(p.x + ux * d, p.y + uy * d, p.z, 0.05) < p.z - 0.7);
      if (!drop) continue;
      for (const last of [false, true]) {
        const b = Object.assign(newBody(Cls.Technicien), { x: p.x, y: p.y, z: p.z, vx: ux * 5.35, vy: uy * 5.35, face: a });
        const i = { b: Key.Move, dir: k * 16, yaw: toTurn(a), pitch: 0 };
        let [off, low, edge] = [0, p.z, [p.x, p.y]];
        for (let t = 0; t < 110; t++) {
          const ahead = b.ground && space.groundAt(b.x + ux * 0.12, b.y + uy * 0.12, b.z, RADIUS) < b.z - 0.5;
          if (!off && (last ? !b.ground : ahead || !b.ground)) (off = t + 1), (edge = [b.x, b.y]);
          // Au dernier moment : la tolérance après le bord.
          const now = off > 0 && t + 1 >= off + (last ? 5 : 0) && t < off + 8;
          stepBody(b, { ...i, b: Key.Move | (now ? Key.Jump : 0) }, env);
          low = Math.min(low, space.groundAt(b.x, b.y, b.z, 0.05));
          if (off && t > off + 9 && b.ground && b.st === St.Free) break;
        }
        const gap = Math.hypot(b.x - edge[0]!, b.y - edge[1]!);
        if (!off || !b.ground || b.z < p.z - 0.3 || low > p.z - 0.7 || gap < 1) continue;
        const key = `${Math.round(edge[0]! / 2)};${Math.round(edge[1]! / 2)};${Math.round(p.z)}>${Math.round(b.x / 2)};${Math.round(b.y / 2)};${Math.round(b.z)}`;
        const c = out.get(key) ?? { from: [edge[0]!, edge[1]!, p.z], to: [b.x, b.y, b.z], gap, times: 0 };
        c.times++;
        out.set(key, c);
      }
    }
  }
  return out;
}

for (const id of (arg("map") ? [arg("map")] : MAP_IDS) as MapId[])
  for (const small of [true, false]) {
    Object.assign(ALLURE, BEFORE);
    const was = crossings(id, small);
    Object.assign(ALLURE, NOW);
    const is = crossings(id, small);
    // Le même vide se passe parfois d'une case voisine : il n'est perdu que si aucune ne le fait plus.
    const near = (a: number[], b: number[]): boolean => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!) < 2.6 && Math.abs(a[2]! - b[2]!) < 0.6;
    const gone = [...was].filter(([, c]) => ![...is.values()].some((d) => near(c.from, d.from) && near(c.to, d.to)));
    const fresh = [...is].filter(([, c]) => ![...was.values()].some((d) => near(c.from, d.from) && near(c.to, d.to)));
    const say = (c: { from: number[]; to: number[]; gap: number; times: number }): string => `${c.from.map((v) => v.toFixed(1)).join(";")} → ${c.to.map((v) => v.toFixed(1)).join(";")} (${c.gap.toFixed(1)} m, ${c.times} fois)`;
    console.log(`${id}, ${small ? "petite" : "grande"} : ${was.size} vides franchis avant, ${is.size} maintenant${gone.length ? `\n  perdus : ${gone.map(([, c]) => say(c)).join("\n           ")}` : ""}${fresh.length ? `\n  nouveaux : ${fresh.map(([, c]) => say(c)).join("\n             ")}` : ""}`);
  }
