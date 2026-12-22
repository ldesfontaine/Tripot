import * as THREE from "three";
import { TILES, type Tile } from "@tripot/shared";
import { ease } from "../../common/three/ease.js";
import { assemble, ball, paint, rod, tube, turned } from "../../common/three/shapes.js";
import { crate } from "./props.js";

/*
 * Les petits lieux des cases spéciales. Chacun a un corps fixe et une pièce mobile, qui joue une
 * courte scène quand un pion s'arrête : l'avion décolle, la barrière se lève, le tampon s'abat.
 */

const WALL = 0xfaf0df;
const ROOF = 0xb8412c;
const WOOD = 0x6e3f2c;
const GLASS = 0x39406c;
const LIT = 0xffd27a;
const STRAW = 0xc79a52;

export interface Place {
  body: THREE.BufferGeometry;
  part: THREE.BufferGeometry;
  /** Pose de la pièce mobile, k de 0 (repos) à 1 (fin de scène, revenue au repos). */
  pose(o: THREE.Object3D, k: number): void;
}

type Parts = THREE.BufferGeometry[];
/** Aller puis retour, avec un palier au milieu. */
const there = (k: number) => ease.inOut(Math.min(1, k * 3)) * (1 - ease.inOut(Math.max(0, k * 3 - 2)));

/** Aéroport : bout de piste, tour de contrôle, aérogare ; l'avion fait un tour de piste. */
function airport(): Place {
  const body: Parts = [
    paint(crate(0.9, 0.012, 0.2), 0x5a4d58, [0, 0.008, 0.16]),
    paint(crate(0.44, 0.1, 0.15), WALL, [-0.16, 0.055, -0.12]),
    paint(crate(0.38, 0.045, 0.152), GLASS, [-0.16, 0.06, -0.117]),
    paint(crate(0.48, 0.016, 0.19), 0xd96542, [-0.16, 0.112, -0.12]),
    paint(rod(0.032, 0.32, 10, 0.026), WALL, [0.24, 0.16, -0.12]),
    paint(rod(0.05, 0.06, 10, 0.066), GLASS, [0.24, 0.345, -0.12]),
    paint(rod(0.074, 0.016, 10), 0xd96542, [0.24, 0.383, -0.12]),
    paint(rod(0.004, 0.09, 4), WOOD, [0.24, 0.43, -0.12]),
  ];
  for (let k = 0; k < 7; k++) body.push(paint(crate(0.06, 0.004, 0.014), 0xf7efe2, [-0.36 + k * 0.12, 0.016, 0.16]));
  const part = assemble([
    paint(turned([[0, -0.17], [0.02, -0.15], [0.03, -0.05], [0.03, 0.08], [0.018, 0.14], [0, 0.16]], 10), 0xfffaf0, undefined, [0, 0, -Math.PI / 2]),
    paint(crate(0.075, 0.008, 0.34), 0xfffaf0, [0, -0.004, 0]),
    paint(crate(0.04, 0.008, 0.13), 0xfffaf0, [-0.135, 0.01, 0]),
    paint(crate(0.045, 0.075, 0.008), 0xd96542, [-0.14, 0.045, 0]),
    ...[-1, 1].map((z) => paint(rod(0.013, 0.05, 7), 0x8c9cff, [0.02, -0.018, z * 0.09], [0, 0, Math.PI / 2])),
  ]);
  return {
    body: assemble(body),
    part,
    pose(o, k) {
      const run = ease.inOutSine(k);
      const a = run * Math.PI * 2;
      const up = Math.sin(run * Math.PI);
      o.position.set(-0.2 + Math.sin(a) * 1.05, 0.055 + up * 0.75, 0.16 - (1 - Math.cos(a)) * 0.55);
      o.rotation.set(-Math.sin(a) * 0.3, a, Math.cos(a) * up * 0.35);
    },
  };
}

/** Abri de la coutume : un toit simple, des nattes, les présents posés au centre ; une étoffe se soulève. */
function shelter(): Place {
  const body: Parts = [
    paint(crate(0.62, 0.016, 0.44), 0xb98a55, [0, 0.01, 0]),
    paint(crate(0.4, 0.006, 0.2), 0xe6cf9f, [0, 0.022, 0.04]),
    paint(crate(0.66, 0.014, 0.24), 0x8b6a45, [0, 0.29, -0.13], [0.32, 0, 0]),
    paint(crate(0.11, 0.05, 0.08), 0xe6d2ac, [-0.13, 0.05, 0.04]),
    paint(ball(0.032, 8), 0x9a6a3c, [0.14, 0.05, 0.03]),
    paint(ball(0.028, 8), 0xb07a44, [0.19, 0.045, 0.07]),
  ];
  for (const x of [-0.28, 0.28]) body.push(paint(rod(0.011, 0.3, 6), WOOD, [x, 0.15, -0.21]), paint(rod(0.011, 0.26, 6), WOOD, [x, 0.13, -0.03]));
  const part = assemble([paint(crate(0.15, 0.035, 0.1), 0x69407b, [0, 0, 0]), paint(crate(0.152, 0.036, 0.018), 0xf0c987, [0, 0, 0])]);
  return { body: assemble(body), part, pose: (o, k) => (o.position.set(0, 0.045 + there(k) * 0.24, 0.06 + there(k) * 0.12), o.rotation.set(there(k) * 0.4, there(k) * 0.6, 0)) };
}

/** Tribu : trois maisons de paille basses autour d'un foyer ; la fumée monte. */
function village(): Place {
  const home = (x: number, z: number, s: number): Parts => [
    paint(rod(0.085, 0.07, 14), 0xd9b98a, [x, 0.035 * s, z], undefined, s),
    paint(turned([[0.125, 0], [0.112, 0.018], [0.085, 0.066], [0.055, 0.116], [0.018, 0.163], [0, 0.17]], 14, false), STRAW, [x, 0.062 * s, z], undefined, s),
    paint(crate(0.036, 0.05, 0.01), 0x3a1f22, [x, 0.028 * s, z + 0.085 * s], undefined, s),
  ];
  const body = [...home(-0.2, -0.08, 1.15), ...home(0.17, -0.12, 1), ...home(0.24, 0.12, 0.8), paint(rod(0.045, 0.01, 10), 0x6b5a52, [-0.02, 0.008, 0.14]), paint(crate(0.06, 0.012, 0.012), WOOD, [-0.02, 0.018, 0.14], [0, 0.6, 0]), paint(crate(0.06, 0.012, 0.012), WOOD, [-0.02, 0.022, 0.14], [0, -0.7, 0])];
  const part = assemble([paint(ball(0.03, 8), 0xff9c4a, [0, 0, 0], undefined, [0.8, 1.2, 0.8]), paint(ball(0.036, 8), 0xe9dfe6, [0.01, 0.075, 0]), paint(ball(0.048, 8), 0xe9dfe6, [-0.012, 0.14, -0.01]), paint(ball(0.034, 8), 0xe9dfe6, [0.02, 0.205, -0.01])]);
  return { body: assemble(body), part, pose: (o, k) => (o.position.set(-0.02, 0.035 + there(k) * 0.05, 0.14), o.scale.set(0.8 + there(k) * 0.5, 0.45 + there(k) * 1.3, 0.8 + there(k) * 0.5)) };
}

/** Un guichet par taxe ; le même gros tampon s'abat devant. */
function counter(t: Tile): Place {
  const booth = (roof: number, stripe: number): Parts => [
    paint(crate(0.42, 0.18, 0.2), WALL, [-0.08, 0.09, -0.12]),
    paint(crate(0.3, 0.075, 0.01), GLASS, [-0.08, 0.115, -0.018]),
    paint(crate(0.44, 0.02, 0.05), WOOD, [-0.08, 0.07, 0]),
    ...Array.from({ length: 6 }, (_, k) => paint(crate(0.078, 0.012, 0.15), k % 2 ? stripe : roof, [-0.275 + k * 0.078, 0.2, 0], [0.38, 0, 0])),
    paint(crate(0.46, 0.016, 0.22), roof, [-0.08, 0.232, -0.12]),
  ];
  const signs: Record<string, () => Parts> = {
    // TGC : la caisse enregistreuse du commerçant.
    tgc: () => [...booth(0xb5382a, 0xfff3dc), paint(crate(0.17, 0.07, 0.12), 0xedb84f, [-0.08, 0.275, -0.12]), paint(crate(0.15, 0.08, 0.03), 0xedb84f, [-0.08, 0.345, -0.15]), paint(crate(0.11, 0.045, 0.01), GLASS, [-0.08, 0.35, -0.13]), paint(crate(0.13, 0.012, 0.05), 0xfff3dc, [-0.08, 0.316, -0.08], [0.4, 0, 0])],
    // Cafat : un bureau d'étages et ses dossiers.
    cafat: () => [...booth(0x69407b, 0xf0e2f4), paint(crate(0.26, 0.15, 0.14), WALL, [-0.08, 0.31, -0.13]), ...[0, 1].map((k) => paint(crate(0.22, 0.03, 0.142), GLASS, [-0.08, 0.28 + k * 0.06, -0.129])), ...[0, 1, 2].map((k) => paint(crate(0.09, 0.022, 0.07), [0xd96542, 0xedb84f, 0x8c9cff][k]!, [0.2, 0.012 + k * 0.022, -0.1], [0, k * 0.3, 0]))],
    // Ruamm : la santé, un flacon et ses cachets.
    ruamm: () => [...booth(0x8c9cff, 0xffffff), paint(rod(0.06, 0.13, 12), 0xd98a3c, [-0.08, 0.305, -0.12]), paint(rod(0.062, 0.035, 12), 0xffffff, [-0.08, 0.385, -0.12]), paint(crate(0.09, 0.06, 0.01), 0xffffff, [-0.08, 0.3, -0.062]), paint(rod(0.024, 0.014, 10), 0xe0568a, [0.18, 0.01, -0.05]), paint(rod(0.024, 0.014, 10), 0xffffff, [0.22, 0.01, -0.1])],
    // Sucre : pain de sucre et bouteille de soda géante.
    sugar: () => [...booth(0xe0568a, 0xfff3dc), paint(turned([[0.05, 0], [0.052, 0.09], [0.02, 0.15], [0.018, 0.19], [0, 0.192]], 12), 0x7a3326, [-0.15, 0.24, -0.12]), paint(rod(0.0535, 0.04, 12), 0xfff3dc, [-0.15, 0.29, -0.12]), ...[[0, 0], [0.06, 0], [0.03, 0.055]].map(([x, y]) => paint(crate(0.052, 0.052, 0.052), 0xffffff, [-0.03 + x!, 0.266 + y!, -0.12]))],
  };
  const part = assemble([paint(ball(0.036, 10), 0x8c3b2a, [0, 0.13, 0]), paint(rod(0.024, 0.08, 9, 0.016), 0x8c3b2a, [0, 0.075, 0]), paint(crate(0.13, 0.03, 0.09), WOOD, [0, 0.03, 0]), paint(crate(0.12, 0.014, 0.08), 0x9b2f3e, [0, 0.008, 0])]);
  return {
    body: assemble([...signs[t.tax!]!(), paint(crate(0.19, 0.012, 0.14), 0xfffaf0, [0.23, 0.008, 0.12])]),
    part,
    pose(o, k) {
      const lift = k < 0.35 ? ease.out(k / 0.35) : k < 0.5 ? 1 - ((k - 0.35) / 0.15) ** 3 : Math.sin(((k - 0.5) / 0.5) * Math.PI) * 0.12;
      o.position.set(0.23, 0.016 + lift * 0.34, 0.12);
      o.rotation.z = lift * -0.25;
    },
  };
}

/** Événement : la roue d'une kermesse, qui tourne quand la vie s'en mêle. */
function wheel(): Place {
  const body = [paint(crate(0.5, 0.03, 0.26), WOOD, [0, 0.016, 0]), ...[-1, 1].map((x) => paint(tube([[x * 0.19, 0.02, -0.04], [0, 0.3, -0.04]], () => 0.014, 1, 5), WOOD)), paint(tube([[0, 0.02, -0.12], [0, 0.3, -0.05]], () => 0.012, 1, 5), WOOD), paint(crate(0.024, 0.05, 0.02), 0xfff3dc, [0, 0.52, 0.02], [0, 0, Math.PI / 4])];
  const part: Parts = [paint(rod(0.205, 0.016, 24), WOOD, [0, 0, 0], [Math.PI / 2, 0, 0]), paint(ball(0.03, 8), 0xfff3dc, [0, 0, 0.02])];
  const tones = [0xd96542, 0xfff3dc, 0x69407b, 0xedb84f];
  for (let k = 0; k < 8; k++) part.push(paint(new THREE.CylinderGeometry(0.19, 0.19, 0.012, 3, 1, false, 0, Math.PI / 4), tones[k % 4]!, [0, 0, 0.012], [Math.PI / 2, (k * Math.PI) / 4, 0]));
  return { body: assemble(body), part: assemble(part), pose: (o, k) => (o.position.set(0, 0.3, 0), o.rotation.set(-0.18, 0, ease.out(k) * Math.PI * 6)) };
}

/** Gendarmerie : poste bleu nuit, guérite, et la barrière qui se lève. */
function gendarmerie(): Place {
  const body = [
    paint(crate(0.4, 0.17, 0.2), WALL, [-0.12, 0.085, -0.12]),
    paint(crate(0.402, 0.03, 0.202), 0x3f5bd0, [-0.12, 0.05, -0.12]),
    ...[-0.24, -0.12, 0].map((x) => paint(crate(0.06, 0.05, 0.006), GLASS, [x, 0.115, -0.018])),
    paint(crate(0.45, 0.02, 0.25), 0x28304f, [-0.12, 0.18, -0.12]),
    paint(crate(0.1, 0.02, 0.03), 0x3a2b30, [-0.12, 0.2, -0.05]),
    paint(ball(0.022, 8), 0x8c9cff, [-0.15, 0.22, -0.05]),
    paint(ball(0.022, 8), 0xe0463a, [-0.09, 0.22, -0.05]),
    paint(crate(0.04, 0.12, 0.04), 0x28304f, [0.16, 0.06, 0.12]),
    // Le fourgon, garé devant.
    paint(crate(0.17, 0.07, 0.075), 0x3f5bd0, [-0.2, 0.055, 0.1]),
    paint(crate(0.12, 0.028, 0.077), 0xe6ecff, [-0.21, 0.066, 0.1]),
    ...[-0.255, -0.145].map((x) => paint(rod(0.018, 0.08, 8), 0x241a20, [x, 0.018, 0.1], [Math.PI / 2, 0, 0])),
  ];
  const part = assemble(Array.from({ length: 6 }, (_, k) => paint(crate(0.062, 0.022, 0.016), k % 2 ? 0xd8412c : 0xfffaf0, [-0.03 - k * 0.062, 0, 0])));
  return { body: assemble(body), part, pose: (o, k) => (o.position.set(0.16, 0.1, 0.15), (o.rotation.z = -there(k) * 1.25)) };
}

/** Camp Est : murs clairs, porche, mirador ; la grille tombe et se relève. */
function camp(): Place {
  const body: Parts = [
    paint(crate(0.62, 0.17, 0.03), 0xb7a5a2, [0, 0.085, -0.2]),
    ...[-1, 1].map((x) => paint(crate(0.03, 0.17, 0.4), 0xa89592, [x * 0.3, 0.085, 0])),
    ...[-1, 1].map((x) => paint(crate(0.2, 0.17, 0.035), 0xc9b8b2, [x * 0.21, 0.085, 0.19])),
    paint(crate(0.24, 0.05, 0.045), 0x8a7474, [0, 0.2, 0.19]),
    paint(crate(0.34, 0.11, 0.12), 0x7c686c, [-0.03, 0.055, -0.08]),
    ...[0, 1, 2, 3].map((k) => paint(crate(0.03, 0.035, 0.004), 0x33262f, [-0.15 + k * 0.08, 0.07, -0.018])),
    paint(crate(0.12, 0.075, 0.12), 0x5a4a50, [0.26, 0.335, -0.16]),
    paint(crate(0.125, 0.03, 0.125), LIT, [0.26, 0.335, -0.16]),
    paint(new THREE.ConeGeometry(0.115, 0.06, 4), 0x33262f, [0.26, 0.402, -0.16], [0, Math.PI / 4, 0]),
  ];
  for (const [x, z] of [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const) body.push(paint(rod(0.008, 0.3, 5), 0x4a3b42, [0.26 + x * 0.045, 0.15, -0.16 + z * 0.045]));
  const part = assemble([...[-2, -1, 0, 1, 2].map((k) => paint(crate(0.012, 0.16, 0.012), 0x33262f, [k * 0.04, 0, 0])), ...[-0.05, 0.05].map((y) => paint(crate(0.2, 0.012, 0.012), 0x33262f, [0, y, 0]))]);
  return { body: assemble(body), part, pose: (o, k) => o.position.set(0, 0.085 + there(Math.min(1, k * 1.05)) * 0.15, 0.2) };
}

/** Place des Cocotiers : le kiosque à musique ; ses lampions montent. */
function kiosk(): Place {
  const body: Parts = [paint(rod(0.24, 0.045, 8), 0xe9d7bd, [0, 0.022, -0.05]), paint(turned([[0.27, 0], [0.2, 0.05], [0.05, 0.12], [0, 0.13]], 8, false), ROOF, [0, 0.27, -0.05]), paint(rod(0.255, 0.018, 8), 0xfff6e6, [0, 0.265, -0.05]), paint(ball(0.02, 8), 0xedb84f, [0, 0.41, -0.05])];
  for (let k = 0; k < 8; k++) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    body.push(paint(rod(0.009, 0.22, 5), 0xfff6e6, [Math.cos(a) * 0.21, 0.155, -0.05 + Math.sin(a) * 0.21]));
  }
  const part = assemble(Array.from({ length: 10 }, (_, k) => {
    const a = (k / 10) * Math.PI * 2;
    return paint(ball(0.022, 7), [0xffd27a, 0xe0568a, 0xd96542, 0xfff3dc, 0x8c9cff][k % 5]!, [Math.cos(a) * 0.26, 0, Math.sin(a) * 0.26]);
  }));
  return { body: assemble(body), part, pose: (o, k) => (o.position.set(0, 0.25 + there(k) * 0.24, -0.05), (o.rotation.y = ease.inOut(k) * Math.PI), o.scale.setScalar(1 + there(k) * 0.25)) };
}

/** Le lieu d'une case spéciale ; null pour un terrain. */
export function makePlace(i: number): Place | null {
  const t = TILES[i]!;
  switch (t.kind) {
    case "airport":
      return airport();
    case "custom":
      return shelter();
    case "tribe":
      return village();
    case "tax":
      return counter(t);
    case "event":
      return wheel();
    case "police":
      return gendarmerie();
    case "camp":
      return camp();
    case "plaza":
      return kiosk();
    default:
      return null;
  }
}
