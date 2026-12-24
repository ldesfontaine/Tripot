import * as THREE from "three";
import { ALLURE, Cls } from "@tripot/shared/theheist";

/*
 * Mes mains à la première personne. Les avant-bras et l'arme tiennent à la caméra, toujours cadrés de la même façon, avec leur propre champ de vision ;
 * le reste du corps ne se dessine pas. Ils suivent la tête avec un rien de retard et respirent avec la course. Leur
 * profondeur est ramenée tout près de l'œil, sans rien changer à l'image : ils ne traversent jamais un mur.
 * La matière des personnages (place.ts) lit `HANDS` ; l'ombre, elle, reste celle du corps entier.
 */
export const HANDS = {
  /** Du personnage à la caméra. */
  view: { value: new THREE.Matrix4() },
  /** Grossissement dû au champ propre, et part de la profondeur qu'ils occupent. */
  lens: { value: new THREE.Vector2(1, 1) },
};
/** Les mains occupent les premiers centièmes de la profondeur : tout le décor à plus de 9 cm de l'œil passe derrière elles. */
const DEPTH = 0.05;

/** Place de la poitrine devant l'œil, par classe (m) : à droite, en haut, devant ; puis l'arme rentrée vers le centre, et le bout levé (rad). */
export const HOLD: Record<number, [right: number, up: number, ahead: number, inward: number, lift: number]> = {
  [Cls.Tireur]: [0.02, -0.33, 0.33, 0.02, 0.02],
  [Cls.Costaud]: [0.06, -0.38, 0.4, 0.02, 0],
  [Cls.Technicien]: [0.03, -0.33, 0.26, 0, 0],
  [Cls.Ombre]: [0.05, -0.34, 0.27, 0.08, -0.06],
};

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, m: number): number => Math.max(-m, Math.min(m, v));
const m = new THREE.Matrix4();
const e = new THREE.Euler(0, 0, 0, "YXZ");

export class Hands {
  private yaw = 0;
  private pitch = 0;
  /** Retard sur la tête (rad). */
  private lagYaw = 0;
  private lagPitch = 0;
  private stride = 0;
  private sway = 0;
  /** Hauteur prise par un saut, une réception (m). */
  private lift = 0;
  private fresh = true;

  /** On quitte la première personne, ou l'on revient en jeu. */
  cut(): void {
    this.fresh = true;
  }

  /**
   * `chest` : poitrine dans le repère du personnage ; `fall` : vitesse verticale (m/s) ; `body` : du personnage au lieu, quand un geste du corps (grimper,
   * fouiller) mène les mains : elles restent alors où ce geste les met.
   */
  frame(cls: number, camera: THREE.PerspectiveCamera, chest: THREE.Vector3, look: { yaw: number; pitch: number }, speed: number, fall: number, dt: number, calm: boolean, body: THREE.Matrix4 | null): void {
    const { champ, retard, balance } = ALLURE.yeux;
    HANDS.lens.value.set(body ? 1 : Math.tan((camera.fov * Math.PI) / 360) / Math.tan((champ * Math.PI) / 360), DEPTH);
    if (this.fresh || calm) (this.lagYaw = this.lagPitch = this.sway = this.lift = 0), (this.fresh = false);
    else {
      const back = Math.exp(-dt / 0.08);
      this.lagYaw = clamp((this.lagYaw + wrap(look.yaw - this.yaw) * retard) * back, 0.07);
      this.lagPitch = clamp((this.lagPitch + (look.pitch - this.pitch) * retard) * back, 0.05);
      this.stride += speed * dt * 1.75;
      this.sway += (Math.min(1, speed / 5) * balance - this.sway) * (1 - Math.exp(-dt / 0.1));
      this.lift += (clamp(-fall * 0.007, 0.035) - this.lift) * (1 - Math.exp(-dt / 0.06));
    }
    (this.yaw = look.yaw), (this.pitch = look.pitch);
    const view = HANDS.view.value;
    if (body) return void view.copy(camera.matrixWorldInverse).multiply(body);
    const [right, up, ahead, inward, tip] = HOLD[cls]!;
    // Le personnage regarde vers +z, la caméra vers -z.
    view.makeTranslation(-chest.x, -chest.y, -chest.z).premultiply(m.makeRotationY(Math.PI));
    view.premultiply(m.makeTranslation(right + Math.sin(this.stride) * this.sway, up + this.lift - Math.abs(Math.cos(this.stride)) * this.sway * 0.8, -ahead));
    view.premultiply(m.makeRotationFromEuler(e.set(tip - this.lagPitch, inward - this.lagYaw, 0)));
  }

  /** Un point des mains (repère du personnage), là où il se voit dans le lieu. */
  place(at: THREE.Vector3, camera: THREE.PerspectiveCamera): THREE.Vector3 {
    at.applyMatrix4(HANDS.view.value);
    (at.x *= HANDS.lens.value.x), (at.y *= HANDS.lens.value.x);
    return at.applyMatrix4(camera.matrixWorld);
  }
}
