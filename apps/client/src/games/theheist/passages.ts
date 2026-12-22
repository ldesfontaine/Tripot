import * as THREE from "three";
import { Gate, type GateDef, type GateKind, type MapId } from "@tripot/shared/theheist";
import { assemble, box } from "../common/three/shapes.js";
import { Batch, model, part } from "./objects.js";

/*
 * Portes, grilles, volets et fenêtres, dans l'état où le joueur les connaît : un modèle de l'atelier par état, et des formes
 * simples de la même taille tant qu'il n'est pas là. Origine : au milieu du passage, au sol, l'avant vers +Z.
 */

/** Fichier et nœud de chaque état : fermé, ouvert, cassé, verrouillé. */
const FILES: Partial<Record<GateKind, { file: string; nodes: readonly (string | null)[]; /** Hauteur de l'ouverture dans le modèle, dont l'origine est au sol. */ sill?: number }>> = {
  porte: { file: "porte", nodes: ["fermee", "ouverte", "enfoncee", "verrouillee"] },
  grille: { file: "grille_aeration", nodes: ["fermee", "ouverte", null, null] },
  volet: { file: "passe_plat", nodes: ["ferme", "ouvert", "casse", null], sill: 1 },
};
/** Menuiserie et vantaux, à la couleur du lieu. */
const PAINT: Record<MapId, number> = { rue: 0x5e3b22, casino: 0x9a3441, metro: 0x41729a };
/** Fichiers à charger d'avance. */
export const passageModels = (): string[] => [...Object.values(FILES).map((f) => f.file), "conduit"];

type G = THREE.BufferGeometry;
const flat = (g: G): G => (g.index ? g.toNonIndexed() : g);
const slab = (w: number, h: number, d: number, color: number, at: [number, number, number], glow = 0): G => flat(part(box(w, h, d, 0.008), color, at, glow));

/** Forme simple d'un passage dans cet état ; null : rien à montrer. */
function plain(g: GateDef, st: number): G | null {
  const [w, h] = [g.w, g.z1 - g.z0];
  if (g.kind === "porte") {
    const leaf = [slab(w, h - 0.04, 0.06, 0x4a2620, [w / 2, h / 2, 0]), ...[0.26, 0.72].map((k) => slab(w * 0.75, h * 0.36, 0.08, 0x613229, [w / 2, h * k, 0])), slab(0.05, 0.05, 0.16, 0xc49a4a, [w * 0.9, 1.05, 0]), ...(st === Gate.Locked ? [slab(0.1, 0.1, 0.1, 0xe0402e, [w * 0.9, 1.3, 0], 0.9)] : [])];
    return assemble(leaf).rotateY(st === Gate.Open || st === Gate.Broken ? 1.75 : 0).translate(-w / 2, 0, 0);
  }
  if (g.kind === "grille") {
    const bars = [0.03, h - 0.03].map((y) => slab(w, 0.06, 0.05, 0x7f868c, [0, y, 0]));
    const slats = Array.from({ length: 9 }, (_, i) => slab(w * 0.9, 0.055, 0.02, 0x656c72, [0, 0.13 + i * 0.095, 0]));
    const out = assemble([...bars, ...slats]);
    return st === Gate.Shut ? out : out.rotateX(-0.22).translate(w * 0.92, 0, 0.24);
  }
  if (g.kind === "volet") {
    const n = 8;
    const k = st === Gate.Shut ? 1 : 0.14;
    return assemble(Array.from({ length: n }, (_, i) => slab(w, (h / n) * 0.94 * k, 0.035, 0x8a5a34, [0, h - ((i + 0.5) * h * k) / n, 0])));
  }
  // Une vitrine : ses montants restent, la vitre est à part.
  const posts = [-0.5, -0.167, 0.167, 0.5].map((k) => slab(0.07, h, 0.1, 0x5e3b22, [k * (w - 0.07), h / 2, 0]));
  const rails = [0.035, h - 0.035].map((y) => slab(w, 0.07, 0.1, 0x5e3b22, [0, y, 0]));
  const shards = st === Gate.Broken ? [0.1, 0.24, 0.41, 0.58, 0.77, 0.9].map((k, i) => slab(0.16, 0.1 + (i % 3) * 0.09, 0.012, 0xb9c4c8, [(k - 0.5) * w, 0.1 + (i % 2) * (h - 0.24), 0])) : [];
  return assemble([...posts, ...rails, ...shards]);
}

export class Passages {
  readonly group = new THREE.Group();
  /** Par passage : un lot pour chacun des quatre états, et sa vitre. */
  private readonly sets: { lots: readonly (Batch | null)[]; pane: THREE.Mesh | null; at: THREE.Matrix4 }[];
  private readonly all: Batch[] = [];
  /** Ce qui ne change pas d'état. */
  private readonly fixed: Batch[] = [];
  private readonly shown: Int8Array;
  private gone = false;

  constructor(id: MapId, gates: readonly GateDef[], material: THREE.Material, glass: THREE.Material) {
    const paint = new THREE.Color(PAINT[id]);
    this.shown = new Int8Array(gates.length).fill(-1);
    // Les passages de même sorte et de même taille partagent leurs maillages.
    const shared = new Map<string, readonly (Batch | null)[]>();
    this.sets = gates.map((g) => {
      const key = `${g.kind}|${g.w}|${(g.z1 - g.z0).toFixed(2)}`;
      let lots = shared.get(key);
      if (!lots) {
        const many = gates.filter((o) => o.kind === g.kind).length;
        lots = [0, 1, 2, 3].map((st) => {
          const geo = plain(g, st);
          if (!geo) return null;
          const b = new Batch(geo, material, many);
          if (g.kind !== "grille") for (let i = 0; i < many; i++) b.mesh.setColorAt(i, paint);
          this.all.push(b);
          this.group.add(b.mesh);
          return b;
        });
        shared.set(key, lots);
        void this.dress(g.kind, lots);
      }
      const at = new THREE.Matrix4().makeRotationY(g.along === "x" ? 0 : Math.PI / 2).setPosition(g.x, g.z0, -g.y);
      let pane: THREE.Mesh | null = null;
      if (g.kind === "fenetre") {
        pane = new THREE.Mesh(new THREE.PlaneGeometry(g.w, g.z1 - g.z0).translate(0, (g.z1 - g.z0) / 2, 0), glass);
        pane.applyMatrix4(at);
        this.group.add(pane);
      }
      return { lots, pane, at };
    });
    void this.collars(gates.flatMap((g, i) => (g.kind === "grille" ? [this.sets[i]!.at] : [])), material);
  }
  private async dress(kind: GateKind, lots: readonly (Batch | null)[]): Promise<void> {
    const f = FILES[kind];
    if (!f) return;
    const parts = await model(f.file);
    f.nodes.forEach((node, st) => {
      const geo = node ? parts?.get(node) : null;
      const b = lots[st];
      if (!geo || !b) return;
      // Un même nœud peut servir deux états : chacun libère le sien.
      const own = f.nodes.indexOf(node) < st ? geo.clone() : geo;
      if (f.sill) own.translate(0, -f.sill, 0);
      if (this.gone) own.dispose();
      else b.mesh.geometry.dispose(), (b.mesh.geometry = own);
    });
  }

  /** L'entourage de tôle de chaque bouche, dans l'épaisseur du mur. */
  private async collars(at: THREE.Matrix4[], material: THREE.Material): Promise<void> {
    const geo = at.length ? (await model("conduit"))?.get("bouche") : null;
    if (!geo) return;
    if (this.gone) return geo.dispose();
    const b = new Batch(geo, material, at.length);
    at.forEach((m) => b.add(m));
    b.end();
    this.fixed.push(b);
    this.group.add(b.mesh);
  }

  /** `st` : l'état que le joueur connaît. Rien à refaire tant que rien ne change. */
  frame(st: ArrayLike<number>): void {
    let changed = false;
    for (let i = 0; i < this.shown.length; i++) if (this.shown[i] !== st[i]) (this.shown[i] = st[i]!), (changed = true);
    if (!changed) return;
    for (const b of this.all) b.n = 0;
    this.sets.forEach((s, i) => {
      const now = this.shown[i]!;
      s.lots[now]?.add(s.at);
      if (s.pane) s.pane.visible = now === Gate.Shut || now === Gate.Locked;
    });
    for (const b of this.all) b.end();
  }

  dispose(): void {
    this.gone = true;
    for (const b of [...this.all, ...this.fixed]) b.mesh.geometry.dispose(), b.mesh.dispose();
    for (const s of this.sets) s.pane?.geometry.dispose();
  }
}
