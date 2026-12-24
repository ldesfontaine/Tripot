import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as THREE from "three";
import { Animator, Figures } from "./figures.js";
import { loadModel, loadRig, type Rig } from "./glb.js";

/* Les fichiers livrés par l'atelier tiennent le contrat de docs/MODELES.md. */

const DIR = join(import.meta.dirname, "../../../../public");
const real = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = (async (u: string) => {
    const f = join(DIR, u.split("?")[0]!);
    return existsSync(f) ? new Response(readFileSync(f)) : new Response(null, { status: 404 });
  }) as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = real;
});

// Les objets vedettes, la grande salle, la rue, le métro et le dehors ont leur chargeur et leur test (vedette.test.ts, theheist/salle/*.test.ts).
const files = readdirSync(join(DIR, "models"), { recursive: true, encoding: "utf8" }).filter((f) => !/^(vedette|salle|rue|metro|dehors)/.test(f)).filter((f) => f.endsWith(".glb") && !f.includes("animations")).map((f) => f.slice(0, -4));

describe("modèles de l'atelier", () => {
  it.each(files)("%s : géométrie saine", async (f) => {
    const { parts } = await loadModel(f);
    expect(parts.size).toBeGreaterThan(0);
    for (const [name, g] of parts) {
      const n = g.attributes.position!.count;
      for (const k of ["normal", "color", "glow", "tint"]) expect(g.attributes[k]!.count, `${name}.${k}`).toBe(n);
      expect(g.boundingSphere!.radius).toBeGreaterThan(0.01);
      expect(g.attributes.position!.array.every(Number.isFinite)).toBe(true);
      expect(Math.max(...g.index!.array)).toBeLessThan(n);
    }
  });

  it("le personnage a sa taille, et ses mains suivent ses gestes", async () => {
    const rig = await loadRig("theheist/animations");
    expect(rig.names.length).toBeLessThanOrEqual(25);
    const { parts } = await loadModel("theheist/voleur");
    const box = new THREE.Box3().setFromBufferAttribute(parts.get("voleur")!.attributes.position as THREE.BufferAttribute);
    expect(box.max.y).toBeCloseTo(1.75, 1);
    expect(Math.abs(box.min.y)).toBeLessThan(0.02);
    const figs = new Figures(rig, 2);
    const a = new Animator(rig);
    const hand = (clip: string, at: number) => {
      a.play(clip, { fade: 0, restart: true, at });
      a.update(0);
      figs.put(1, a);
      return new THREE.Vector3().setFromMatrixPosition(figs.bone(1, "main_d", new THREE.Matrix4()));
    };
    expect(hand("caught", 0.3).y).toBeGreaterThan(1.5);
    expect(hand("shoot", 0).z).toBeGreaterThan(0.4);
    expect(hand("idle", 0).y).toBeLessThan(0.95);
  });

  it("un clip en boucle se referme, et les pieds ne passent pas sous le sol", async () => {
    const rig: Rig = await loadRig("theheist/animations");
    const figs = new Figures(rig, 1);
    const m = new THREE.Matrix4();
    for (const c of rig.clips.values()) {
      const n = rig.names.length * 4;
      if (c.info.loop) for (let j = 0; j < n; j++) expect(Math.abs(Math.abs(c.rot[j]!) - Math.abs(c.rot[(c.frames - 1) * n + j]!)), c.name).toBeLessThan(0.01);
      const a = new Animator(rig);
      for (let k = 0; k < 12; k++) {
        a.play(c.name, { fade: 0, restart: true, at: (c.info.duration * k) / 12 });
        a.update(0);
        figs.put(0, a);
        for (const s of ["pied_g", "pied_d"]) expect(figs.bone(0, s, m).elements[13], `${c.name} ${k}`).toBeGreaterThan(0.03);
      }
    }
  });

  it.each(["", "_vrai"])("une arme tenue pointe devant, main gauche dessus, à toutes les allures ; elle suit la visée %s", async (corps) => {
    const rig = await loadRig(`theheist/animations${corps}`);
    const figs = new Figures(rig, 1);
    const [at, to, left] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const m = new THREE.Matrix4();
    for (const [who, hold, two] of [["tireur", "long", true], ["costaud", "court", true], ["technicien", "pistolet", false]] as const) {
      const { points } = await loadModel(`theheist/${who}${corps}`);
      for (const [clip, speed] of [["tenu", 0], ["marche", 2.2], ["course", 5.6]] as const) for (const pitch of [0, -0.5]) {
        const a = new Animator(rig);
        a.lookPitch = pitch;
        let reach = 0;
        for (let k = 0; k < 90; k++) {
          a.upper(`${hold}_${clip}`);
          a.update(1 / 60, speed);
          if (k < 40) continue;
          figs.put(0, a);
          figs.point(0, points.get("bout_arme")!, at, to);
          expect(Math.abs(Math.atan2(to.x, to.z)), `${who} ${clip} cap`).toBeLessThan(0.1);
          expect(Math.abs(Math.asin(to.y) + pitch), `${who} ${clip} hausse`).toBeLessThan(0.12);
          left.setFromMatrixPosition(figs.bone(0, "main_g", m)).sub(at);
          // La main gauche reste à distance constante de la bouche.
          const d = left.length();
          if (two && reach) expect(Math.abs(d - reach), `${who} ${clip} main gauche`).toBeLessThan(0.02);
          reach = d;
        }
      }
    }
  });

  it.each(["", "_vrai"])("assommé, on reste au sol ; relevé, on est debout %s", async (corps) => {
    const rig = await loadRig(`theheist/animations${corps}`);
    const figs = new Figures(rig, 1);
    const m = new THREE.Matrix4();
    const y = (clip: string, t: number, bone: string) => {
      const a = new Animator(rig);
      a.play(clip, { fade: 0, at: t });
      a.update(0);
      figs.put(0, a);
      return figs.bone(0, bone, m).elements[13]!;
    };
    for (const c of ["avant", "arriere"]) {
      expect(rig.clips.get(`tombe_${c}`)!.info.hold).toBe(true);
      for (const b of ["tete", "bassin", "torse"]) {
        const h = y(`tombe_${c}`, 0.7, b);
        expect(h, `${c} ${b}`).toBeGreaterThan(0.1);
        expect(h, `${c} ${b}`).toBeLessThan(0.32);
        expect(Math.abs(h - y(`releve_${c}`, 0, b)), "enchaînement").toBeLessThan(0.02);
      }
      for (let t = 0; t <= 0.7; t += 0.05) for (const b of rig.names) if (b !== "racine") expect(y(`tombe_${c}`, t, b), `${c} ${b} ${t}`).toBeGreaterThan(0);
      expect(y(`releve_${c}`, 0.6, "tete")).toBeGreaterThan(1.25);
    }
  });

  it("un tir va au bout même si la lampe est redemandée à chaque image, puis elle reprend", async () => {
    const rig = await loadRig("theheist/animations");
    const figs = new Figures(rig, 1);
    const a = new Animator(rig);
    const m = new THREE.Matrix4();
    const height = () => (figs.put(0, a), figs.bone(0, "main_d", m).elements[13]!);
    const frame = () => (a.upper("torch"), a.update(1 / 60, 2));
    for (let k = 0; k < 40; k++) frame();
    const low = height();
    a.upper("shoot", { restart: true, fade: 0.06 });
    let top = 0;
    let jump = 0;
    let before = low;
    for (let k = 0; k < 14; k++) {
      frame();
      const h = height();
      top = Math.max(top, h);
      jump = Math.max(jump, Math.abs(h - before));
      before = h;
    }
    expect(top).toBeGreaterThan(low + 0.3);
    // Le bras se lève en 60 ms ; sans fondu il sauterait de plus de 0,6 m en une image.
    expect(jump).toBeLessThan(0.35);
    for (let k = 0; k < 40; k++) frame();
    expect(Math.abs(height() - low)).toBeLessThan(0.15);
  });
});
