import * as THREE from "three";
import { Application, Container } from "pixi.js";
import "pixi.js/unsafe-eval";
import { Act, Item, type JView, type MView, type RenderFighter } from "@tripot/shared";
import type { CameraRig } from "../games/common/three/camera-rig.js";
import { JDP_PAWNS, MONOFLOP_BUILDINGS, MONOFLOP_PAWNS, loadPieces } from "../games/common/three/pieces.js";
import type { Stage3D } from "../games/common/three/stage3d.js";
import { ArenaArt, restEnv } from "../games/thestick/arena-art.js";
import { BrushMesh } from "../games/thestick/brush-mesh.js";
import { drawObject, drawStickman, drawTrails } from "../games/thestick/figures.js";
import { Effects } from "../games/thestick/fx.js";
import { Puppet } from "../games/thestick/puppet.js";

/* Affiches des jeux : de vraies images de chaque jeu, cadrées de près. Rendues hors ligne. */

/** Accès réservé à l'atelier : place la caméra d'un plateau sans passer par une animation. */
function frame(board: Stage3D, shot: { target: THREE.Vector3; dist: number; pitch: number; yaw: number; aperture: number }): void {
  const rig = (board as unknown as { rig: CameraRig }).rig;
  rig.shoot(shot);
  rig.snap();
}

export async function posterMonoflop(host: HTMLElement, view: MView): Promise<void> {
  const { Board3D } = await import("../games/monoflop/board3d.js");
  const b = new Board3D(host, await loadPieces("monoflop", MONOFLOP_PAWNS, MONOFLOP_BUILDINGS));
  b.sync(view);
  frame(b, { target: new THREE.Vector3(3.9, 0.1, 0.9), dist: 11, pitch: 0.62, yaw: -0.36, aperture: 0.9 });
}

export async function posterJourDePaie(host: HTMLElement, view: JView): Promise<void> {
  const { Calendar3D } = await import("../games/jour-de-paie/calendar3d.js");
  const b = new Calendar3D(host, view.players[0]!.id, await loadPieces("jourdepaie", JDP_PAWNS));
  b.sync(view);
  frame(b, { target: new THREE.Vector3(-1.6, 0.2, 0.7), dist: 10.5, pitch: 0.62, yaw: -0.5, aperture: 0.9 });
}

export async function posterTheStick(host: HTMLElement): Promise<void> {
  const app = new Application();
  await app.init({ width: host.clientWidth, height: host.clientHeight, antialias: true, preference: "webgl", preserveDrawingBuffer: true });
  host.append(app.canvas);
  const world = new Container();
  const art = new ArenaArt("train");
  const paint = new BrushMesh();
  world.addChild(art.back, paint.mesh, art.front);
  const b = paint.begin();
  art.draw(b, restEnv("train"), null, 40, true);
  const base = { slot: 0, vx: 0, vy: 0, face: 1, ground: false, act: Act.Free, actT: 0, actDir: 0, dmg: 0, lives: 3, item: 0, uses: 5, charge: 0, inv: 0, stop: 0, jumps: 1, prevButtons: 0, cd: 0, local: false };
  const cast: [Partial<RenderFighter>, number][] = [
    [{ slot: 0, x: 742, y: 650, face: 1, ground: true, act: Act.Attack, actT: 9, item: Item.Poele }, 0xd96542],
    [{ slot: 1, x: 872, y: 566, face: -1, act: Act.Stun, actT: 30, vx: 520, vy: -430 }, 0x8c9cff],
    [{ slot: 2, x: 806, y: 480, face: 1, ground: true, act: Act.Charge, charge: 80, item: Item.Arc }, 0xe8b04a],
  ];
  const puppets = cast.map(([f, color]) => {
    const fighter = { ...base, ...f } as unknown as RenderFighter;
    const p = new Puppet();
    // Le squelette rejoint sa pose, puis on tire la photo.
    for (let k = 0; k < 14; k++) p.update({ ...fighter, x: fighter.x - (13 - k) * fighter.vx * 0.012, y: fighter.y - (13 - k) * fighter.vy * 0.012 }, 12, { edge: 0, gap: 0, outcome: 0 });
    return { fighter, p, color };
  });
  for (const { fighter, p, color } of puppets) drawTrails(b, fighter, p, color);
  for (const { fighter, p, color } of puppets) drawStickman(b, fighter, p, color, 400, 0, fighter.ground ? 0 : 84);
  drawObject(b, { kind: Item.Banane, sub: 0, by: 0, x: 0, y: 0, vx: 0, vy: 0, age: 99, rest: 0 }, 668, 650, 0);
  const fx = new Effects();
  fx.hit(838, 560, 1, -0.3, 1, 0xe8b04a);
  fx.draw(b, 50);
  art.weather(b, 40, true);
  paint.end();
  app.stage.addChild(world);
  const z = 2.35;
  const cam = { x: 812, y: 560 };
  art.parallax(cam.x + 160, cam.y, 40);
  world.scale.set(z);
  world.position.set(app.screen.width / 2 - cam.x * z, app.screen.height * 0.42 - cam.y * z);
  app.render();
}
