import { Box3, Frustum, Matrix4, PerspectiveCamera, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { PROPS, dress, indoorsOf, loadMap, Rng } from "@tripot/shared/theheist";
import { Sight, spanOf } from "./sight.js";

/** Caméra à la place d'un joueur, repère des règles. */
function eye(x: number, y: number, z: number, yaw: number): [PerspectiveCamera, Frustum] {
  const c = new PerspectiveCamera(60, 16 / 9, 0.08, 180);
  c.position.set(x, z, -y);
  c.lookAt(x + Math.cos(yaw), z, -(y + Math.sin(yaw)));
  c.updateMatrixWorld();
  return [c, new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse))];
}
const chair = PROPS.findIndex((p) => p.id === "chaise");

describe("ce qu'un mur cache", () => {
  const { def } = loadMap("casino", false);
  // Dans la grande salle, tourné vers le mur du bar (x = 34).
  const [camera, frustum] = eye(30, 26, 1.7, 0);
  const settle = (s: Sight): void => s.frame(camera, frustum, 1, true);

  it("un objet derrière un mur plein attend, un objet devant se dessine", () => {
    const s = new Sight(def);
    for (const [key, x] of [["t1", 38], ["t2", 32.5]] as const) s.thing(key, chair, x, 26, 0);
    settle(s);
    expect(s.thing("t1", chair, 38, 26, 0)).toBe(false);
    expect(s.thing("t2", chair, 32.5, 26, 0)).toBe(true);
  });
  it("un vrai objet et un joueur déguisé ont toujours la même réponse à la même place", () => {
    const s = new Sight(def);
    const all = dress("casino", false, new Rng(3)).filter((t) => t.k >= 0);
    for (const [i, t] of all.entries()) s.thing(`t${i}`, t.k, t.x, t.y, t.z), s.thing(`a${i}`, t.k, t.x, t.y, t.z);
    settle(s);
    const answers = all.map((t, i) => [s.thing(`t${i}`, t.k, t.x, t.y, t.z), s.thing(`a${i}`, t.k, t.x, t.y, t.z)] as const);
    for (const [a, b] of answers) expect(a).toBe(b);
    expect(answers.some(([a]) => !a)).toBe(true);
  });
  it.each(["rue", "casino", "metro"] as const)("%s : une bouche que l'œil voit se dessine, presque toutes les autres attendent", (id) => {
    const { def: lieu, space, nav } = loadMap(id, false);
    const rng = new Rng(9);
    const grilles = lieu.gates.filter((g) => g.kind === "grille");
    const s = new Sight(lieu);
    const ask = grilles.map((g) => s.place(new Box3(new Vector3(g.x - 0.5, g.z0, -g.y - 0.5), new Vector3(g.x + 0.5, g.z1, -g.y + 0.5))));
    let [drawn, seen] = [0, 0];
    // Un tirage sur trois tombe dehors, d'où l'on ne voit aucune bouche.
    for (let k = 0; k < 240; k++) {
      const n = nav.nodes[rng.pick(nav.open)]!;
      const [x, y, z] = [n.x, n.y, n.z + (n.low ? 0.5 : 1.7)];
      const yaw = rng.range(-3.1, 3.1);
      const [c, f] = eye(x, y, z, yaw);
      s.frame(c, f, 1, true);
      grilles.forEach((g, i) => {
        const shown = ask[i]!();
        if (shown) drawn++;
        // Le milieu de la bouche, des deux côtés du mur.
        const mid = (g.z0 + g.z1) / 2;
        const [dx, dy] = g.along === "x" ? [0, 0.25] : [0.25, 0];
        if (![-1, 1].some((q) => space.sees(x, y, z, g.x + dx * q, g.y + dy * q, mid)) || !f.containsPoint(new Vector3(g.x, mid, -g.y))) return;
        seen++;
        expect(shown, `bouche ${g.x} ; ${g.y}, de ${x} ; ${y} ; ${z}, cap ${yaw.toFixed(2)}`).toBe(true);
      });
    }
    expect(seen).toBeGreaterThan(20);
    expect(drawn / (240 * grilles.length)).toBeLessThan(0.25);
  });
  it.each(["rue", "casino", "metro"] as const)("%s : une entrée que l'œil voit se dessine, de la rue comme du dedans", (id) => {
    const { def: lieu, space, nav } = loadMap(id, false);
    const rng = new Rng(4);
    const s = new Sight(indoorsOf(lieu));
    const ask = lieu.entries.map((g) => s.place(spanOf(g)));
    const count = { dedans: 0, dehors: 0 };
    let drawn = 0;
    for (let k = 0; k < 1500; k++) {
      const n = nav.nodes[Math.floor(rng.range(0, nav.nodes.length))]!;
      const [x, y, z] = [n.x, n.y, n.z + (n.low ? 0.5 : 1.7)];
      const yaw = rng.range(-3.1, 3.1);
      const [c, f] = eye(x, y, z, yaw);
      s.frame(c, f, 1, true);
      lieu.entries.forEach((g, i) => {
        const shown = ask[i]!();
        if (shown) drawn++;
        // Neuf points du battant, dans l'épaisseur du mur : un coin aperçu de loin suffit.
        const [ax, ay] = g.along === "x" ? [1, 0] : [0, 1];
        const bits = [-0.4, 0, 0.4].flatMap((u) => [0.15, 0.5, 0.85].map((h) => [g.x + ax * u * g.w, g.y + ay * u * g.w, g.z0 + (g.z1 - g.z0) * h] as const));
        if (!bits.some(([bx, by, bz]) => f.containsPoint(new Vector3(bx, bz, -by)) && space.sees(x, y, z, bx, by, bz))) return;
        count[x > 0 && y > 0 && x < lieu.w && y < lieu.d ? "dedans" : "dehors"]++;
        expect(shown, `entrée ${g.x} ; ${g.y}, de ${x} ; ${y} ; ${z}, cap ${yaw.toFixed(2)}`).toBe(true);
      });
    }
    expect(count.dedans).toBeGreaterThan(10);
    expect(count.dehors).toBeGreaterThan(10);
    expect(drawn / (1500 * lieu.entries.length)).toBeLessThan(0.3);
  });
  it("vue d'en haut : tout se montre", () => {
    const s = new Sight(def);
    s.thing("t1", chair, 38, 26, 0);
    settle(s);
    s.off = true;
    expect(s.thing("t1", chair, 38, 26, 0)).toBe(true);
  });
});
