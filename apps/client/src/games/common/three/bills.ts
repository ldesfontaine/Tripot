import * as THREE from "three";
import { gentle } from "../prefs.js";
import { ease, lerp, span } from "./ease.js";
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
  private readonly group = new THREE.Group();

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
      this.group.add(m);
      this.notes.push(m);
    }
    parent.add(this.group);
  }

  /** À confier aux ombres mobiles. */
  get mover(): THREE.Object3D {
    return this.group;
  }

  /**
   * Prépare un vol de `n` billets de a vers b ; retourne le pas d'animation (k de 0 à 1). Ils se suivent,
   * se soulèvent à plat, planent, puis se posent l'un sur l'autre. `landed` : à chaque arrivée.
   */
  flight(a: THREE.Vector3, b: THREE.Vector3, n: number, height: number, landed: (last: boolean) => void = () => {}): (k: number) => void {
    const used = Array.from({ length: Math.max(1, Math.min(n, POOL)) }, () => this.notes[this.next++ % POOL]!);
    const lag = Math.min(0.42, (used.length - 1) * 0.085);
    // Chacun suit sa propre courbe, un peu à côté de la ligne droite.
    const nx = -(b.z - a.z);
    const nz = b.x - a.x;
    const l = Math.hypot(nx, nz) || 1;
    const turn = Math.atan2(b.x - a.x, b.z - a.z);
    let down = 0;
    return (k) =>
      used.forEach((m, i) => {
        const start = used.length > 1 ? (i / (used.length - 1)) * lag : 0;
        const t = span(k, start, start + 1 - lag);
        if (t >= 1 && down === i) landed(++down === used.length);
        if (gentle()) return;
        m.visible = t > 0 && t < 1;
        const e = lerp(t, ease.inOutSine(t), 0.75);
        const side = Math.sin(t * Math.PI) * ((i % 3) - 1) * 0.28;
        m.position.lerpVectors(a, b, e);
        m.position.x += (nx / l) * side;
        m.position.z += (nz / l) * side;
        m.position.y += 4 * t * (1 - t) * (height + (i % 2) * 0.12) + (1 - e) * i * 0.012;
        const flutter = Math.sin(t * Math.PI);
        m.rotation.set(-Math.PI / 2 + Math.sin(t * 9 + i) * 0.42 * flutter, Math.sin(t * 7 + i * 2) * 0.35 * flutter, turn + (i - used.length / 2) * 0.12 + Math.sin(t * 5 + i) * 0.4 * flutter, "YXZ");
        // Un peu plus grands en plein vol : on les suit des yeux même de loin.
        m.scale.setScalar((1.05 + flutter * 0.5) * Math.min(1, t * 7) * Math.min(1, (1 - t) * 5));
      });
  }
}
