import * as THREE from "three";
import type { MapDef } from "@tripot/shared/theheist";
import { heroParts, type HeroPart } from "../common/models/vedette.js";
import { lots, place as stand, type Piece } from "./furnish.js";
import { placeMaterial, type Light } from "./place.js";

/*
 * Objets vedettes d'un lieu (docs/VEDETTES.md) : la table de roulette du casino. Au cran bas, ou tant que ses images ne sont pas
 * là, c'est la table simple qui se montre : jamais les deux. Le tri par les murs (sight.ts) range les pièces fixes comme le reste
 * du mobilier ; ce qui tourne suit ce qu'il a gardé.
 */
export class Heroes {
  readonly group = new THREE.Group();
  private readonly pieces: Piece[];
  /** Une pièce fixe triée : ses places sont celles à dessiner. */
  private guide: THREE.InstancedMesh | null = null;
  private readonly wheels: THREE.InstancedMesh[] = [];
  private state: "vide" | "attend" | "pret" = "vide";
  private low = true;
  private old: THREE.Object3D | undefined;
  private gone = false;
  private turned = 0;
  private readonly m = new THREE.Matrix4();
  private readonly spin = new THREE.Matrix4();

  constructor(def: MapDef, private readonly light: Light, private readonly simple: () => THREE.Object3D | undefined, private readonly adopt: (o: THREE.InstancedMesh) => void) {
    this.pieces = lots(def).find((l) => l.model === "table_roulette")?.pieces ?? [];
    this.group.visible = false;
  }

  setLow(low: boolean): void {
    this.low = low;
    if (!low && this.state === "vide" && this.pieces.length) {
      this.state = "attend";
      heroParts("roulette", "bas", "laptop").then((parts) => this.build(parts), () => void (this.state = "vide"));
    }
    this.swap();
  }
  private build(parts: HeroPart[]): void {
    if (this.gone) return parts.forEach((p) => p.geo.dispose());
    for (const p of parts) {
      const mesh = stand(p.geo, placeMaterial(this.light, { images: p.images }), this.pieces);
      this.group.add(mesh);
      if (p.rotor) (mesh.frustumCulled = false), this.wheels.push(mesh);
      else (this.guide ??= mesh), this.adopt(mesh);
    }
    this.state = "pret";
    this.swap();
  }
  private swap(): void {
    this.group.visible = this.state === "pret" && !this.low;
    this.old ??= this.simple();
    // Le tri par les murs décide de `visible` : on passe par les couches.
    if (this.old) this.old.layers.mask = this.group.visible ? 0 : 1;
  }

  /** La roue tourne lentement, comme laissée là par un croupier. */
  update(sec: number): void {
    // La table simple peut arriver après.
    if (this.pieces.length && !this.old) this.swap();
    if (!this.group.visible || !this.guide) return;
    this.turned += sec * 0.35;
    for (const w of this.wheels) {
      w.count = this.guide.visible ? this.guide.count : 0;
      w.visible = w.count > 0;
      for (let i = 0; i < w.count; i++) this.guide.getMatrixAt(i, this.m), w.setMatrixAt(i, this.m.multiply(this.spin.makeRotationY(this.turned)));
      w.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.gone = true;
    for (const o of this.group.children as THREE.InstancedMesh[]) o.geometry.dispose(), (o.material as THREE.Material).dispose(), o.dispose();
  }
}
