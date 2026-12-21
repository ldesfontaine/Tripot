import * as THREE from "three";
import { assemble, ball, box, paint, rod, slab, tube, turned } from "../../common/three/shapes.js";

/*
 * Les six pions du Caillou, émaillés à la couleur du joueur sur un socle cerclé de laiton :
 * cagou, benne, pirogue, tortue, savate, nautile. Hauteur ≈ 0,6 ; face vers +z.
 */

export const PAWN_NAMES = ["cagou", "benne", "pirogue", "tortue", "savate", "nautile"] as const;

const IVORY = 0xfff3dc;
const DARK = 0x2b1a2b;
const BRASS = 0xdca450;
const CORAL = 0xe8683f;

const base = (c: number) => [
  paint(turned([[0, 0], [0.18, 0], [0.19, 0.015], [0.185, 0.035], [0.15, 0.05], [0, 0.052]], 40, false), c),
  paint(turned([[0.186, 0], [0.197, 0.008], [0.186, 0.016]], 40, false), BRASS, [0, 0.012, 0]),
];

/** Une savate à plat, talon vers +z. Sert de pion, et traîne en grand sur la terrasse. */
export function savateGeometry(c: number, shade: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(0, -0.245);
  s.bezierCurveTo(0.1, -0.25, 0.092, -0.11, 0.08, -0.04);
  s.bezierCurveTo(0.082, 0.06, 0.135, 0.12, 0.115, 0.2);
  s.bezierCurveTo(0.09, 0.285, -0.07, 0.285, -0.1, 0.2);
  s.bezierCurveTo(-0.125, 0.11, -0.075, 0.04, -0.082, -0.04);
  s.bezierCurveTo(-0.1, -0.13, -0.095, -0.245, 0, -0.245);
  return assemble([
    paint(slab(s, 0.036, 0.012, 4), shade, [0, 0, 0]),
    paint(slab(s, 0.034, 0.012, 4), c, [0, 0.034, 0]),
    paint(tube([[0.01, 0.06, -0.15], [0.055, 0.125, -0.07], [0.09, 0.06, 0.045]], () => 0.017, 18, 10), IVORY),
    paint(tube([[0.01, 0.06, -0.15], [-0.045, 0.125, -0.07], [-0.082, 0.06, 0.045]], () => 0.017, 18, 10), IVORY),
    paint(ball(0.024, 14), IVORY, [0.01, 0.075, -0.15]),
  ]);
}

const MODELS: ((c: number, shade: number) => THREE.BufferGeometry[])[] = [
  // Cagou : corps rond, huppe déployée, bec et pattes corail.
  (c, shade) => [
    paint(ball(0.115, 28), c, [0, 0.27, -0.02], [-0.35, 0, 0], [0.95, 0.92, 1.35]),
    paint(ball(0.085, 20), shade, [0.075, 0.275, -0.05], [-0.25, 0.12, 0.2], [0.42, 0.72, 1.35]),
    paint(ball(0.085, 20), shade, [-0.075, 0.275, -0.05], [-0.25, -0.12, -0.2], [0.42, 0.72, 1.35]),
    paint(tube([[0, 0.31, 0.07], [0, 0.39, 0.12], [0, 0.46, 0.11]], (t) => 0.066 - t * 0.02, 14, 14), c),
    paint(ball(0.064, 22), c, [0, 0.48, 0.115], undefined, [0.95, 0.95, 1.1]),
    paint(new THREE.ConeGeometry(0.021, 0.12, 12), CORAL, [0, 0.468, 0.225], [Math.PI / 2 + 0.16, 0, 0]),
    ...[-0.5, -0.25, 0, 0.25, 0.5].map((a, k) => paint(tube([[0, 0, 0], [a * 0.05, 0.075, -0.06], [a * 0.16, 0.1, -0.17]], (t) => 0.018 * Math.sin(Math.PI * (0.18 + t * 0.8)), 10, 6), k % 2 ? shade : IVORY, [0, 0.52, 0.09])),
    ...[-1, 1].map((s) => paint(ball(0.0125, 10), DARK, [s * 0.05, 0.495, 0.148])),
    ...[-1, 1].map((s) => paint(rod(0.012, 0.16, 8), CORAL, [s * 0.042, 0.12, 0])),
    paint(ball(0.05, 14), shade, [0, 0.235, -0.18], [0.5, 0, 0], [0.8, 0.35, 1.3]),
  ],
  // Benne : pick-up chargé de cocos.
  (c, shade) => {
    const side = new THREE.Shape();
    side.moveTo(-0.23, 0);
    side.lineTo(0.23, 0);
    side.lineTo(0.235, 0.085);
    side.quadraticCurveTo(0.2, 0.115, 0.115, 0.118);
    side.lineTo(0.06, 0.225);
    side.lineTo(-0.045, 0.23);
    side.lineTo(-0.06, 0.12);
    side.lineTo(-0.235, 0.12);
    const body = new THREE.ExtrudeGeometry(side, { depth: 0.17, bevelEnabled: true, bevelSize: 0.016, bevelThickness: 0.018, bevelSegments: 4 });
    body.translate(0, 0, -0.085);
    const turn = (g: THREE.BufferGeometry) => g.rotateY(-0.7).translate(0, 0.075, 0);
    const wheel = (x: number, z: number) => [paint(rod(0.056, 0.05, 22), DARK, [x, 0.045, z], [Math.PI / 2, 0, 0]), paint(rod(0.028, 0.054, 16), IVORY, [x, 0.045, z], [Math.PI / 2, 0, 0])];
    return [
      paint(body, c, [0, 0.05, 0]),
      paint(box(0.075, 0.07, 0.212, 0.01), DARK, [0.013, 0.222, 0]),
      paint(box(0.012, 0.075, 0.15, 0.005), DARK, [0.098, 0.216, 0], [0, 0, 0.48]),
      paint(box(0.15, 0.02, 0.15, 0.006), shade, [-0.15, 0.178, 0]),
      ...([[-0.19, 0.205, 0.035], [-0.13, 0.205, 0.045], [-0.16, 0.205, -0.035], [-0.1, 0.205, -0.025], [-0.145, 0.25, 0.005]] as const).map((p) => paint(ball(0.036, 14), 0xa7683a, [...p])),
      ...[0.145, -0.145].flatMap((x) => [0.1, -0.1].flatMap((z) => wheel(x, z))),
      ...[0.06, -0.06].map((z) => paint(ball(0.018, 12), 0xffe2a0, [0.246, 0.11, z])),
    ].map(turn);
  },
  // Pirogue à balancier, voile gonflée à la couleur du joueur.
  (c, shade) => {
    const sail = new THREE.PlaneGeometry(1, 1, 14, 14);
    const p = sail.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const v = p.getY(i) + 0.5;
      const u = (p.getX(i) + 0.5) * (1 - v * 0.93);
      p.setXYZ(i, u * 0.3 - 0.02, v * 0.46, Math.sin(u * Math.PI) * 0.075 * (1 - v * 0.5));
    }
    sail.computeVertexNormals();
    const back = sail.clone().scale(1, 1, 1);
    back.setIndex([...back.index!.array].reverse());
    back.computeVertexNormals();
    const turn = (g: THREE.BufferGeometry) => g.rotateY(-0.45).translate(0, 0.045, 0);
    return [
      paint(tube([[-0.29, 0.105, 0], [-0.17, 0.045, 0], [0.12, 0.04, 0], [0.29, 0.11, 0]], (t) => 0.062 * Math.sin(Math.PI * (0.06 + t * 0.88)) ** 0.6, 28, 14), shade),
      paint(tube([[-0.18, 0.03, 0.17], [0, 0.02, 0.17], [0.18, 0.035, 0.17]], (t) => 0.026 * Math.sin(Math.PI * (0.08 + t * 0.84)) ** 0.6, 18, 10), 0x8a5434),
      ...[-0.09, 0.1].map((x) => paint(tube([[x, 0.09, -0.03], [x, 0.105, 0.08], [x, 0.045, 0.17]], () => 0.0095, 12, 8), 0x8a5434)),
      paint(rod(0.011, 0.52, 10, 0.006), 0x8a5434, [-0.025, 0.31, 0]),
      paint(sail, c, [0, 0.12, 0]),
      paint(back, c, [0, 0.12, 0]),
    ].map(turn);
  },
  // Tortue du lagon, qui remonte vers la surface.
  (c, shade) => {
    const scutes = [[0, 0], ...[0, 1, 2, 3, 4, 5].map((k) => [Math.cos((k * Math.PI) / 3) * 0.1, Math.sin((k * Math.PI) / 3) * 0.115])];
    const lift = (g: THREE.BufferGeometry) => g.rotateX(0.85).translate(0, 0.27, 0);
    return [
      ...[
        paint(ball(0.185, 32), c, [0, 0, 0], undefined, [0.95, 0.5, 1.12]),
        paint(ball(0.18, 28), IVORY, [0, -0.02, 0], undefined, [0.98, 0.38, 1.15]),
        ...scutes.map(([x, z]) => paint(ball(0.05, 6), shade, [x!, 0.083 - (x! * x! + z! * z!) * 1.9, z!], undefined, [1, 0.42, 1])),
        paint(ball(0.066, 20), IVORY, [0, 0.01, -0.255], undefined, [0.85, 0.8, 1.15]),
        ...[-1, 1].map((s) => paint(ball(0.0125, 8), DARK, [s * 0.043, 0.035, -0.29])),
        ...[-1, 1].map((s) => paint(ball(0.1, 18), IVORY, [s * 0.225, -0.01, -0.1], [0, s * 0.75, s * 0.25], [1.35, 0.17, 0.5])),
        ...[-1, 1].map((s) => paint(ball(0.07, 14), IVORY, [s * 0.14, -0.01, 0.19], [0, s * -0.7, 0], [1.1, 0.2, 0.55])),
      ].map(lift),
      paint(rod(0.026, 0.2, 12, 0.02), BRASS, [0, 0.12, 0.01]),
    ];
  },
  // Savate : plantée debout, prête à partir au marché.
  (c, shade) => {
    const up = (g: THREE.BufferGeometry) => g.rotateX(1.15).rotateY(0.35).translate(0, 0.3, 0);
    return [up(savateGeometry(c, shade))];
  },
  // Nautile : spirale qui s'ouvre, zébrée d'ivoire.
  (c, shade) => {
    const pts: [number, number, number][] = [];
    const turns = 1.7;
    for (let k = 0; k <= 26; k++) {
      const a = (k / 26) * turns * Math.PI * 2;
      const r = 0.018 * Math.exp(a * 0.215);
      pts.push([Math.cos(a) * r, Math.sin(a) * r, 0]);
    }
    const shell = tube(pts, (t) => 0.012 * Math.exp(t * turns * Math.PI * 2 * 0.225), 90, 22);
    const g = paint(shell, c);
    const col = g.attributes.color as THREE.BufferAttribute;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const ivory = new THREE.Color(IVORY);
    const dark = new THREE.Color(shade);
    for (let i = 0; i < pos.count; i++) {
      const a = Math.atan2(pos.getY(i), pos.getX(i));
      const band = Math.sin(a * 11 + Math.hypot(pos.getX(i), pos.getY(i)) * 9);
      if (band > 0.45) col.setXYZ(i, ivory.r, ivory.g, ivory.b);
      else if (band < -0.8) col.setXYZ(i, dark.r, dark.g, dark.b);
    }
    const end = pts.at(-1)!;
    const turn = (x: THREE.BufferGeometry) => x.scale(1.25, 1.25, 1.1).rotateZ(-2.2).rotateY(-0.35).translate(0, 0.3, 0);
    return [
      ...[g, ...[-2, -1, 0, 1, 2].map((k) => paint(tube([[0, 0, 0], [0.03, 0.05, k * 0.014], [0.015 + k * 0.012, 0.11, k * 0.03]], (t) => 0.013 * (1 - t * 0.6), 10, 8), CORAL, [end[0], end[1] - 0.01, 0]))].map(turn),
      paint(rod(0.03, 0.12, 12, 0.022), BRASS, [0, 0.09, 0]),
    ];
  },
];

/** Pion complet du joueur n° `kind`, à sa couleur. */
export function pawnGeometry(kind: number, color: number): THREE.BufferGeometry {
  const shade = new THREE.Color(color).multiplyScalar(0.45).getHex();
  return assemble([...base(color), ...MODELS[kind % MODELS.length]!(color, shade)]);
}
