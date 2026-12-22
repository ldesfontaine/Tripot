import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { ease, span } from "./ease.js";
import { box, slab, superellipse } from "./shapes.js";
import { canvasTexture, makeCanvas } from "./textures.js";

/*
 * Paquets de cartes : une tranche de papier, un dos dessiné, et une carte volante réutilisée. Le dos et le
 * papier tiennent dans une même texture : un paquet, un appel de dessin.
 */

export const CARD = { w: 0.86, h: 1.16 } as const;

export interface DeckLook {
  title: string;
  back: string;
  ink: string;
  /** Dessine le motif du dos dans un repère centré (rayon ≈ 1). */
  motif: (g: CanvasRenderingContext2D) => void;
}

const W = 384;
const H = 518;
/** Bande de papier nu, sous le dos : les tranches et la face y prennent leur couleur. */
const PAPER = 26;

function backTexture(look: DeckLook): THREE.CanvasTexture {
  const [c, g] = makeCanvas(W, H + PAPER);
  g.fillStyle = "#f6ead4";
  g.fillRect(0, H, W, PAPER);
  g.fillStyle = look.back;
  g.fillRect(0, 0, W, H);
  g.strokeStyle = look.ink;
  g.lineWidth = 7;
  g.beginPath();
  g.roundRect(22, 22, W - 44, H - 44, 34);
  g.stroke();
  g.save();
  g.translate(W / 2, H * 0.42);
  g.scale(96, 96);
  g.fillStyle = look.ink;
  g.strokeStyle = look.ink;
  look.motif(g);
  g.restore();
  g.fillStyle = look.ink;
  g.textAlign = "center";
  g.font = "800 60px 'Bricolage Grotesque Variable', sans-serif";
  look.title.split("\n").forEach((l, k, all) => g.fillText(l, W / 2, H * 0.86 - (all.length - 1 - k) * 58, W - 64));
  return canvasTexture(c);
}

/** Carte ou strate de papier ; `back` : le dessus porte le dos imprimé. */
function sheetGeometry(h: number, r: number, back: boolean): THREE.BufferGeometry {
  const g = box(CARD.w, h, CARD.h, r);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const paper = PAPER / (H + PAPER);
  for (const { start, count, materialIndex } of g.groups)
    for (let i = start; i < start + count; i++) {
      if (back && materialIndex === 2) uv.setY(i, paper + uv.getY(i) * (1 - paper));
      else uv.setXY(i, 0.5, paper * 0.4);
    }
  g.clearGroups();
  return g;
}

export class Deck3D {
  readonly group = new THREE.Group();
  readonly flyer: THREE.Mesh;
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly face = new THREE.Quaternion();
  private readonly basis = new THREE.Matrix4();

  constructor(look: DeckLook, at: THREE.Vector3, turn: number, anisotropy: number) {
    const map = backTexture(look);
    map.anisotropy = anisotropy;
    const material = new THREE.MeshPhysicalMaterial({ map, roughness: 0.55, clearcoat: 0.3, clearcoatRoughness: 0.3 });
    // Quelques strates décalées suffisent à lire « un paquet ».
    const layers = [0, 1, 2, 3].map((k) => sheetGeometry(0.055, 0.012, k === 3).rotateY(((k * 11) % 5) * 0.012 - 0.02).translate(((k * 7) % 3) * 0.008, 0.03 + k * 0.056, ((k * 5) % 3) * 0.007));
    const pack = new THREE.Mesh(mergeGeometries(layers), material);
    for (const g of layers) g.dispose();
    pack.castShadow = pack.receiveShadow = true;
    this.flyer = new THREE.Mesh(sheetGeometry(0.014, 0.006, true), material);
    this.flyer.castShadow = true;
    this.flyer.visible = false;
    this.group.add(pack, this.flyer);
    this.group.position.copy(at);
    this.group.rotation.y = turn;
  }

  /**
   * La carte du dessus glisse hors du paquet, se retourne et vient se placer devant l'objectif, face
   * au joueur, à la place exacte de la carte lisible (`dist` devant la caméra, au milieu de l'écran).
   */
  lift(k: number, camera: THREE.PerspectiveCamera, dist: number): void {
    const { flyer, from, to } = this;
    flyer.visible = k > 0;
    if (!k) return;
    // Le milieu de l'écran, même quand le plateau est décentré.
    to.set(0, 0, 0.5).unproject(camera).sub(camera.position).normalize();
    from.set(0, 0, -1).applyQuaternion(camera.quaternion);
    to.multiplyScalar(dist / to.dot(from)).add(camera.position);
    this.group.worldToLocal(to);
    const slide = ease.inOutSine(span(k, 0, 0.3));
    const go = ease.inOut(span(k, 0.14, 1));
    from.set(0, 0.27 + slide * 0.35, slide * 0.55);
    flyer.position.lerpVectors(from, to, go);
    flyer.position.y += Math.sin(go * Math.PI) * 0.5;
    // Repère d'arrivée : la face (dessous de la carte) vers la caméra, le haut de la carte en haut.
    const e = camera.matrixWorld.elements;
    this.basis.set(-e[0]!, -e[8]!, -e[4]!, 0, -e[1]!, -e[9]!, -e[5]!, 0, -e[2]!, -e[10]!, -e[6]!, 0, 0, 0, 0, 1);
    this.face.setFromRotationMatrix(this.basis);
    // Dans le repère du paquet, tourné d'un quart de rien.
    flyer.quaternion.copy(this.group.quaternion).invert().multiply(this.face);
    flyer.quaternion.slerp(IDENTITY, 1 - ease.inOutSine(span(k, 0.2, 0.92)));
  }

  /** La carte est rangée. */
  put(): void {
    this.flyer.visible = false;
  }
}
const IDENTITY = new THREE.Quaternion();

/** Pièce de cagnotte. */
export function coinGeometry(): THREE.BufferGeometry {
  return slab(new THREE.Shape(superellipse(0.13, 0.13, 2, 28)), 0.035, 0.01, 2);
}
