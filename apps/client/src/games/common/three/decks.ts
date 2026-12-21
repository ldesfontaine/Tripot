import * as THREE from "three";
import { ease } from "./ease.js";
import { box, slab, superellipse } from "./shapes.js";
import { canvasTexture, makeCanvas } from "./textures.js";

/* Paquets de cartes : une tranche de papier, un dos dessiné, et une carte volante réutilisée. */

export const CARD = { w: 0.86, h: 1.16 } as const;

export interface DeckLook {
  title: string;
  back: string;
  ink: string;
  /** Dessine le motif du dos dans un repère centré (rayon ≈ 1). */
  motif: (g: CanvasRenderingContext2D) => void;
}

function backTexture(look: DeckLook): THREE.CanvasTexture {
  const W = 384;
  const H = 518;
  const [c, g] = makeCanvas(W, H);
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
  g.font = "800 46px 'Bricolage Grotesque Variable', sans-serif";
  look.title.split("\n").forEach((l, k, all) => g.fillText(l, W / 2, H * 0.84 - (all.length - 1 - k) * 46));
  return canvasTexture(c);
}

export class Deck3D {
  readonly group = new THREE.Group();
  private readonly flyer: THREE.Mesh;

  constructor(look: DeckLook, at: THREE.Vector3, turn: number, anisotropy: number) {
    const map = backTexture(look);
    map.anisotropy = anisotropy;
    const paper = new THREE.MeshStandardMaterial({ color: 0xf6ead4, roughness: 0.85 });
    const back = new THREE.MeshPhysicalMaterial({ map, roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.3 });
    const faces = [paper, paper, back, paper, paper, paper];
    // Quelques strates décalées suffisent à lire « un paquet ».
    for (let k = 0; k < 4; k++) {
      const m = new THREE.Mesh(box(CARD.w, 0.055, CARD.h, 0.012), k === 3 ? faces : paper);
      m.position.set(((k * 7) % 3) * 0.008, 0.03 + k * 0.056, ((k * 5) % 3) * 0.007);
      m.rotation.y = ((k * 11) % 5) * 0.012 - 0.02;
      m.castShadow = m.receiveShadow = true;
      this.group.add(m);
    }
    this.flyer = new THREE.Mesh(box(CARD.w, 0.014, CARD.h, 0.006), faces);
    this.flyer.castShadow = true;
    this.flyer.visible = false;
    this.flyer.position.y = 0.26;
    this.group.add(this.flyer);
    this.group.position.copy(at);
    this.group.rotation.y = turn;
  }

  /** La carte du dessus se soulève, se retourne vers la caméra et disparaît dans la carte lisible. */
  lift(k: number): void {
    const t = ease.inOutSine(k);
    this.flyer.visible = k > 0 && k < 1;
    this.flyer.position.set(0, 0.26 + t * 2.1, t * 0.5);
    this.flyer.rotation.set(t * 0.75, t * 0.5, ease.inOut(k) * Math.PI);
    this.flyer.scale.setScalar(1 + t * 0.35);
  }
}

/** Pion d'attente ronde (jeton) : pièce de cagnotte. */
export function coinGeometry(): THREE.BufferGeometry {
  return slab(new THREE.Shape(superellipse(0.13, 0.13, 2, 28)), 0.035, 0.01, 2);
}
