import * as THREE from "three";
import { reportFrame, stopReporting, type FrameCost } from "../../../perf.js";
import { FAST, cameraPref, gentle } from "../prefs.js";
import { AutoQuality } from "../quality/auto.js";
import { Backdrop, type Living } from "./backdrop.js";
import { Display } from "./display.js";
import { CARD } from "./decks.js";
import { CameraRig, type Insets, type Shot } from "./camera-rig.js";
import { smoothstep } from "./ease.js";
import { PostFx } from "./postfx.js";
import { ShadowCache } from "./shadows.js";
import { lightStudio, type Mood, type Studio } from "./studio.js";
import { Tweens } from "./tweens.js";

/*
 * Scène 3D commune aux jeux de plateau : rendu, éclairage, caméra, animations, souris, qualité.
 * Un plateau en hérite et n'apporte que ses objets, son survol (pick) et sa vie (tick). Tout est
 * visuel : l'état vient du serveur.
 *
 * Tenue dans la durée : un plateau crée ses objets à l'ouverture et les réutilise ; destroy() libère
 * géométries, matériaux, textures, cibles de rendu et contexte WebGL. Plus rien ne bouge : la vie du
 * décor s'apaise, puis la boucle s'arrête ; onglet caché : pareil, et les animations se terminent d'un coup.
 *
 * Entre les deux, quand seul le décor vit encore, tout ce qui est immobile est gardé en image (backdrop.ts) : on ne redessine que l'eau et ce qu'elle porte.
 */

/**
 * Du plus beau au plus léger. Le dernier vise une petite puce graphique : pas de post-traitement, vernis éteints, et le plateau s'allège de lui-même
 * (`detail`). Combien de pixels, et quand changer : quality/. `weight`, `floor`, `blind` : ce que le cran coûte et mérite, voir governor.ts.
 */
const LEVELS = [
  { name: "haute", post: true, shadow: 2048, weight: 1.6, floor: 2_200_000, blind: 2_600_000 },
  { name: "moyenne", post: true, shadow: 1024, weight: 1.5, floor: 1_600_000, blind: 2_100_000 },
  { name: "basse", post: false, shadow: 1024, weight: 1, floor: 0, blind: 1_300_000 },
] as const;
const LOWEST = LEVELS.length - 1;
/**
 * Un plateau ne se dessine que s'il change. Plus d'action depuis CALM_AFTER ms : le décor seul bouge encore, à CALM_FPS ; il s'apaise et s'arrête
 * après ALIVE_REST. Il reprend vie dès qu'on joue, ou qu'on passe la souris dessus.
 */
const CALM_AFTER = 400;
const CALM_FPS = 24;
/** La caméra finit de se poser et rien d'autre ne bouge : tant que l'image glisse de moins d'un pixel d'une fois sur l'autre, cette cadence suffit. */
const CREEP_FPS = 24;
const ALIVE_REST = 6000;
/** Un plateau sans décor vivant s'arrête presque aussitôt. */
const STILL_REST = 900;
/** Temps que met tout ce qui touche l'image entière à se poser, une fois l'action finie (s). */
const SETTLE = 0.5;
/** Temps que met le décor à s'apaiser avant l'arrêt. */
const LULL = 2500;
/** Plus long trou rattrapé d'un coup : les animations suivent l'horloge, même à quatre images par seconde. */
const LONGEST_STEP = 250;
/** Largeur de la carte lisible (voir .card-face.dealt). */
const CARD_PX = 330;
const FAST_FRAME = 500;
/** Après un mouvement de souris sur le plateau, la caméra reste en place ce temps-là (ms). */
const STEADY = 1600;

export interface StageView {
  shot: Omit<Shot, "dist">;
  /** Points à garder dans le cadre en vue d'ensemble. */
  corners: THREE.Vector3[];
  /** Demi-largeur de la zone ombrée. */
  radius: number;
  /** Heure et lumière du lieu. */
  mood: Mood;
  /** Le décor vit de lui-même (eau, flamme) : il s'apaise lentement au lieu de s'arrêter net. */
  alive: boolean;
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
  private level = -1;
  private readonly tweens = new Tweens();
  private readonly shadows: ShadowCache;
  private looping = false;
  private ticket = 0;
  /** Vie du décor, de 1 (il bouge) à 0 (figé), et son horloge, qui ralentit avec elle. */
  private life = 1;
  private still = false;
  private clock = 0;
  /** Ce qui touche toute l'image (balancement de la caméra, lampe, ombres du décor) a son horloge : elle s'arrête la première, `drift` de 1 à 0. */
  private slow = 0;
  private drift = 1;
  /** Le décor gardé en image, si ce plateau en a un vivant ; `kept` : la photo est bonne. */
  private backdrop: Backdrop | null = null;
  private kept = false;
  /** La dernière image a tout redessiné. */
  private whole = true;
  /** Rien ne se joue, la caméra est posée : l'image peut se faire à partir de la photo. */
  private posed = false;
  private creeping = false;
  private last = performance.now();
  private activeAt = performance.now();
  private readonly display: Display;
  private readonly quality: AutoQuality;
  private spent = 0;
  private begun = false;
  private drag: { x: number; y: number; moved: boolean } | null = null;
  private hovered = -1;
  private pointedAt = -Infinity;
  private insets: Insets = { left: 0, right: 0, top: 0, bottom: 0 };
  /** Mise au point imposée (une carte tenue devant l'objectif) ; null : le point visé. */
  protected focus: number | null = null;
  /** Pose ce qui est tenu devant l'objectif : après la caméra, sinon il traîne d'une image. */
  protected held: (() => void) | null = null;
  onZoneClick: (zone: number) => void = () => {};
  onZoneHover: (zone: number | null, x: number, y: number) => void = () => {};
  /** La caméra s'approche ou s'éloigne : l'écran voile ou dévoile ce qui est écrit sur le plateau. */
  onNear: (near: boolean) => void = () => {};
  private near = false;
  /** La carte graphique est revenue après une perte : ce plateau est à refaire (voir BoardScreen). */
  onRestored: () => void = () => {};

  protected constructor(
    protected readonly host: HTMLElement,
    private readonly framing: StageView,
  ) {
    // L'anticrénelage est dans l'image à part (display.ts).
    this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    this.renderer.info.autoReset = false;
    this.display = new Display(this.renderer);
    this.quality = new AutoQuality(
      {
        rungs: LEVELS,
        key: "tripot.auto.plateaux",
        oldKey: "tripot.3d.cran",
        density: 1.75,
        humble: LOWEST,
        room: () => this.room(),
        set: (rung, pixels, clean) => this.setQuality(rung, pixels, clean),
        warm: (rung) => this.warmUp(rung),
        redraw: () => this.draw(),
      },
      this.renderer.getContext() as WebGL2RenderingContext,
    );
    this.renderer.shadowMap.enabled = !FAST;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.toneMapping = THREE.NeutralToneMapping;
    host.appendChild(this.renderer.domElement);
    this.studio = lightStudio(this.renderer, this.scene, { mood: framing.mood, radius: framing.radius, shadowSize: LEVELS[0].shadow, reflections: !FAST });
    this.scene.add(this.fx);
    this.shadows = new ShadowCache(this.renderer, this.scene, this.studio.key);
    this.rig = new CameraRig(this.camera, { ...framing.shot, dist: 24 });
    this.quality.read();

    const el = this.renderer.domElement;
    el.addEventListener("webglcontextrestored", () => {
      // La photo du décor est partie avec la carte : plus rien ne se dessine d'après elle, même le temps de finir une animation.
      this.kept = false;
      this.onRestored();
    });
    el.addEventListener("pointerdown", (e) => {
      this.drag = { x: e.clientX, y: e.clientY, moved: false };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener("pointermove", (e) => {
      if (framing.alive && !this.looping) this.rouse();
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
    const { living } = this;
    if (living) (this.backdrop = new Backdrop(this.scene, living)), Backdrop.open(this.camera);
    this.lighten(this.level);
    this.ro.observe(this.host);
    this.resize();
    this.loop();
  }

  private loop(): void {
    if (this.looping || !this.begun) return;
    this.looping = true;
    this.last = performance.now();
    this.ticket = requestAnimationFrame(this.beat);
  }

  /** Boucle tenue ici, et non par Three.js : arrêtée depuis une image, la sienne en redemande une quand même. */
  private readonly beat = (at: number): void => {
    if (!this.looping) return;
    this.frame(at);
    if (this.looping) this.ticket = requestAnimationFrame(this.beat);
  };

  /** Zone touchée par un rayon (indice), -1 sinon. */
  protected abstract pick(ray: THREE.Ray): number;
  /** Une zone est survolée (retour visuel dans la scène). */
  protected abstract highlight(zone: number): void;
  /**
   * Vie propre du plateau, à chaque image : dt en secondes, horloge du décor en ms, ampleur de sa vie
   * (0 à 1), et `slow`, l'horloge de ce qui éclaire ou ombre tout le décor. Rend vrai tant qu'une pièce finit de bouger (dés secoués, pion qui se pose, lueur).
   */
  protected abstract tick(dt: number, clock: number, life: number, slow: number): boolean;
  /** Ce qui vit encore quand plus rien ne se joue ; null : rien, le plateau s'arrête. */
  protected get living(): Living | null {
    return null;
  }
  /** Pièces dont l'ombre bouge en jeu ; tout le reste garde la sienne. */
  protected abstract get movers(): readonly THREE.Object3D[];

  /** Une pièce change de camp le temps d'une animation : bâtiment en chantier, par exemple. */
  protected mover(o: THREE.Object3D, on: boolean): void {
    this.shadows.mover(o, on);
  }

  /** Le décor posé a changé : ses ombres sont à refaire, une fois. */
  protected reshade(): void {
    this.kept = false;
    this.shadows.redo();
  }

  // --- Qualité et taille ---------------------------------------------------------------

  /** Relit la préférence de qualité. */
  applyQuality(): void {
    this.quality.read();
    this.wake();
  }

  /** Cran en cours, pour les réglages et le panneau F2. */
  get qualityName(): string {
    return LEVELS[Math.max(0, this.level)]!.name;
  }

  private room(): { w: number; h: number } {
    return { w: Math.max(1, this.host.clientWidth), h: Math.max(1, this.host.clientHeight) };
  }

  /** Prend ce cran et cette taille. Le cadrage n'en dépend pas : rien ne bouge à l'écran. */
  private setQuality(level: number, pixels: number, clean: boolean): number {
    if (level !== this.level) this.setLevel(level);
    const { w, h } = this.room();
    const { display } = this;
    display.fit(w, h, FAST ? w * h * 0.04 : pixels, clean);
    this.post?.setSize(display.size.x, display.size.y);
    // La photo du décor n'est plus à la bonne taille.
    this.kept = false;
    if (this.begun) this.wake();
    return display.size.x * display.size.y;
  }

  private setLevel(level: number): void {
    this.level = level;
    const l = LEVELS[level]!;
    if (l.post && !this.post) (this.post = new PostFx(this.renderer)), this.display.drop();
    if (!l.post) {
      this.post?.dispose();
      this.post = null;
    }
    const shadow = this.studio.key.shadow;
    // Sans post-traitement pour le fondre, un bord d'ombre trop large se voit en pointillés.
    shadow.radius = l.post ? 5 : 2;
    if (shadow.mapSize.x !== l.shadow) {
      shadow.mapSize.set(l.shadow, l.shadow);
      shadow.map?.dispose();
      shadow.map = null;
    }
    if (this.begun) this.lighten(level);
  }

  /** Éteint ou rallume les vernis (un second reflet par pixel), puis laisse le plateau régler ses objets. */
  private lighten(level: number): void {
    const low = level === LOWEST;
    this.varnish(!low);
    this.detail(low);
    this.shadows.sort(this.movers);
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

  /** Lance la compilation des programmes du cran voulu, sans rien afficher : la carte s'en charge entre les images. */
  private warmUp(level: number): void {
    const post = LEVELS[level]!.post;
    if (post === !!this.post) return;
    const target = post ? new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }) : null;
    this.varnish(level !== LOWEST);
    this.renderer.setRenderTarget(target);
    this.renderer.compile(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    this.varnish(this.level !== LOWEST);
    target?.dispose();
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
    // Animations réduites : le nouveau cadrage se prend d'un coup, sans glisser.
    if (FAST || gentle()) this.rig.snap();
    this.wake();
  }

  private resize(): void {
    const { w, h } = this.room();
    this.quality.refit();
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.reframe(true);
  }

  // --- Animations ------------------------------------------------------------------------

  /** `visible` : faux pour une simple attente. */
  protected tween(ms: number, step: (k: number) => void, visible = true): Promise<void> {
    if (FAST || document.hidden) {
      step(1);
      this.wake();
      return Promise.resolve();
    }
    this.wake();
    return this.tweens.play(ms, step, visible);
  }

  /** La même chose, à passer aux pièces du plateau (dés, pions) et à l'interface. */
  readonly play = (ms: number, step: (k: number) => void): Promise<void> => this.tween(ms, step);

  /** Au rythme du plateau, mais pour l'interface : rien ne bouge dans la scène. */
  count(ms: number, step: (k: number) => void): Promise<void> {
    return this.tween(ms, step, false);
  }

  wait(ms: number): Promise<void> {
    return this.tween(ms, () => {}, false);
  }

  /** Vitesse des animations ; elle change en douceur. */
  set speed(v: number) {
    this.tweens.speed = v;
  }

  get speed(): number {
    return this.tweens.speed;
  }

  /** Une animation est-elle en cours ? */
  protected get acting(): boolean {
    return this.tweens.busy;
  }

  /** Distance où une carte de paquet a, au milieu de l'écran, la largeur de la carte lisible. */
  protected cardDistance(): number {
    return (CARD.w * this.host.clientHeight) / (2 * Math.tan((this.camera.fov * Math.PI) / 360) * CARD_PX);
  }

  /** Vrai : tout ce qui bouge va droit au but, et la suite aussi, jusqu'à nouvel ordre. */
  set hurry(on: boolean) {
    this.tweens.instant = on;
    if (on) this.tweens.finish();
  }

  get hurry(): boolean {
    return this.tweens.instant;
  }

  /** Onglet caché : plus d'images, donc on termine les animations en cours sans attendre. */
  private readonly onVisibility = (): void => {
    if (document.hidden) this.tweens.finish();
    else {
      // De retour : la caméra est déjà là où l'action l'a laissée.
      this.rig.snap();
      this.last = performance.now();
      this.wake();
    }
  };

  /** Quelque chose a changé : retour à la cadence normale. */
  protected wake(): void {
    this.kept = this.creeping = false;
    this.activeAt = performance.now();
    this.loop();
  }

  /** Le décor reprend vie, sans qu'il se passe rien : sa cadence lente suffit, et la photo reste bonne. */
  private rouse(): void {
    this.activeAt = Math.max(this.activeAt, performance.now() - CALM_AFTER - 1);
    this.loop();
  }

  /** Prise de vue sur l'action ; sans effet si le joueur préfère la vue d'ensemble. */
  protected shoot(shot: Partial<Shot> & { target: THREE.Vector3 }, stiffness?: number): void {
    // Quelqu'un pointe une case : le plateau ne se dérobe pas sous sa souris.
    if (performance.now() - this.pointedAt < STEADY) return;
    if (!FAST && !gentle() && cameraPref.get() === "cinéma") this.rig.shoot(shot, stiffness);
  }

  /** Partie en pause : le décor s'apaise tout de suite et plus rien ne se dessine. */
  set paused(on: boolean) {
    if (on === this.still) return;
    this.still = on;
    if (!on) this.wake();
  }

  /** Retour à la vue d'ensemble. */
  home(): void {
    this.rig.rest();
    this.wake();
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
    this.pointedAt = performance.now();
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
    if (zone !== this.hovered) {
      this.renderer.domElement.style.cursor = zone >= 0 ? "pointer" : "grab";
      this.hovered = zone;
      this.highlight(zone);
      this.wake();
    }
    this.onZoneHover(zone >= 0 ? zone : null, x, y);
  }

  // --- Boucle --------------------------------------------------------------------------------

  /** `at` : l'heure du rafraîchissement, plus régulière que celle de l'appel. */
  private readonly frame = (at = performance.now()): void => {
    const now = performance.now();
    const raw = now - this.last;
    const idle = now - this.activeAt;
    const calm = idle > CALM_AFTER;
    const wish = calm ? CALM_FPS : this.creeping ? CREEP_FPS : Infinity;
    const { quality } = this;
    if (FAST ? raw < FAST_FRAME : !quality.cadence.due(at, wish)) return;
    this.last = now;
    quality.step(now, { dt: raw, paced: wish === Infinity, whole: this.whole, quiet: !this.tweens.busy && !this.drag && this.rig.settled, cpu: this.spent });
    const ms = Math.min(LONGEST_STEP, raw);
    const dt = ms / 1000;
    if (this.tweens.moving) this.shadows.stir();
    this.tweens.update(ms);
    // Le décor s'apaise avant l'arrêt, et reprend vie en douceur.
    const rest = this.framing.alive && !this.still ? ALIVE_REST : STILL_REST;
    const wanted = gentle() ? 0 : 1 - smoothstep(rest - (this.framing.alive && !this.still ? LULL : STILL_REST), rest, idle);
    this.life += (wanted - this.life) * (1 - Math.exp(-dt * 4));
    this.clock += ms * this.life;
    this.drift = calm ? Math.max(0, this.drift - dt / SETTLE) : Math.min(1, this.drift + dt / SETTLE);
    this.slow += ms * this.life * this.drift;
    const alive = this.tick(dt, this.clock, this.life, this.slow);
    if (alive) this.shadows.stir();
    // Une photo est prise : la caméra ne bouge plus d'un cheveu, sauf si quelque chose reprend.
    if (!calm || alive || this.drag) this.kept = false;
    if (!this.kept) this.rig.update(dt, Math.sin(this.slow / 5200) * 0.012);
    if (this.rig.near !== this.near) this.onNear((this.near = this.rig.near));
    if (this.held) {
      this.camera.updateMatrixWorld();
      this.held();
    }
    const active = alive || this.tweens.busy || this.drag !== null || !this.rig.settled;
    if (active) this.activeAt = now;
    this.posed = calm && !active && this.drift === 0;
    this.creeping = !alive && !this.tweens.moving && !this.drag && this.rig.glide() < CREEP_FPS;
    this.draw();
    const { render, memory } = this.renderer.info;
    const c = this.cost;
    c.calls = render.calls;
    c.triangles = render.triangles;
    c.geometries = memory.geometries;
    c.textures = memory.textures;
    c.level = this.qualityName;
    c.gpu = quality.clock.ms;
    c.pixels = quality.pixels;
    c.scale = this.display.scale;
    c.auto = quality.auto;
    const { fps, why } = quality.cadence.limit;
    c.limit = fps;
    c.why = why;
    this.spent += (performance.now() - now - this.spent) * 0.1;
    reportFrame("plateau 3D", now, c);
    // Plus rien ne bouge : la dernière image reste affichée, la boucle s'arrête jusqu'au prochain événement.
    if (!FAST && !active && idle > rest && this.life < 0.01 && !quality.waiting) this.looping = false;
  };

  private readonly cost: FrameCost = { calls: 0, triangles: 0, geometries: 0, textures: 0 };

  private draw(): void {
    this.renderer.info.reset();
    // Une image faite d'après la photo du décor coûte peu : elle ne dit rien de ce que coûte le plateau.
    this.whole = !(this.posed && this.backdrop && this.kept);
    this.quality.clock.around(this.paint, this.whole);
  }
  private readonly paint = (): void => {
    this.shadows.prepare();
    const { post, scene, camera, renderer, display } = this;
    const backdrop = this.posed ? this.backdrop : null;
    if (post) {
      post.focus = this.focus ?? this.rig.focusDistance;
      post.aperture = this.rig.aperture;
      post.out = display.after();
      if (!backdrop) post.render(scene, camera);
      else {
        if (!this.kept) post.capture(scene, camera, backdrop);
        post.renderKept(scene, camera, backdrop);
      }
      if (post.out) display.show(post.out);
    } else {
      if (backdrop && !this.kept) {
        backdrop.capture(camera, display.size.x, display.size.y, true, (film) => {
          renderer.setRenderTarget(film);
          renderer.render(scene, camera);
          renderer.setRenderTarget(null);
        });
      }
      const image = FAST ? null : display.scene();
      renderer.setRenderTarget(image);
      if (backdrop) backdrop.live(camera, () => renderer.render(scene, camera));
      else renderer.render(scene, camera);
      if (image) display.show(image);
    }
    if (backdrop) this.kept = true;
  };

  /** Ce que la scène ne montre pas au moment de fermer. */
  protected dismantle(): void {}

  destroy(): void {
    this.dismantle();
    this.begun = this.looping = false;
    cancelAnimationFrame(this.ticket);
    this.ro.disconnect();
    document.removeEventListener("visibilitychange", this.onVisibility);
    this.quality.dispose();
    this.tweens.finish();
    this.shadows.dispose();
    this.post?.dispose();
    this.display.dispose();
    this.backdrop?.dispose();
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
