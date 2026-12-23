import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { LOW, LYING, TALL } from "@tripot/shared/theheist";
import { Animator, Figures } from "../common/models/figures.js";
import { loadModel, loadRig } from "../common/models/glb.js";

/*
 * Ce qu'on voit d'un personnage est ce qu'un tir touche. Les règles visent un cylindre de 34 cm de rayon : 1,75 m debout, 0,95 m
 * accroupi ; en glissade ou rampant, trois cylindres de 0,95 m dans le sens du regard ; un corps à terre ne se touche pas. On mesure la part de la surface visible qui y tient.
 */

const DIR = join(import.meta.dirname, "../../../public");
globalThis.fetch = (async (u: string) => {
  const f = join(DIR, u.split("?")[0]!);
  return existsSync(f) ? new Response(readFileSync(f)) : new Response(null, { status: 404 });
}) as typeof fetch;

const WHO = { tireur: "long", costaud: "court", technicien: "pistolet", ombre: "" } as const;
const POSES = [
  { name: "debout", h: TALL, speed: 0, duck: false },
  { name: "course", h: TALL, speed: 5.6, duck: false },
  { name: "accroupi", h: LOW, speed: 0, duck: true },
  { name: "accroupi, marche", h: LOW, speed: 1.5, duck: true },
  { name: "rampe", h: LOW, speed: 0, duck: true, clip: "rampe" },
  { name: "glissade", h: LOW, speed: 0, duck: false, clip: "slide" },
] as const;

/** Part de la surface dans le cylindre, et hauteur sous laquelle tient 99 % de la surface. */
async function measure(who: keyof typeof WHO, body: string): Promise<Record<string, { inside: number; top: number }>> {
  const rig = await loadRig(`theheist/animations${body}`);
  const geo = (await loadModel(`theheist/${who}${body}`)).parts.get(body ? `${who}_haut` : who)!;
  const [pos, si, sw, idx] = [geo.attributes.position!, geo.attributes.skinIndex!, geo.attributes.skinWeight!, geo.index!];
  const out: Record<string, { inside: number; top: number }> = {};
  for (const p of POSES) {
    const a = new Animator(rig);
    const figs = new Figures(rig, 1);
    const hold = WHO[who];
    const bones = rig.names.map(() => new THREE.Matrix4());
    let [all, inside] = [0, 0];
    const heights: [number, number][] = [];
    for (let k = 0; k < 6; k++) {
      if ("clip" in p) a.play(p.clip, { fade: 0, restart: true, at: (rig.clips.get(p.clip)!.info.duration * k) / 6 }), a.update(0);
      else {
        a.upper(hold ? `${hold}_${p.speed > 4 ? "course" : p.speed ? "marche" : "tenu"}` : null, { fade: 0.01 });
        for (let i = 0; i < (k ? 6 : 60); i++) a.update(1 / 60, p.speed, p.duck);
      }
      figs.put(0, a);
      const data = figs.texture.value.image.data as unknown as Float32Array;
      rig.names.forEach((_, b) => bones[b]!.set(...(Array.from(data.subarray(b * 12, b * 12 + 12)).concat(0, 0, 0, 1) as Parameters<THREE.Matrix4["set"]>)));
      const v = Array.from({ length: pos.count }, (_, i) => {
        const at = new THREE.Vector3();
        const q = new THREE.Vector3().fromBufferAttribute(pos as THREE.BufferAttribute, i);
        for (let j = 0; j < 4; j++) if (sw.getComponent(i, j) > 0) at.addScaledVector(q.clone().applyMatrix4(bones[si.getComponent(i, j)]!), sw.getComponent(i, j));
        return at;
      });
      for (let t = 0; t < idx.count; t += 3) {
        const [x, y, z] = [v[idx.getX(t)]!, v[idx.getX(t + 1)]!, v[idx.getX(t + 2)]!];
        const area = y.clone().sub(x).cross(z.clone().sub(x)).length();
        const c = x.clone().add(y).add(z).divideScalar(3);
        all += area;
        const along = "clip" in p ? LYING : [0];
        if (along.some((k) => Math.hypot(c.x, c.z - k) < 0.34) && c.y < p.h + 0.08) inside += area;
        heights.push([c.y, area]);
      }
    }
    heights.sort((m, n) => m[0] - n[0]);
    let sum = 0;
    const top = heights.find(([, w]) => (sum += w) > all * 0.99)![0];
    out[p.name] = { inside: inside / all, top };
  }
  return out;
}

describe("zone touchée par les tirs", () => {
  it.each(Object.keys(WHO) as (keyof typeof WHO)[])("%s : le corps réaliste y tient aussi bien que l'ancien", async (who) => {
    const [old, real] = [await measure(who, ""), await measure(who, "_vrai")];
    for (const p of POSES) {
      const [o, r] = [old[p.name]!, real[p.name]!];
      console.info(`${who}, ${p.name} : dans la zone ${(o.inside * 100).toFixed(0)} % puis ${(r.inside * 100).toFixed(0)} % ; haut ${o.top.toFixed(2)} puis ${r.top.toFixed(2)} m, règles ${p.h} m`);
      expect(r.inside, p.name).toBeGreaterThan(p.name === "rampe" ? 0.94 : Math.min(0.8, o.inside - 0.06));
      expect(r.top, p.name).toBeLessThan(Math.max(p.h + 0.1, o.top + 0.05));
    }
  }, 60_000);
});
