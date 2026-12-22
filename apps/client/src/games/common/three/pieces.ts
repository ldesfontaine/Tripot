import * as THREE from "three";
import { loadModel } from "../models/glb.js";
import { dressMaterial } from "../models/material.js";

/*
 * Pièces de plateau faites à l'atelier (docs/MODELES.md), prêtes pour le jeu. Un fichier qui manque, un réseau
 * qui lâche : le plateau s'ouvre quand même, avec les pièces modelées en code.
 */

export interface PawnModel {
  high: THREE.BufferGeometry;
  low: THREE.BufferGeometry;
}

export interface Pieces {
  pawns: PawnModel[];
  die: THREE.BufferGeometry;
  /** De la case à l'hôtel (MonoFlop). */
  buildings: THREE.BufferGeometry[];
}

/** Dans l'ordre des places à table ; les bâtiments, du plus petit au plus grand. */
export const MONOFLOP_PAWNS = ["cagou", "crabe", "roussette", "tortue", "dugong", "nautile"];
export const MONOFLOP_BUILDINGS = ["case", "maison", "villa", "hotel"];
export const JDP_PAWNS = ["tasse", "reveil", "cactus", "grille-pain", "arrosoir", "lampe"];

/** Au-delà, on joue avec les pièces de secours plutôt que d'attendre. */
const PATIENCE = 8000;

export async function loadPieces(folder: string, pawns: string[], buildings: string[] = []): Promise<Pieces | null> {
  const one = async (name: string) => {
    const { parts } = await loadModel(name);
    const [id] = name.split("/").slice(-1) as [string];
    const high = parts.get(id) ?? [...parts.values()][0]!;
    return { high, low: parts.get(`${id}_bas`) ?? high };
  };
  const all = Promise.all([one("monoflop/de"), ...[...pawns, ...buildings].map((n) => one(`${folder}/${n}`))]);
  const late = new Promise<null>((done) => setTimeout(() => done(null), PATIENCE));
  const got = await Promise.race([all.catch(() => null), late]);
  if (!got) return null;
  const [die, ...rest] = got;
  return { die: die!.high, pawns: rest.slice(0, pawns.length), buildings: rest.slice(pawns.length).map((m) => m.high) };
}

/** Peint la part du joueur dans les couleurs de la pièce : un pion reste un simple maillage. */
export function tinted(model: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const g = model.clone();
  const c = new THREE.Color(color);
  const col = g.attributes.color as THREE.BufferAttribute;
  const tint = g.attributes.tint as THREE.BufferAttribute;
  for (let i = 0; i < col.count; i++) {
    const t = tint.getX(i);
    col.setXYZ(i, col.getX(i) * (1 + (c.r - 1) * t), col.getY(i) * (1 + (c.g - 1) * t), col.getZ(i) * (1 + (c.b - 1) * t));
  }
  g.deleteAttribute("tint");
  return g;
}

/** Émail et résine : un vernis franc, et la lueur des vraies sources de lumière. */
export const pieceMaterial = (roughness: number, clearcoat: number): THREE.MeshPhysicalMaterial =>
  dressMaterial(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness, clearcoat, clearcoatRoughness: 0.14 }));
