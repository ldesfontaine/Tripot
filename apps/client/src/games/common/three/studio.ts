import * as THREE from "three";

/*
 * Éclairage « studio photo » : un environnement procédural (boîtes à lumière chaudes et froides
 * sur fond prune) donne les reflets, une lampe principale chaude porte les ombres douces.
 */

/** Heure et lieu : couleur et force de la lampe principale, du contre-jour, et de la lumière ambiante. */
export interface Mood {
  key: number;
  power: number;
  rim: number;
  rimPower: number;
  ambient: number;
  /** Murs de la pièce qui se reflètent dans les vernis, et fond de l'image. */
  room: number;
  back: number;
}

export interface StudioOptions {
  mood: Mood;
  /** Demi-largeur de la zone qui reçoit des ombres. */
  radius: number;
  shadowSize: number;
  /** Carte d'environnement (coûteuse en rendu logiciel, inutile aux parcours de test). */
  reflections: boolean;
}

/** Carte d'environnement filtrée, générée depuis une petite scène de panneaux lumineux. */
function environment(renderer: THREE.WebGLRenderer, wall: number): THREE.WebGLRenderTarget {
  const room = new THREE.Scene();
  const box = new THREE.BoxGeometry(1, 1, 1);
  const walls = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: wall, side: THREE.BackSide }));
  walls.scale.set(30, 18, 30);
  room.add(walls);
  const floor = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: 0x2a1a24 }));
  floor.scale.set(30, 0.1, 30);
  floor.position.y = -8;
  room.add(floor);
  const panel = (color: number, power: number, pos: [number, number, number], size: [number, number, number]) => {
    const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power) }));
    m.position.set(...pos);
    m.scale.set(...size);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  panel(0xffe2bd, 13, [-7, 8, 5], [6, 4, 0.1]); // boîte principale, chaude
  panel(0xfff4e6, 6, [0, 8.6, 7], [10, 3, 0.1]); // plafonnier, derrière la caméra : pas de voile sur le plateau
  panel(0xb99ae0, 6, [11, 4, -8], [3, 6, 0.1]); // contre-jour mauve
  panel(0xff9a6a, 3.5, [-12, 1, -9], [2, 5, 0.1]); // rappel orange
  panel(0xfff0dc, 2.2, [4, 3, 13], [10, 1.2, 0.1]); // réglette face caméra
  const pmrem = new THREE.PMREMGenerator(renderer);
  const target = pmrem.fromScene(room, 0.035);
  pmrem.dispose();
  room.traverse((o) => ((o as THREE.Mesh).material as THREE.Material | undefined)?.dispose());
  box.dispose();
  return target;
}

export interface Studio {
  key: THREE.DirectionalLight;
  dispose(): void;
}

export function lightStudio(renderer: THREE.WebGLRenderer, scene: THREE.Scene, o: StudioOptions): Studio {
  scene.background = new THREE.Color(o.mood.back);
  const env = o.reflections ? environment(renderer, o.mood.room) : null;
  scene.environment = env?.texture ?? null;
  scene.environmentIntensity = o.mood.ambient;
  const key = new THREE.DirectionalLight(o.mood.key, o.mood.power);
  key.position.set(-8, 15, 7);
  key.castShadow = true;
  key.shadow.mapSize.set(o.shadowSize, o.shadowSize);
  Object.assign(key.shadow.camera, { left: -o.radius, right: o.radius, top: o.radius, bottom: -o.radius, near: 2, far: 40 });
  key.shadow.bias = -0.0003;
  key.shadow.normalBias = 0.02;
  key.shadow.radius = 5;
  scene.add(key);
  const rim = new THREE.DirectionalLight(o.mood.rim, o.mood.rimPower);
  rim.position.set(9, 6, -11);
  scene.add(rim);
  return {
    key,
    dispose() {
      env?.dispose();
      key.dispose();
      rim.dispose();
    },
  };
}
