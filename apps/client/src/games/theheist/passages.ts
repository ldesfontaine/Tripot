import * as THREE from "three";
import { Gate, type GateDef, type GateKind, type MapId } from "@tripot/shared/theheist";
import { assemble, box } from "../common/three/shapes.js";
import { Batch, model, part } from "./objects.js";
import { OPENS, chipped, shadeOf, takesPaint } from "./opens.js";
import { seatOf, spanOf } from "./sight.js";

/*
 * Portes, grilles, volets et fenêtres, dans l'état où le joueur les connaît : un modèle de l'atelier par état, et des formes
 * simples de la même taille tant qu'il n'est pas là. Origine : au milieu du passage, au sol, l'avant vers +Z.
 */

/** Fichier et nœud de chaque état : fermé, ouvert, cassé, verrouillé. */
const FILES: Record<GateKind, { file: string; nodes: readonly (string | null)[] }> = {
  porte: { file: "porte", nodes: ["fermee", "ouverte", "enfoncee", "verrouillee"] },
  entree: { file: "porte", nodes: ["fermee", "ouverte", null, null] },
  grille: { file: "grille_aeration", nodes: ["fermee", "ouverte", null, null] },
  volet: { file: "passe_plat", nodes: ["ferme", "ouvert", "casse", null] },
  fenetre: { file: "vitrine_bijouterie", nodes: ["fermee", "ouverte", "cassee", null] },
  trappe: { file: "trappe", nodes: ["fermee", "ouverte", null, null] },
  // Un treuil : dessiné ici, il n'y en a qu'un.
  treuil: { file: "", nodes: [null, null, null, null] },
};
/** Teintés par l'atelier : ils prennent la peinture par leur couleur d'instance. Les autres la reçoivent sommet par sommet. */
const TINTED: readonly GateKind[] = ["porte", "volet", "entree"];
/** Une entrée ne s'ouvre que de dehors : elle ne porte pas la couleur de ce qu'on ouvre à la main. */
const ENTRY = new THREE.Color(0x7a4a34);
/** Fichiers à charger d'avance. */
export const passageModels = (): string[] => [...Object.values(FILES).map((f) => f.file).filter(Boolean), "conduit"];

type G = THREE.BufferGeometry;
const flat = (g: G): G => (g.index ? g.toNonIndexed() : g);
const slab = (w: number, h: number, d: number, color: number, at: [number, number, number], glow = 0): G => flat(part(box(w, h, d, 0.008), color, at, glow));

const paint = new THREE.Color(OPENS);
/** Repeint un modèle : métal et bois à la couleur de ce qui s'ouvre, écaillée, sans toucher aux creux ni aux poignées. */
function painted(g: G): G {
  const c = g.getAttribute("color") as THREE.BufferAttribute | undefined;
  if (!c) return g;
  const at = g.index;
  const done = new Uint8Array(c.count);
  const n = at ? at.count : c.count;
  for (let i = 0; i < n; i++) {
    const v = at ? at.getX(i) : i;
    if (done[v]) continue;
    done[v] = 1;
    const tone = { r: c.getX(v), g: c.getY(v), b: c.getZ(v) };
    if (!takesPaint(tone) || chipped(Math.floor(i / 3))) continue;
    const k = shadeOf(tone);
    c.setXYZ(v, Math.min(1, paint.r * k), Math.min(1, paint.g * k), Math.min(1, paint.b * k));
  }
  c.needsUpdate = true;
  return g;
}

/** Forme simple d'un passage dans cet état ; null : rien à montrer. */
function plain(g: GateDef, st: number): G | null {
  const [w, h] = [g.w, g.z1 - g.z0];
  if (g.kind === "porte" || g.kind === "entree") {
    if (g.kind === "entree" && st > Gate.Open) return null;
    const leaf = [slab(w, h - 0.04, 0.06, 0xffffff, [w / 2, h / 2, 0]), ...[0.26, 0.72].map((k) => slab(w * 0.75, h * 0.36, 0.08, 0xe6e0e6, [w / 2, h * k, 0])), slab(0.05, 0.05, 0.16, 0xc49a4a, [w * 0.9, 1.05, 0]), ...(st === Gate.Locked ? [slab(0.1, 0.1, 0.1, 0xe0402e, [w * 0.9, 1.3, 0], 0.9)] : [])];
    return assemble(leaf).rotateY(st === Gate.Open || st === Gate.Broken ? 1.75 : 0).translate(-w / 2, 0, 0);
  }
  if (g.kind === "grille") {
    const bars = [0.03, h - 0.03].map((y) => slab(w, 0.06, 0.05, OPENS, [0, y, 0]));
    const slats = Array.from({ length: 9 }, (_, i) => slab(w * 0.9, 0.055, 0.02, OPENS, [0, 0.13 + i * 0.095, 0]));
    const out = assemble([...bars, ...slats]);
    return st === Gate.Shut ? out : out.rotateX(-0.22).translate(w * 0.92, 0, 0.24);
  }
  if (g.kind === "trappe") {
    // Fermée, à fleur de plancher ; ouverte, relevée au bord nord.
    const lid = [slab(w, 0.05, w, OPENS, [0, 0.01, 0]), slab(w * 0.5, 0.02, 0.05, 0xc49a4a, [0, 0.045, w * 0.3])];
    return st === Gate.Shut ? assemble(lid) : st === Gate.Open ? assemble(lid.map((q) => q.translate(0, 0, w / 2).rotateX(-1.75).translate(0, 0, -w / 2))) : null;
  }
  if (g.kind === "treuil") {
    // Un bâti contre la balustrade, un tambour et son câble, une manivelle ; lâché, le câble pend et la manivelle est basculée.
    const loose = st !== Gate.Shut;
    const metal = [slab(0.5, 0.9, 0.08, 0x3a3d42, [0, 0.45, 0.1]), slab(0.62, 0.06, 0.3, 0x3a3d42, [0, 0.03, 0]), slab(0.34, loose ? 0.12 : 0.26, loose ? 0.12 : 0.26, 0xb68b40, [0, 0.68, -0.06])];
    return assemble([...metal, slab(0.05, 0.34, 0.05, OPENS, [0.24, loose ? 0.52 : 0.84, -0.12]), slab(0.05, 0.05, 0.16, 0xc49a4a, [0.24, loose ? 0.36 : 1, -0.18])]);
  }
  if (g.kind === "volet") {
    const n = 8;
    const k = st === Gate.Shut ? 1 : 0.14;
    return assemble(Array.from({ length: n }, (_, i) => slab(w, (h / n) * 0.94 * k, 0.035, 0xffffff, [0, h - ((i + 0.5) * h * k) / n, 0])));
  }
  // Une vitrine : ses montants restent, la vitre est à part.
  const posts = [-0.5, -0.167, 0.167, 0.5].map((k) => slab(0.07, h, 0.1, OPENS, [k * (w - 0.07), h / 2, 0]));
  const rails = [0.035, h - 0.035].map((y) => slab(w, 0.07, 0.1, OPENS, [0, y, 0]));
  const shards = st === Gate.Broken ? [0.1, 0.24, 0.41, 0.58, 0.77, 0.9].map((k, i) => slab(0.16, 0.1 + (i % 3) * 0.09, 0.012, 0xb9c4c8, [(k - 0.5) * w, 0.1 + (i % 2) * (h - 0.24), 0])) : [];
  return assemble([...posts, ...rails, ...shards]);
}

/** Celles qu'on ne dessine que si on les voit : lourdes, et presque toutes derrière un mur. */
const HIDDEN: readonly GateKind[] = ["grille", "entree"];

export class Passages {
  readonly group = new THREE.Group();
  /** Par passage : un lot pour chacun des quatre états, sa vitre, et pour une grille, de quoi savoir si elle se voit. */
  private readonly sets: { lots: readonly (Batch | null)[]; pane: THREE.Mesh | null; at: THREE.Matrix4; seen: (() => boolean) | null }[];
  private readonly all: Batch[] = [];
  /** L'entourage de tôle des bouches. */
  private collar: Batch | null = null;
  /** Par passage, l'état montré ; -1 : rien. */
  private readonly shown: Int8Array;
  private gone = false;

  /** `watch` : une grille compte 1 300 triangles, une entrée 1 100, presque toutes derrière un mur ; on ne dessine que celles qu'on voit. */
  constructor(_id: MapId, private readonly gates: readonly GateDef[], material: THREE.Material, glass: THREE.Material, watch?: (b: THREE.Box3) => () => boolean) {
    this.shown = new Int8Array(gates.length).fill(-2);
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
          if (TINTED.includes(g.kind)) for (let i = 0; i < many; i++) b.mesh.setColorAt(i, g.kind === "entree" ? ENTRY : paint);
          this.all.push(b);
          this.group.add(b.mesh);
          return b;
        });
        shared.set(key, lots);
        void this.dress(g.kind, lots);
      }
      const at = seatOf(g);
      let pane: THREE.Mesh | null = null;
      if (g.kind === "fenetre") {
        pane = new THREE.Mesh(new THREE.PlaneGeometry(g.w, g.z1 - g.z0).translate(0, (g.z1 - g.z0) / 2, 0), glass);
        pane.applyMatrix4(at);
        this.group.add(pane);
      }
      const seen = watch && HIDDEN.includes(g.kind) ? watch(spanOf(g, at)) : null;
      return { lots, pane, at, seen };
    });
    void this.collars(gates.filter((g) => g.kind === "grille").length, material);
  }
  private async dress(kind: GateKind, lots: readonly (Batch | null)[]): Promise<void> {
    const f = FILES[kind];
    if (!f.file) return;
    const parts = await model(f.file);
    f.nodes.forEach((node, st) => {
      const geo = node ? parts?.get(node) : null;
      const b = lots[st];
      if (!geo || !b) return;
      // Un même nœud peut servir deux états : chacun libère le sien.
      const own = f.nodes.indexOf(node) < st ? geo.clone() : geo;
      if (!TINTED.includes(kind)) painted(own);
      if (this.gone) own.dispose();
      else b.mesh.geometry.dispose(), (b.mesh.geometry = own);
    });
  }

  /** L'entourage de tôle de chaque bouche, dans l'épaisseur du mur. */
  private async collars(many: number, material: THREE.Material): Promise<void> {
    const geo = many ? (await model("conduit"))?.get("bouche") : null;
    if (!geo) return;
    if (this.gone) return geo.dispose();
    this.collar = new Batch(geo, material, many);
    this.group.add(this.collar.mesh);
    // Tout se range de nouveau à la prochaine image.
    this.shown.fill(-2);
  }

  /** `st` : l'état que le joueur connaît. Rien à refaire tant que rien ne change, ni ne se cache ou se montre. */
  frame(st: ArrayLike<number>): void {
    let changed = false;
    this.sets.forEach(({ seen }, i) => {
      const now = !seen || seen() ? st[i]! : -1;
      if (this.shown[i] !== now) (this.shown[i] = now), (changed = true);
    });
    if (!changed) return;
    const { collar } = this;
    for (const b of this.all) b.n = 0;
    if (collar) collar.n = 0;
    this.gates.forEach((g, i) => {
      const s = this.sets[i]!;
      const now = this.shown[i]!;
      if (now < 0) return;
      s.lots[now]?.add(s.at);
      if (g.kind === "grille") collar?.add(s.at);
      if (s.pane) s.pane.visible = now === Gate.Shut || now === Gate.Locked;
    });
    for (const b of this.all) b.end();
    collar?.end();
  }

  dispose(): void {
    this.gone = true;
    for (const b of this.collar ? [...this.all, this.collar] : this.all) b.mesh.geometry.dispose(), b.mesh.dispose();
    for (const s of this.sets) s.pane?.geometry.dispose();
  }
}
