import * as THREE from "three";
import { clamp01, ease } from "./ease.js";
import { canvasTexture, makeCanvas } from "./textures.js";

/*
 * Billets de Tripot : papier légèrement cintré, guilloches et rosace dessinées en code. Un petit
 * stock est créé avec le plateau et resservi à chaque paiement (rien n'est alloué en jeu).
 */

const POOL = 8;

function face(unit: string, paper: string, ink: string, accent: string): THREE.CanvasTexture {
  const W = 512;
  const H = 256;
  const [c, g] = makeCanvas(W, H);
  g.fillStyle = paper;
  g.fillRect(0, 0, W, H);
  g.lineWidth = 1.6;
  // Guilloches : faisceaux d'ondes qui se croisent.
  for (let k = 0; k < 26; k++) {
    g.strokeStyle = k % 2 ? ink : accent;
    g.globalAlpha = 0.26;
    g.beginPath();
    for (let x = 0; x <= W; x += 6) g.lineTo(x, H / 2 + Math.sin(x / 58 + k * 0.34) * (26 + k * 3.4));
    g.stroke();
  }
  g.globalAlpha = 1;
  g.strokeStyle = ink;
  g.lineWidth = 7;
  g.beginPath();
  g.roundRect(14, 14, W - 28, H - 28, 26);
  g.stroke();
  // Rosace centrale et unité.
  g.fillStyle = paper;
  g.beginPath();
  g.arc(W / 2, H / 2, 82, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 2.2;
  for (let k = 0; k < 18; k++) {
    g.strokeStyle = k % 2 ? ink : accent;
    g.beginPath();
    g.ellipse(W / 2, H / 2, 80, 30, (k / 18) * Math.PI, 0, Math.PI * 2);
    g.stroke();
  }
  g.fillStyle = accent;
  g.beginPath();
  g.arc(W / 2, H / 2, 36, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = paper;
  g.font = "800 50px 'Bricolage Grotesque Variable', sans-serif";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(unit, W / 2, H / 2 + 3);
  return canvasTexture(c);
}

export class Bills {
  private readonly notes: THREE.Mesh[] = [];
  private next = 0;

  constructor(parent: THREE.Object3D, unit: string, colors = { paper: "#f7e4bd", ink: "#5b2f78", accent: "#d96542" }) {
    const geo = new THREE.PlaneGeometry(0.62, 0.31, 12, 1);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin((pos.getX(i) / 0.62 + 0.5) * Math.PI) * 0.05);
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ map: face(unit, colors.paper, colors.ink, colors.accent), side: THREE.DoubleSide, roughness: 0.75 });
    for (let k = 0; k < POOL; k++) {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.visible = false;
      parent.add(m);
      this.notes.push(m);
    }
  }

  /** Prépare un vol de `n` billets de a vers b ; retourne le pas d'animation (k de 0 à 1). */
  flight(a: THREE.Vector3, b: THREE.Vector3, n: number, height: number): (k: number) => void {
    const used = Array.from({ length: Math.min(n, POOL) }, () => this.notes[this.next++ % POOL]!);
    return (k) =>
      used.forEach((m, i) => {
        const t = clamp01(k * 1.45 - (i / Math.max(1, used.length)) * 0.45);
        m.visible = t > 0 && t < 1;
        m.position.lerpVectors(a, b, ease.inOutSine(t));
        m.position.y += Math.sin(t * Math.PI) * (height + i * 0.07);
        m.rotation.set(-Math.PI / 2 + Math.sin(t * 7 + i) * 0.45, Math.sin(t * 5 + i * 2) * 0.4, t * 2.2 + i * 0.5);
      });
  }
}
