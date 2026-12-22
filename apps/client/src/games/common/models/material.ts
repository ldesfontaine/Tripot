import * as THREE from "three";

/*
 * Matière des modèles de l'atelier. `dressMaterial` ajoute à n'importe quel matériau éclairé de Three.js ce que
 * portent les géométries : la lueur (que l'attribut d'instance `allume` peut éteindre), la part teintée par le joueur, et le squelette lu dans une texture.
 */

export interface SkinSource {
  /** Une ligne par personnage, trois texels par os. */
  texture: { value: THREE.DataTexture };
}

const SKIN_HEAD = `
uniform sampler2D uBones;
attribute float row; attribute vec4 skinIndex; attribute vec4 skinWeight;
mat4 boneAt(float i) {
  int x = int(i) * 3; int y = int(row);
  vec4 a = texelFetch(uBones, ivec2(x, y), 0); vec4 b = texelFetch(uBones, ivec2(x + 1, y), 0); vec4 c = texelFetch(uBones, ivec2(x + 2, y), 0);
  return mat4(a.x, b.x, c.x, 0.0, a.y, b.y, c.y, 0.0, a.z, b.z, c.z, 0.0, a.w, b.w, c.w, 1.0);
}
mat4 skinOf() {
  mat4 m = boneAt(skinIndex.x) * skinWeight.x;
  if (skinWeight.y > 0.0) m += boneAt(skinIndex.y) * skinWeight.y;
  if (skinWeight.z > 0.0) m += boneAt(skinIndex.z) * skinWeight.z;
  if (skinWeight.w > 0.0) m += boneAt(skinIndex.w) * skinWeight.w;
  return m;
}`;

export function dressMaterial<M extends THREE.Material>(mat: M, o: { skin?: SkinSource; paint?: boolean; allume?: boolean } = {}): M {
  const before = mat.onBeforeCompile;
  const key = mat.customProgramCacheKey.bind(mat);
  const paint = o.paint !== false;
  mat.onBeforeCompile = (s, r) => {
    before.call(mat, s, r);
    let head = "#include <common>";
    if (paint) {
      head += `\nattribute float glow; attribute float tint; varying float vLueur;${o.allume ? " attribute float allume;" : ""}`;
      s.vertexShader = s.vertexShader.replace(
        "#include <color_vertex>",
        `#include <color_vertex>
        vLueur = glow${o.allume ? " * allume" : ""};
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb = color.rgb * mix(vec3(1.0), instanceColor.rgb, tint);
        #endif`,
      );
      s.fragmentShader = s.fragmentShader.replace("#include <common>", "#include <common>\nvarying float vLueur;\n#ifndef LUEUR\n#define LUEUR 1.0\n#endif").replace("#include <opaque_fragment>", "outgoingLight = mix(outgoingLight, vec3(0.0), min(vLueur * LUEUR, 1.0)) + diffuseColor.rgb * vLueur * LUEUR;\n#include <opaque_fragment>");
    }
    if (o.skin) {
      s.uniforms.uBones = o.skin.texture;
      head += SKIN_HEAD;
      s.vertexShader = s.vertexShader
        .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\nobjectNormal = mat3(skinOf()) * objectNormal;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\ntransformed = (skinOf() * vec4(transformed, 1.0)).xyz;");
    }
    s.vertexShader = s.vertexShader.replace("#include <common>", head);
  };
  mat.customProgramCacheKey = () => `${key()}:atelier:${paint}:${!!o.skin}:${!!o.allume}`;
  return mat;
}

/** Matière simple, éclairée par les lampes de la scène. */
export const modelMaterial = (skin?: SkinSource): THREE.MeshLambertMaterial => dressMaterial(new THREE.MeshLambertMaterial({ vertexColors: true }), { skin });
/** Profondeur pour les ombres des personnages : à poser en `customDepthMaterial`. */
export const skinDepthMaterial = (skin: SkinSource): THREE.MeshDepthMaterial => dressMaterial(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), { skin, paint: false });
