import { Buffer, BufferUsage, Geometry, GlProgram, Mesh, Shader, UniformGroup } from "pixi.js";
import { Brush } from "./brush.js";

/* Le pinceau vu par Pixi : un maillage dont on ne renvoie à la carte graphique que la part utilisée. */

const VERT = /* glsl */ `
in vec2 aPosition;
in vec4 aColor;
out vec4 vColor;
uniform mat3 uProjectionMatrix;
uniform mat3 uWorldTransformMatrix;
uniform mat3 uTransformMatrix;
void main() {
  mat3 m = uProjectionMatrix * uWorldTransformMatrix * uTransformMatrix;
  gl_Position = vec4((m * vec3(aPosition, 1.0)).xy, 0.0, 1.0);
  vColor = aColor;
}`;
const FRAG = /* glsl */ `
in vec4 vColor;
out vec4 finalColor;
uniform vec2 uScreen;
uniform float uSeed;
// Vignettage et grain, calculés avec la couleur : ni image, ni passe de plus.
void main() {
  vec2 p = gl_FragCoord.xy / uScreen * 2.0 - 1.0;
  float edge = min(1.0, dot(p, p) * 0.5);
  float shade = 1.0 - 0.55 * pow(edge, 1.3);
  float n = fract(sin(dot(floor(gl_FragCoord.xy * 0.75) + uSeed, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  finalColor = vec4(vColor.rgb * shade + n * 0.022 * vColor.a, vColor.a);
}`;

export class BrushMesh {
  readonly brush = new Brush();
  readonly mesh: Mesh<Geometry, Shader>;
  private readonly verts: Buffer;
  private readonly index: Buffer;
  private readonly geometry: Geometry;
  private readonly look = new UniformGroup({ uScreen: { value: new Float32Array([1, 1]), type: "vec2<f32>" }, uSeed: { value: 0, type: "f32" } });

  constructor() {
    this.verts = new Buffer({ data: this.brush.floats, usage: BufferUsage.VERTEX | BufferUsage.COPY_DST, label: "pinceau" });
    this.index = new Buffer({ data: this.brush.indices, usage: BufferUsage.INDEX | BufferUsage.COPY_DST, label: "pinceau, indices" });
    this.geometry = new Geometry({
      attributes: {
        aPosition: { buffer: this.verts, format: "float32x2", stride: 12, offset: 0 },
        aColor: { buffer: this.verts, format: "unorm8x4", stride: 12, offset: 8 },
      },
      indexBuffer: this.index,
    });
    this.mesh = new Mesh({ geometry: this.geometry, shader: new Shader({ glProgram: GlProgram.from({ vertex: VERT, fragment: FRAG, name: "pinceau" }), resources: { look: this.look } }) });
    // Les bornes d'un maillage qui change sans cesse coûteraient plus cher que de toujours le dessiner.
    this.mesh.cullable = false;
  }

  begin(): Brush {
    this.brush.begin();
    return this.brush;
  }

  /** Taille du dessin en vrais pixels, et graine du grain (fixe si les animations sont réduites). */
  tune(width: number, height: number, seed: number): void {
    const u = this.look.uniforms;
    u.uScreen[0] = width;
    u.uScreen[1] = height;
    u.uSeed = seed;
  }

  end(): void {
    const { verts, count } = this.brush;
    this.mesh.visible = count > 0;
    if (!count) return;
    this.geometry.indexCount = count;
    this.verts.update(verts * 12);
    this.index.update(count * 2);
  }

  destroy(): void {
    this.mesh.destroy();
    this.geometry.destroy(true);
  }
}
