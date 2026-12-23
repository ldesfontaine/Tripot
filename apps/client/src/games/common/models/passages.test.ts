import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { Animator, Figures } from "./figures.js";
import { loadRig, type Rig } from "./glb.js";
import { CLIMB, LADDER, VAULT, climb, climbPath, ladder, vault, vaultPath } from "./passages.js";

/* Franchissements : mains et pieds touchent le décor aux hauteurs annoncées, et rien ne passe au travers. */

const DIR = join(import.meta.dirname, "../../../../public");
globalThis.fetch = (async (u: string) => {
  const f = join(DIR, u.split("?")[0]!);
  return existsSync(f) ? new Response(readFileSync(f)) : new Response(null, { status: 404 });
}) as typeof fetch;

const PALM = { main_g: [-0.028, -0.05, 0], main_d: [0.028, -0.05, 0], pied_g: [0, -0.085, 0.115], pied_d: [0, -0.085, 0.115] } as const;
const cm = (x: number): string => `${(x * 100).toFixed(1)} cm`;

async function stage(corps: string): Promise<{ rig: Rig; a: Animator; at(limb: string): THREE.Vector3; low(): [number, string] }> {
  const rig = await loadRig(`theheist/animations${corps}`);
  const figs = new Figures(rig, 1);
  const a = new Animator(rig);
  const m = new THREE.Matrix4();
  return {
    rig, a,
    at: (limb) => (figs.put(0, a), (rig.palms?.get(limb)?.clone() ?? new THREE.Vector3(...(PALM[limb as "main_g"] ?? [0, 0, 0]))).applyMatrix4(figs.bone(0, limb, m))),
    low() {
      figs.put(0, a);
      let best: [number, string] = [9, ""];
      for (const b of rig.names) {
        const y = figs.bone(0, b, m).elements[13]!;
        if (b !== "racine" && y < best[0]) best = [y, b];
      }
      return best;
    },
  };
}
/** Laisse les fondus finir sans avancer l'image. */
const settle = (a: Animator): void => (a.update(0), a.update(0.5));

describe.each([["corps jouet", ""], ["corps réaliste", "_vrai"]])("franchissements, %s", (_, corps) => {
  it("enjamber : la paume tient le dessus de 0,45 à 1,15 m", async () => {
    const s = await stage(corps);
    const out: string[] = [];
    for (const h of [VAULT.low, 0.8, VAULT.high]) {
      let worst = 0;
      for (let u = 0; u <= 1; u += 0.02) {
        const p = vaultPath(h, u);
        vault(s.a, h - p.z, -p.x, u < 0.42 ? 0 : (u - 0.42) / 0.58);
        settle(s.a);
        if (-p.x > 0.38 || -p.x < -0.05) continue;
        const palm = s.at("main_g");
        worst = Math.max(worst, Math.hypot(palm.x - 0.27, palm.y - (h - p.z), palm.z + p.x));
        const [y, b] = s.low();
        // Au-dessus de l'obstacle, aucun os ne descend dans la matière.
        if (Math.abs(p.x) < 0.1 && !b.startsWith("main")) expect(y, `${h} ${u.toFixed(2)} ${b}`).toBeGreaterThan(h - p.z - 0.03);
      }
      out.push(`${h} m : ${cm(worst)}`);
      expect(worst, `${h}`).toBeLessThan(0.02);
    }
    console.info("enjambe, main gauche :", out.join(" ; "));
  });

  it("se hisser : les deux paumes puis le pied tiennent le rebord de 1,15 à 2,15 m", async () => {
    const s = await stage(corps);
    const out: string[] = [];
    for (const h of [CLIMB.low, 1.65, CLIMB.high]) {
      const worst = { main: 0, pied: 0 };
      for (let u = 0; u <= 1; u += 0.02) {
        const p = climbPath(h, u);
        const [rise, ahead] = [h - p.z, 0.33 - p.x];
        climb(s.a, rise, ahead);
        settle(s.a);
        if (rise > 0.17 && rise <= CLIMB.reach) for (const [l, x] of [["main_g", 1], ["main_d", -1]] as const) {
          const q = s.at(l);
          worst.main = Math.max(worst.main, Math.hypot(q.y - rise, q.z - ahead - 0.04, Math.abs(q.x) * Math.sign(q.x * x) - (0.205 + 0.03 * (1 - Math.min(1, Math.max(0, (rise - 0.4) / 0.8)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, (rise - 0.4) / 0.8)))))));
        }
        if (rise > 0 && rise < 0.15) worst.pied = Math.max(worst.pied, Math.abs(s.at("pied_g").y - rise));
      }
      out.push(`${h} m : mains ${cm(worst.main)}, pied ${cm(worst.pied)}`);
      expect(worst.main, `${h} mains`).toBeLessThan(0.02);
      expect(worst.pied, `${h} pied`).toBeLessThan(0.03);
    }
    console.info("hisse :", out.join(" ; "));
  });

  it("échelle : chaque main et chaque pied en appui est sur un barreau", async () => {
    const s = await stage(corps);
    let [hand, foot] = [0, 0];
    for (let z = 0; z < 2.4; z += 0.03) {
      ladder(s.a, z);
      settle(s.a);
      const f = (z / LADDER.cycle) % 1;
      for (const [c, d] of [["g", 0], ["d", 0.5]] as const) {
        const near = (y: number): number => Math.abs((((y + z) / LADDER.rung) % 1) - Math.round(((y + z) / LADDER.rung) % 1)) * LADDER.rung;
        if ((f + d) % 1 < 0.48) hand = Math.max(hand, near(s.at(`main_${c}`).y));
        if ((f + d + 0.5) % 1 < 0.48) foot = Math.max(foot, near(s.at(`pied_${c}`).y));
      }
    }
    console.info(`échelle : mains ${cm(hand)}, pieds ${cm(foot)}`);
    expect(hand).toBeLessThan(0.03);
    expect(foot).toBeLessThan(0.03);
  });

  it("ramper : sous 0,95 m, mains à terre et sans glisser", async () => {
    const s = await stage(corps);
    const { duration, speed } = s.rig.clips.get("rampe")!.info;
    let [top, slip, high] = [0, 0, 0];
    let was: THREE.Vector3 | null = null;
    for (let k = 0; k <= 48; k++) {
      s.a.play("rampe", { fade: 0, restart: true, at: (duration * k) / 100 });
      s.a.update(0);
      const p = s.at("main_g");
      top = Math.max(top, s.at("tete").y + 0.38);
      high = Math.max(high, Math.abs(p.y));
      if (was) slip = Math.max(slip, Math.abs(p.z - was.z + (speed! * duration) / 100) / (duration / 100));
      was = p;
    }
    console.info(`rampe : haut ${cm(top)}, main à ${cm(high)} du sol, glisse ${slip.toFixed(2)} m/s`);
    expect(top).toBeLessThan(0.95);
    expect(high).toBeLessThan(0.03);
    // Bras plus courts au bout du geste : le corps réaliste traîne un peu la main.
    expect(slip).toBeLessThan(corps ? 0.36 : 0.25);
  });

  it("la tête d'un garde part avant son buste", async () => {
    const s = await stage(corps);
    const yaw = (bone: string): number => {
      const f = new THREE.Vector3(0, 0, 1);
      const figs = new Figures(s.rig, 1);
      figs.put(0, s.a);
      f.transformDirection(figs.bone(0, bone, new THREE.Matrix4()));
      return Math.atan2(f.x, f.z);
    };
    s.a.update(0);
    const rest = { tete: yaw("tete"), torse: yaw("torse") };
    s.a.add("tete_balaie");
    s.a.update(0.18);
    expect(Math.abs(yaw("tete") - rest.tete)).toBeGreaterThan(0.6);
    expect(Math.abs(yaw("torse") - rest.torse)).toBeLessThan(0.12);
    s.a.update(0.2);
    expect(Math.abs(yaw("torse") - rest.torse)).toBeGreaterThan(0.15);
  });
});
