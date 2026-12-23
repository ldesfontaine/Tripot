import { Frustum, Matrix4, PerspectiveCamera } from "three";
import { describe, expect, it } from "vitest";
import { PROPS, dress, loadMap, Rng } from "@tripot/shared/theheist";
import { Sight } from "./sight.js";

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
  it("vue d'en haut : tout se montre", () => {
    const s = new Sight(def);
    s.thing("t1", chair, 38, 26, 0);
    settle(s);
    s.off = true;
    expect(s.thing("t1", chair, 38, 26, 0)).toBe(true);
  });
});
