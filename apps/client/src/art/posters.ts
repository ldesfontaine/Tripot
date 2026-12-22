import * as THREE from "three";
import { Application, Container, Graphics } from "pixi.js";
import "pixi.js/unsafe-eval";
import { Act, Item, type JView, type MView, type RenderFighter } from "@tripot/shared";
import type { CameraRig } from "../games/common/three/camera-rig.js";
import { JDP_PAWNS, MONOFLOP_BUILDINGS, MONOFLOP_PAWNS, loadPieces } from "../games/common/three/pieces.js";
import type { Stage3D } from "../games/common/three/stage3d.js";
import { ArenaArt } from "../games/thestick/arena-art.js";
import { drawObject, drawStickman } from "../games/thestick/figures.js";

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
  const art = new ArenaArt("toits");
  const props = new Graphics();
  world.addChild(art.back, props);
  const base = { slot: 0, vx: 0, vy: 0, face: 1, ground: false, act: Act.Free, actT: 0, actDir: 0, dmg: 0, lives: 3, item: 0, uses: 0, charge: 0, inv: 0, local: false };
  const cast: [Partial<RenderFighter>, number][] = [
    [{ x: 735, y: 690, face: 1, ground: true, act: Act.Attack, actT: 6, item: Item.Poele }, 0xd96542],
    [{ x: 880, y: 600, face: -1, act: Act.Stun, actT: 5, vx: 300 }, 0x8c9cff],
    [{ x: 1000, y: 500, face: -1, ground: true, act: Act.Charge, charge: 80, item: Item.Arc }, 0xe8b04a],
  ];
  for (const [f, color] of cast) {
    const g = new Graphics();
    drawStickman(g, { ...base, ...f } as unknown as RenderFighter, color, 400);
    world.addChild(g);
  }
  drawObject(props, Item.Banane, 0, 640, 500, 0, 0);
  world.addChild(art.front);
  app.stage.addChild(world);
  const z = 1.72;
  const cam = { x: 862, y: 560 };
  art.parallax(cam.x + 160, cam.y);
  world.scale.set(z);
  world.position.set(app.screen.width / 2 - cam.x * z, app.screen.height * 0.56 - cam.y * z);
  app.render();
}
