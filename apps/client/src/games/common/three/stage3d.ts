import * as THREE from "three";
import { CameraRig, type Shot } from "./camera-rig.js";
import { PostFx } from "./postfx.js";
import { lightStudio } from "./studio.js";
import { clothNormal } from "./textures.js";

/*
 * Scène 3D commune aux jeux de plateau : rendu, éclairage, caméra, animations, souris, qualité.
 * Un plateau en hérite et n'apporte que ses objets (buildScene), son survol (pick) et sa vie
 * (tick). Tout est visuel : l'état vient du serveur.
 */

interface Tween {
  t: number;
  dur: number;
  step: (k: number) => void;
  done: () => void;
}

/** Du plus beau au plus léger ; on descend tout seul si la machine ne suit pas. */
const LEVELS = [
  { post: true, ratio: 1.75, shadow: 2048 },
  { post: true, ratio: 1, shadow: 2048 },
  { post: false, ratio: 1, shadow: 1024 },
] as const;
const LEVEL_KEY = "tripot.3d.niveau";
/** Au-delà de ce temps par image (moyenne sur 2 s), on baisse d'un cran. */
const SLOW_FRAME_MS = 26;

export interface Pick {
  /** Indice de la zone survolée (case, jour…), -1 si aucune. */
  zone: number;
}

export abstract class Stage3D {
  protected readonly renderer: THREE.WebGLRenderer;
  protected readonly scene = new THREE.Scene();
  protected readonly camera = new THREE.PerspectiveCamera(30, 1, 1, 90);
  protected readonly rig: CameraRig;
  /** Objets éphémères (billets, cartes, impulsions). */
  protected readonly fx = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly ro: ResizeObserver;
  private post: PostFx | null = null;
  private level: number;
  private tweens: Tween[] = [];
  private last = performance.now();
  private slow = { ms: 0, frames: 0 };
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private hovered = -1;
  /** Vitesse des animations. ≥ 50 : parcours de test, animations instantanées et rendu minimal. */
  speed = 1;
  /** Caméra qui accompagne l'action, ou vue d'ensemble fixe. */
  cinematic = true;
  onZoneClick: (zone: number) => void = () => {};
  onZoneHover: (zone: number | null, x: number, y: number) => void = () => {};

  protected constructor(
    protected readonly host: HTMLElement,
    private readonly view: { shot: Omit<Shot, "dist">; corners: THREE.Vector3[]; radius: number; tableY: number },
  ) {
    const test = location.search.includes("fast");
    this.level = test ? LEVELS.length - 1 : Number(sessionStorage.getItem(LEVEL_KEY) ?? 0);
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance", preserveDrawingBuffer: test });
    this.renderer.shadowMap.enabled = !test;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    host.appendChild(this.renderer.domElement);
    lightStudio(this.renderer, this.scene, { radius: view.radius, shadowSize: LEVELS[this.level]!.shadow });
    this.scene.add(this.fx, this.makeTable());
    this.rig = new CameraRig(this.camera, { ...view.shot, dist: 24 });
    this.applyLevel();

    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => {
      this.drag = { x: e.clientX, y: e.clientY, moved: false };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => this.onMove(e));
    el.addEventListener("pointerup", (e) => {
      const click = this.drag && !this.drag.moved;
      this.drag = null;
      if (!click) return;
      const zone = this.zoneAt(e);
      if (zone >= 0) this.onZoneClick(zone);
    });
    el.addEventListener("pointerleave", () => this.hover(-1, 0, 0));
    el.addEventListener("dblclick", () => this.rig.recenter());
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.rig.wheel(Math.sign(e.deltaY));
    }, { passive: false });
    this.ro = new ResizeObserver(() => this.resize());
  }

  /** À appeler en fin de constructeur, quand les objets du plateau existent. */
  protected begin(): void {
    this.ro.observe(this.host);
    this.resize();
    this.renderer.setAnimationLoop(this.frame);
  }

  /** Zone touchée par un rayon (indice), -1 sinon. */
  protected abstract pick(ray: THREE.Ray): number;
  /** Une zone est survolée (retour visuel dans la scène). */
  protected abstract highlight(zone: number): void;
  /** Vie propre du plateau, à chaque image (dt en secondes). */
  protected abstract tick(dt: number, now: number): void;

  private makeTable(): THREE.Mesh {
    const cloth = clothNormal();
    cloth.repeat.set(26, 26);
    const table = new THREE.Mesh(
      new THREE.CircleGeometry(46, 72),
      new THREE.MeshPhysicalMaterial({ color: 0x34203f, roughness: 0.95, normalMap: cloth, normalScale: new THREE.Vector2(0.9, 0.9), sheen: 0.6, sheenColor: new THREE.Color(0x8a5a9c), sheenRoughness: 0.6 }),
    );
    table.rotation.x = -Math.PI / 2;
    table.position.y = this.view.tableY;
    table.receiveShadow = true;
    return table;
  }

  // --- Qualité et taille ---------------------------------------------------------------

  private applyLevel(): void {
    const l = LEVELS[this.level]!;
    if (l.post && !this.post) this.post = new PostFx(this.renderer);
    if (!l.post) {
      this.post?.dispose();
      this.post = null;
    }
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, l.ratio));
  }

  private watchSpeed(dt: number): void {
    if (this.level >= LEVELS.length - 1 || document.hidden) return;
    this.slow.ms += dt;
    if (++this.slow.frames < 120) return;
    if (this.slow.ms / this.slow.frames > SLOW_FRAME_MS) {
      this.level++;
      sessionStorage.setItem(LEVEL_KEY, String(this.level));
      this.applyLevel();
      this.resize();
    }
    this.slow = { ms: 0, frames: 0 };
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    const px = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post?.setSize(px.x, px.y);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const { shot, corners } = this.view;
    this.rig.setHome({ ...shot, dist: this.rig.fit(corners, shot) });
    if (this.speed >= 50) this.rig.snap();
  }

  // --- Animations ------------------------------------------------------------------------

  protected tween(ms: number, step: (k: number) => void): Promise<void> {
    if (this.speed >= 50) {
      step(1);
      return Promise.resolve();
    }
    return new Promise((done) => this.tweens.push({ t: 0, dur: Math.max(1, ms / this.speed), step, done }));
  }

  wait(ms: number): Promise<void> {
    return this.tween(ms, () => {});
  }

  /** Prise de vue sur l'action ; sans effet si le joueur préfère la vue d'ensemble. */
  protected shoot(shot: Partial<Shot> & { target: THREE.Vector3 }, stiffness?: number): void {
    if (this.cinematic && this.speed < 50) this.rig.shoot(shot, stiffness);
  }

  // --- Souris ------------------------------------------------------------------------------

  private zoneAt(e: PointerEvent): number {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    return this.pick(this.raycaster.ray);
  }

  private onMove(e: PointerEvent): void {
    if (this.drag) {
      const dx = e.clientX - this.drag.x;
      const dy = e.clientY - this.drag.y;
      if (!this.drag.moved && Math.hypot(dx, dy) < 5) return;
      this.drag = { x: e.clientX, y: e.clientY, moved: true };
      this.rig.drag(dx, dy);
      this.hover(-1, 0, 0);
      return;
    }
    this.hover(this.zoneAt(e), e.clientX, e.clientY);
  }

  private hover(zone: number, x: number, y: number): void {
    this.renderer.domElement.style.cursor = zone >= 0 ? "pointer" : "grab";
    if (zone !== this.hovered) {
      this.hovered = zone;
      this.highlight(zone);
    }
    this.onZoneHover(zone >= 0 ? zone : null, x, y);
  }

  // --- Boucle --------------------------------------------------------------------------------

  private readonly frame = (): void => {
    const now = performance.now();
    // Parcours de test : très peu d'images, pour ménager le rendu logiciel.
    if (this.speed >= 50 && now - this.last < 500) return;
    const raw = now - this.last;
    this.last = now;
    this.watchSpeed(raw);
    const dt = Math.min(100, raw);
    const list = this.tweens;
    this.tweens = [];
    for (const tw of list) {
      tw.t += dt;
      const k = Math.min(1, tw.t / tw.dur);
      tw.step(k);
      if (k >= 1) tw.done();
      else this.tweens.push(tw);
    }
    this.tick(dt / 1000, now);
    this.rig.update(dt / 1000, now);
    if (this.post) {
      this.post.focus = this.rig.focusDistance;
      this.post.aperture = this.rig.aperture;
      this.post.render(this.scene, this.camera);
    } else this.renderer.render(this.scene, this.camera);
  };

  destroy(): void {
    this.renderer.setAnimationLoop(null);
    this.ro.disconnect();
    this.post?.dispose();
    this.scene.environment?.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      for (const mat of [m.material].flat().filter(Boolean) as THREE.Material[]) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    });
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.host.replaceChildren();
  }
}
