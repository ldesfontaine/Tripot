import * as THREE from "three";
import { reportFrame, stopReporting } from "../../../perf.js";
import { FAST, cameraPref, qualityPref } from "../prefs.js";
import { Pace, firstLevel, pixelRatio } from "./pace.js";
import { CameraRig, type Insets, type Shot } from "./camera-rig.js";
import { PostFx } from "./postfx.js";
import { lightStudio, type Studio } from "./studio.js";

/*
 * Scène 3D commune aux jeux de plateau : rendu, éclairage, caméra, animations, souris, qualité.
 * Un plateau en hérite et n'apporte que ses objets, son survol (pick) et sa vie (tick). Tout est
 * visuel : l'état vient du serveur.
 *
 * Tenue dans la durée : un plateau crée ses objets à l'ouverture et les réutilise ; destroy() libère
 * géométries, matériaux, textures, cibles de rendu et contexte WebGL. Scène immobile : le rendu
 * ralentit, puis s'arrête ; onglet caché : il s'arrête, et les animations se terminent d'un coup.
 */

interface Tween {
  t: number;
  dur: number;
  step: (k: number) => void;
  done: () => void;
}

/**
 * Du plus beau au plus léger. Le dernier vise un laptop à puce graphique intégrée : pixels plafonnés,
 * pas de post-traitement, vernis éteints, et le plateau s'allège de lui-même (`detail`).
 */
const LEVELS = [
  { name: "haute", post: true, ratio: 1.75, pixels: 9_000_000, shadow: 2048, rest: 60_000 },
  { name: "moyenne", post: true, ratio: 1, pixels: 2_100_000, shadow: 1024, rest: 60_000 },
  { name: "basse", post: false, ratio: 1, pixels: 1_300_000, shadow: 1024, rest: 6_000 },
] as const;
const LOWEST = LEVELS.length - 1;
const LEVEL_OF = { auto: 0, haute: 0, moyenne: 1, basse: 2 } as const;
/** Cran trouvé en automatique, gardé d'une partie à l'autre sur cette machine. */
const AUTO_KEY = "tripot.3d.cran";
/** Scène immobile depuis CALM_AFTER ms : une image toutes les CALM_FRAME ms suffit ; après `rest`, plus aucune. */
const CALM_AFTER = 1500;
const CALM_FRAME = 1000 / 24;
/** Plus long trou rattrapé d'un coup : les animations suivent l'horloge, même à quatre images par seconde. */
const LONGEST_STEP = 250;
/** Un changement de cran attend un moment calme, mais pas indéfiniment si l'image rame. */
const HOLD_MS = 4000;
/** Le temps laissé à la compilation du cran suivant. */
const COMPILE_MS = 800;
const FADE_MS = 450;
const FAST_FRAME = 500;

export interface StageView {
  shot: Omit<Shot, "dist">;
  /** Points à garder dans le cadre en vue d'ensemble. */
  corners: THREE.Vector3[];
  /** Demi-largeur de la zone ombrée. */
  radius: number;
}

export abstract class Stage3D {
  protected readonly renderer: THREE.WebGLRenderer;
  protected readonly scene = new THREE.Scene();
  protected readonly camera = new THREE.PerspectiveCamera(30, 1, 1, 90);
  protected readonly rig: CameraRig;
  /** Objets volants (billets, cartes). */
  protected readonly fx = new THREE.Group();
  private readonly studio: Studio;
  private readonly raycaster = new THREE.Raycaster();
  private readonly ro: ResizeObserver;
  private post: PostFx | null = null;
  private quality = 0;
  private tweens: Tween[] = [];
  private last = performance.now();
  private activeAt = performance.now();
  /** Régulateur du mode automatique ; null si le joueur a choisi un cran. */
  private pace: Pace | null = null;
  private pending: { level: number; urgent: boolean; since: number } | null = null;
  private begun = false;
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private hovered = -1;
  private insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 };
  private frames = 0;
  /** Vitesse des animations. */
  speed = 1;
  onZoneClick: (zone: number) => void = () => {};
  onZoneHover: (zone: number | null, x: number, y: number) => void = () => {};

  protected constructor(
    protected readonly host: HTMLElement,
    private readonly framing: StageView,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.info.autoReset = false;
    this.renderer.shadowMap.enabled = !FAST;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    host.appendChild(this.renderer.domElement);
    this.studio = lightStudio(this.renderer, this.scene, { radius: framing.radius, shadowSize: LEVELS[0].shadow, reflections: !FAST });
    this.scene.add(this.fx);
    this.rig = new CameraRig(this.camera, { ...framing.shot, dist: 24 });
    this.applyQuality();

    const el = this.renderer.domElement;
    el.addEventListener("pointerdown", (e) => {
      this.drag = { x: e.clientX, y: e.clientY, moved: false };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (this.resting) this.wake();
      this.onMove(e);
    });
    el.addEventListener("pointerup", (e) => {
      const click = this.drag && !this.drag.moved;
      this.drag = null;
      if (!click) return;
      const zone = this.zoneAt(e);
      if (zone >= 0) this.onZoneClick(zone);
    });
    el.addEventListener("pointerleave", () => this.hover(-1, 0, 0));
    el.addEventListener("dblclick", () => {
      this.rig.recenter();
      this.wake();
    });
    el.addEventListener("wheel", (e) => {
      e.preventDefault();
      this.rig.wheel(Math.sign(e.deltaY));
      this.wake();
    }, { passive: false });
    this.ro = new ResizeObserver(() => this.resize());
    document.addEventListener("visibilitychange", this.onVisibility);
  }

  /** À appeler en fin de constructeur, quand les objets du plateau existent. */
  protected begin(): void {
    this.begun = true;
    this.lighten(this.quality);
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
  /** Le plateau bouge-t-il de lui-même (dés secoués…) ? */
  protected abstract get animating(): boolean;

  // --- Qualité et taille ---------------------------------------------------------------

  /** Relit la préférence de qualité (au démarrage, ou quand le joueur la change). */
  applyQuality(): void {
    const q = qualityPref.get();
    this.pending = null;
    let level = LEVEL_OF[q] as number;
    if (q === "auto") {
      const known = localStorage.getItem(AUTO_KEY);
      level = known !== null && Number(known) in LEVELS ? Number(known) : firstLevel(this.gpuName(), LOWEST);
    }
    if (FAST) level = LOWEST;
    this.pace = q === "auto" && !FAST ? new Pace(level, LOWEST) : null;
    this.setQualityLevel(level);
    this.wake();
  }

  /** Cran en cours, pour le menu Affichage et le panneau F2. */
  get qualityName(): string {
    return LEVELS[this.quality]!.name;
  }

  private gpuName(): string {
    const gl = this.renderer.getContext();
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    return String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
  }

  private setQualityLevel(level: number): void {
    this.quality = level;
    const l = LEVELS[level]!;
    if (l.post && !this.post) this.post = new PostFx(this.renderer);
    if (!l.post) {
      this.post?.dispose();
      this.post = null;
    }
    const shadow = this.studio.key.shadow;
    if (shadow.mapSize.x !== l.shadow) {
      shadow.mapSize.set(l.shadow, l.shadow);
      shadow.map?.dispose();
      shadow.map = null;
    }
    if (this.begun) this.lighten(level);
    this.resize();
  }

  /** Éteint ou rallume les vernis (un second reflet par pixel), puis laisse le plateau régler ses objets. */
  private lighten(level: number): void {
    const low = level === LOWEST;
    this.varnish(!low);
    this.detail(low);
  }

  private varnish(on: boolean): void {
    this.scene.traverse((o) => {
      for (const m of [(o as THREE.Mesh).material].flat()) {
        if (!(m instanceof THREE.MeshPhysicalMaterial)) continue;
        m.userData.varnish ??= m.clearcoat;
        m.clearcoat = on ? (m.userData.varnish as number) : 0;
      }
    });
  }

  /** Allège (ou rétablit) les objets du plateau : moins de décor, moins d'ombres portées. */
  protected detail(_low: boolean): void {}

  /** Mesure une image en mouvement et prépare un éventuel changement de cran. */
  private watchSpeed(ms: number, now: number): void {
    if (!this.pace || this.pending || ms > 400) return;
    const next = this.pace.frame(ms);
    if (!next) return;
    this.pending = { ...next, since: now };
    this.warmUp(next.level);
  }

  /** Lance la compilation des programmes du cran voulu, sans rien afficher : la carte s'en charge entre les images. */
  private warmUp(level: number): void {
    const post = LEVELS[level]!.post;
    if (post === !!this.post) return;
    const target = post ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }) : null;
    this.varnish(level !== LOWEST);
    this.renderer.setRenderTarget(target);
    this.renderer.compile(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.varnish(this.quality !== LOWEST);
    target?.dispose();
  }

  /** Change de cran entre deux images, à un moment calme, sous un court fondu. */
  private switchLevel(now: number): void {
    const p = this.pending;
    if (!p || !this.pace || now - p.since < COMPILE_MS) return;
    const quiet = !this.tweens.length && !this.animating && !this.drag && this.rig.settled;
    if (!quiet && !(p.level > this.quality && (p.urgent || now - p.since > HOLD_MS))) return;
    this.pending = null;
    this.draw();
    const still = document.createElement("canvas");
    const live = this.renderer.domElement;
    still.width = live.width;
    still.height = live.height;
    still.getContext("2d")!.drawImage(live, 0, 0);
    Object.assign(still.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" });
    live.after(still);
    void still.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, easing: "ease-out" }).finished.finally(() => still.remove());
    this.setQualityLevel(p.level);
    this.pace.moved(p.level);
    localStorage.setItem(AUTO_KEY, String(p.level));
    this.renderer.shadowMap.needsUpdate = true;
  }

  /** Place prise par l'interface sur chaque bord : la vue d'ensemble glisse pour se centrer dans le reste. */
  setInsets(insets: Insets): void {
    if (JSON.stringify(insets) === JSON.stringify(this.insets)) return;
    this.insets = insets;
    this.reframe(false);
  }

  private reframe(resized: boolean): void {
    const { shot, corners } = this.framing;
    this.rig.frame(corners, shot, Math.max(1, this.host.clientWidth), Math.max(1, this.host.clientHeight), this.insets, resized);
    if (FAST) this.rig.snap();
    this.wake();
  }

  private resize(): void {
    const w = Math.max(1, this.host.clientWidth);
    const h = Math.max(1, this.host.clientHeight);
    this.renderer.setPixelRatio(FAST ? 0.2 : pixelRatio(w, h, window.devicePixelRatio || 1, LEVELS[this.quality]!));
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = `${w}px`;
    this.renderer.domElement.style.height = `${h}px`;
    const px = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post?.setSize(px.x, px.y);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.reframe(true);
  }

  // --- Animations ------------------------------------------------------------------------

  protected tween(ms: number, step: (k: number) => void): Promise<void> {
    this.wake();
    if (FAST || document.hidden) {
      step(1);
      return Promise.resolve();
    }
    return new Promise((done) => this.tweens.push({ t: 0, dur: Math.max(1, ms / this.speed), step, done }));
  }

  /** La même chose, à passer aux pièces du plateau (dés, pions). */
  protected readonly play = (ms: number, step: (k: number) => void): Promise<void> => this.tween(ms, step);

  wait(ms: number): Promise<void> {
    return this.tween(ms, () => {});
  }

  /** Onglet caché : plus d'images, donc on termine les animations en cours sans attendre. */
  private readonly onVisibility = (): void => {
    if (document.hidden) this.finishTweens();
    else {
      this.last = performance.now();
      this.wake();
    }
  };

  private finishTweens(): void {
    const list = this.tweens;
    this.tweens = [];
    for (const tw of list) {
      tw.step(1);
      tw.done();
    }
  }

  /** Quelque chose a changé : retour à la cadence normale. */
  protected wake(): void {
    this.activeAt = performance.now();
  }

  /** Plus rien ne bouge depuis longtemps : la dernière image reste affichée, la carte graphique se repose. */
  private get resting(): boolean {
    return !FAST && performance.now() - this.activeAt > LEVELS[this.quality]!.rest;
  }

  /** Prise de vue sur l'action ; sans effet si le joueur préfère la vue d'ensemble. */
  protected shoot(shot: Partial<Shot> & { target: THREE.Vector3 }, stiffness?: number): void {
    if (!FAST && cameraPref.get() === "cinéma") this.rig.shoot(shot, stiffness);
  }

  /** Petit portrait d'un objet (pion) sur fond transparent, éclairé comme le plateau. */
  protected portraitOf(mesh: THREE.Mesh, size = 112): HTMLCanvasElement | null {
    if (FAST) return null;
    const target = new THREE.WebGLRenderTarget(size, size, { samples: 4 });
    const scene = new THREE.Scene();
    scene.environment = this.scene.environment;
    scene.environmentIntensity = 0.9;
    const key = new THREE.DirectionalLight(0xffe6c4, 2.4);
    key.position.set(-2, 4, 3);
    const copy = new THREE.Mesh(mesh.geometry, mesh.material);
    scene.add(key, copy);
    const cam = new THREE.PerspectiveCamera(26, 1, 0.1, 10);
    cam.position.set(0.35, 0.75, 1.42);
    cam.lookAt(0, 0.3, 0);
    this.renderer.setRenderTarget(target);
    this.renderer.setClearColor(0, 0);
    this.renderer.clear();
    this.renderer.render(scene, cam);
    const px = new Uint8Array(size * size * 4);
    this.renderer.readRenderTargetPixels(target, 0, 0, size, size, px);
    this.renderer.setRenderTarget(null);
    target.dispose();
    key.dispose();
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d")!;
    const img = g.createImageData(size, size);
    const srgb = (v: number) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        const from = ((size - 1 - y) * size + x) * 4;
        const to = (y * size + x) * 4;
        for (let k = 0; k < 3; k++) img.data[to + k] = srgb(px[from + k]! / 255);
        img.data[to + 3] = px[from + 3]!;
      }
    g.putImageData(img, 0, 0);
    return c;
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
      this.wake();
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
      this.wake();
    }
    this.onZoneHover(zone >= 0 ? zone : null, x, y);
  }

  // --- Boucle --------------------------------------------------------------------------------

  private readonly frame = (): void => {
    const now = performance.now();
    const raw = now - this.last;
    const moving = this.tweens.length > 0 || this.animating || this.drag !== null || !this.rig.settled;
    if (moving) this.activeAt = now;
    const calm = now - this.activeAt > CALM_AFTER;
    if (this.resting) {
      // On garde l'horloge à jour : au réveil, l'animation part de zéro et non d'un grand saut.
      this.last = now;
      return;
    }
    if (raw < (FAST ? FAST_FRAME : calm ? CALM_FRAME - 4 : 0)) return;
    this.last = now;
    if (!calm) this.watchSpeed(raw, now);
    if (this.pending) this.switchLevel(now);
    const dt = Math.min(LONGEST_STEP, raw);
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
    // Ombres : à chaque image quand ça bouge, de temps en temps sinon.
    this.renderer.shadowMap.needsUpdate = !calm || this.frames % 12 === 0;
    this.frames++;
    this.draw();
    const { render, memory } = this.renderer.info;
    reportFrame("plateau 3D", now, { calls: render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures, level: this.qualityName });
  };

  private draw(): void {
    this.renderer.info.reset();
    if (this.post) {
      this.post.focus = this.rig.focusDistance;
      this.post.aperture = this.rig.aperture;
      this.post.render(this.scene, this.camera);
    } else this.renderer.render(this.scene, this.camera);
  }

  destroy(): void {
    this.renderer.setAnimationLoop(null);
    this.ro.disconnect();
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.finishTweens();
    this.post?.dispose();
    this.studio.dispose();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      m.geometry?.dispose();
      if (o instanceof THREE.InstancedMesh || o instanceof THREE.BatchedMesh) o.dispose();
      for (const mat of [m.material].flat().filter(Boolean) as THREE.Material[]) {
        for (const v of Object.values(mat)) if (v instanceof THREE.Texture) v.dispose();
        mat.dispose();
      }
    });
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.host.replaceChildren();
    stopReporting("plateau 3D");
  }
}
